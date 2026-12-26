#!/usr/bin/env python3
"""Install the explicit ADR 0046 native bridge, preserving the existing HOME."""
import argparse
from contextlib import closing
import hashlib
import json
import os
import socket
from pathlib import Path
import pwd
import re
import secrets
import signal
import shlex
import shutil
import sqlite3
import stat
import sys
import tempfile
import subprocess

sys.dont_write_bytecode = True

from positronic_native_diagnostics import (
    PRESERVED_INSTALL, REMOVED_INSTALL, ROOT_INSTALL, DiagnosticError, DiagnosticParser, Diagnostics, install_service,
    posix_launcher_guidance, text, tui_commands, use_language,
)
from positronic_native_choices import check_record, new_state_path, projects_path
from positronic_native_docker import require_no_mcp_state, resolve_engine
from positronic_native_inventory import account_owner, directory_entry, file_entry, make_inventory
from positronic_native_lock import activation_permit, lifecycle_lock, owner_is_dead
from positronic_native_activation import activation, atomic_file, sync_directory, write_activation


def render_launcher(invocation):
    return f'''#!/bin/sh
set -eu
if [ "$#" -eq 0 ]; then exec {invocation} attach; fi
if [ -d "$1" ]; then exec {invocation} attach --dir "$@"; fi
case "$1" in
  mcp-readiness) shift; exec {invocation} mcp-readiness "$@" ;;
  reconcile-activation) shift; exec {invocation} reconcile-activation "$@" ;;
  --dir|--dir=*|-c|--continue|--continue=*|-s|--session|--session=*|--fork|--fork=*|--mini|--mini=*|--no-replay|--replay-limit|--replay-limit=*)
    exec {invocation} attach "$@" ;;
esac
exec {invocation} cli "$@"
'''


def snapshot(source, target):
    if source.is_symlink():
        target.symlink_to(os.readlink(source))
        return
    if not source.exists():
        return
    if source.is_dir():
        target.mkdir(mode=0o700)
        for entry in source.iterdir():
            if entry.name.endswith(("-wal", "-shm", "-journal")):
                continue
            snapshot(entry, target / entry.name)
        return
    if not stat.S_ISREG(source.stat().st_mode):
        raise DiagnosticError("Cannot back up a special file")
    if source.suffix in [".db", ".sqlite", ".sqlite3"]:
        with (
            closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True, timeout=30)) as original,
            closing(sqlite3.connect(target)) as backup,
        ):
            original.backup(backup)
            # A backup is a self-contained file. Do not leave sidecars in staging.
            backup.execute("PRAGMA journal_mode=DELETE")
            if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise DiagnosticError("SQLite backup integrity check failed")
        target.chmod(0o600)
        return
    shutil.copy2(source, target)


UNIT = "positronic-broker-native.service"
DEFAULT_DB = "opencode-positronic-oci.db"
SYSTEMCTL = ["systemctl", "--user"]


def file_path(path, private=False):
    if path.resolve(strict=True) != path:
        raise DiagnosticError(f"Symlink is not accepted in selected path: {path}")
    info = path.stat()
    if not stat.S_ISREG(info.st_mode) or (private and (info.st_uid != os.getuid() or info.st_mode & 0o077)):
        raise DiagnosticError(f"Unsafe file: {path}")
    return path


def authority(home):
    lock = home / "runtime/serve.lock"
    if lock.is_symlink() or (lock.exists() and not owner_is_dead(lock / "owner.json")):
        raise DiagnosticError("Stop the existing HOME authority before install; owner is live or unverifiable")


def run(*argv, env=None, cwd=None, input=None, timeout=180):
    result = subprocess.run(argv, env=env, cwd=cwd, input=input, capture_output=True, timeout=timeout)
    if result.returncode:
        # Commands may load configuration with secrets. Report only the operation.
        operation = argv[2] if list(argv[:2]) == SYSTEMCTL else Path(argv[0]).name
        raise DiagnosticError(f"{operation} failed ({result.returncode})")
    return result.stdout.decode().strip()


def directory_identity(path):
    info = path.lstat()
    if (not stat.S_ISDIR(info.st_mode) or path.resolve(strict=True) != path or
            info.st_uid != os.getuid() or info.st_mode & 0o022):
        raise DiagnosticError(f"Unsafe managed directory: {path}")
    return [info.st_dev, info.st_ino]


def publish(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    if source.is_symlink():
        staged = target.with_name(".native-link-" + secrets.token_hex(8))
        staged.symlink_to(os.readlink(source))
        try:
            staged.replace(target)
            sync_directory(target.parent)
        finally:
            staged.unlink(missing_ok=True)
    elif source.exists():
        atomic_file(target, source.read_bytes(), stat.S_IMODE(source.stat().st_mode))
    else:
        target.unlink(missing_ok=True)
        sync_directory(target.parent)


def select_database(args, previous, home):
    directory = home / "runtime/data/opencode"
    old = previous.get("database")
    default = directory / DEFAULT_DB
    database = Path(args.database or old or default).absolute()
    if old and database != Path(old):
        raise DiagnosticError("Upgrade cannot switch the installed database")
    if (previous or args.upgrade) and not old and not args.database:
        raise DiagnosticError("Confirm the previous native database with --database")
    if database.resolve() != database:
        raise DiagnosticError("Database path must be canonical, without symlinks")
    if database.exists():
        file_path(database)
        if database.stat().st_uid != os.getuid() or not os.access(database, os.R_OK | os.W_OK):
            raise DiagnosticError("Existing database must be owned and writable by the service UID")
        for suffix in ("-wal", "-shm", "-journal"):
            sidecar = Path(str(database) + suffix)
            if os.path.lexists(sidecar):
                file_path(sidecar)
        with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as db:
            if not db.execute("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='session'").fetchone():
                raise DiagnosticError("Expected existing Positronic session database")
        return database, True
    if previous or args.upgrade or args.database or any(directory.glob("*.db*")):
        raise DiagnosticError("Expected existing database is missing; refusing to initialize another")
    return database, False


def seed(release, account, home, config):
    helper = release / "positronic-seed"
    for name in ("runtime/data/opencode", "runtime/config/opencode", "runtime/state", "runtime/cache", "runtime/tmp"):
        run(helper, account, home / name, "-")
    templates = release / "share/templates"
    assets = [(templates / "identity/AGENTS.md", "AGENTS.md"),
              (templates / "project/policy.json", "policy.json")]
    for name in ("identity", "global-skills"):
        assets.extend((path, str(path.relative_to(templates))) for path in sorted((templates / name).rglob("*"))
                      if path.is_file())
    for source, relative in assets:
        run(helper, account, home, relative, input=source.read_bytes())
    if config == home / "runtime/config/opencode/opencode.jsonc":
        run(helper, account, home, config.relative_to(home), input=(release / "opencode.jsonc").read_bytes())


def render_unit(source, release, config, standalone):
    def quote(path):
        value = str(path).replace("%", "%%").replace("$", "$$")
        return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'

    body = source.read_text()
    body = body.replace("@RELEASE@/positronic-serve-native.py", quote(release / "positronic-serve-native.py"))
    body = body.replace("@CONFIG@", quote(config))
    if standalone:
        body = "\n".join(line for line in body.splitlines()
                         if not line.startswith(("Wants=docker.service", "After=docker.service", "ExecStopPost="))
                         and not line.endswith(" mcp-reconcile")) + "\n"
    return body


def placement_credentials(stage, config, previous):
    names = ("placement-private", "placement-public", "tls-server", "tls-server-key")
    paths = {name: config.with_name("native-" + name + ".pem") for name in names}
    if previous:
        if previous != {name: str(path) for name, path in paths.items()}:
            raise DiagnosticError("Invalid native placement credential paths")
        for path in paths.values():
            file_path(path, private=True)
        return previous, {}
    if any(os.path.lexists(path) for path in paths.values()):
        raise DiagnosticError("Native placement credentials already exist without a deployment reference")
    key, public, cert, tls_key = (stage / name for name in names)
    run("openssl", "genpkey", "-algorithm", "ED25519", "-out", key)
    run("openssl", "pkey", "-in", key, "-pubout", "-out", public)
    run("openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256",
        "-noenc", "-days", "3650", "-subj", "/CN=Positronic native loopback",
        "-addext", "subjectAltName=IP:127.0.0.1", "-addext", "basicConstraints=critical,CA:FALSE",
        "-keyout", tls_key, "-out", cert)
    return ({name: str(path) for name, path in paths.items()},
            {paths[name]: ((stage / name).read_text(), 0o600) for name in names})


def install(args, account, root, log):
    from positronic_native_package import verify

    log.begin("Integrity", "Checking the release inventory.", visible=args.bootstrap_mode is None)
    source = args.release.absolute()
    record, package = verify(source, architecture="linux-x86_64")
    log.emit("INFO", f"Commit: {record['commit']}. Executable SHA-256: {record['sha256']}. "
             f"Inventory SHA-256: {package}.", visible=False)
    if args.inventory_sha256 and args.inventory_sha256 != package:
        raise DiagnosticError("Verified archive inventory differs from the extracted release")
    log.identify(record["version"])
    log.done(f"Positronic {record['version']} verified for linux-x86_64.")
    log.begin("Preflight", "Checking the deployment and user service.",
              visible=args.bootstrap_mode is None)
    log.next_action = "On an existing installation, reconcile sessions and jobs and run systemctl --user stop " + UNIT + " before retrying."
    home = args.home.absolute()
    if (home.resolve(strict=True) != home or not home.is_dir() or
            home.stat().st_uid != os.getuid() or home.stat().st_mode & 0o077):
        raise DiagnosticError("Existing HOME must be private, canonical and owned by the current UID")
    authority(home)
    if any((home / "runtime" / name).resolve() != home / "runtime" / name
           for name in ("data/opencode", "config/opencode", "state", "cache", "tmp")):
        raise DiagnosticError("XDG paths must not redirect through symlinks")
    active = run(*SYSTEMCTL, "show", UNIT, "-p", "ActiveState", "--value")
    if active not in ("inactive", "failed"):
        raise DiagnosticError("Stop the native unit before installation")
    boot = run(*SYSTEMCTL, "show", UNIT, "-p", "UnitFileState", "--value")
    user = pwd.getpwuid(os.getuid()).pw_name
    linger = run("loginctl", "show-user", user, "-p", "Linger", "--value")
    if linger not in ("yes", "no"):
        raise DiagnosticError("Cannot read previous linger policy")
    if args.enable and boot not in ("", "disabled", "enabled"):
        raise DiagnosticError("Explicit enable requires an ordinary enabled or disabled unit")

    config_path = account / ".config/positronic/native.json"
    removed_path = config_path.with_name("native-removed.json")
    config_source = config_path if os.path.lexists(config_path) else removed_path
    previous = json.loads(file_path(config_source, private=True).read_text()) if os.path.lexists(config_source) else {}
    previous.pop("managedComponents", None)
    previous.pop("installationInventory", None)
    # A removed installation may keep the last healthy activation. Neither field
    # describes the deployment being published.
    previous.pop("removed", None)
    previous.pop("activation", None)
    archive = args.archive_sha256
    if previous.get("package") == package:
        retained_archive = previous.get("archiveSha256")
        if retained_archive and archive and archive != retained_archive:
            raise DiagnosticError("Archive SHA-256 differs from the recorded release")
        archive = archive or retained_archive
    if previous and Path(previous["home"]) != home:
        raise DiagnosticError("HOME change requires an explicit migration outside the installer")
    managed_home = previous.get("managedHome")
    if managed_home is not None and managed_home != directory_identity(home):
        raise DiagnosticError("Recorded managed HOME has been replaced")
    if not previous and home.is_relative_to(account) and home != account and not any(home.iterdir()):
        managed_home = directory_identity(home)
    legacy = home / "runtime/config/opencode/opencode.jsonc"
    config = Path(args.opencode_config or previous.get("opencodeConfig") or legacy).absolute()
    if config != legacy or os.path.lexists(config):
        file_path(config)
    elif any(os.path.lexists(legacy.with_name(name)) for name in ("config", "config.json", "opencode.json")):
        raise DiagnosticError("Select existing OpenCode configuration explicitly")
    projects = Path(args.projects or previous.get("projects") or account).resolve(strict=True)
    if previous.get("projects") and projects != Path(previous["projects"]):
        raise DiagnosticError("Reuse the registered projects directory for this installation")
    if not projects.is_dir() or not os.access(projects, os.R_OK | os.X_OK):
        raise DiagnosticError("Projects must be an accessible directory")
    database, upgrading = select_database(args, previous, home)
    if upgrading and not config.exists():
        raise DiagnosticError("Select existing OpenCode configuration explicitly for upgrade")

    port = args.port if args.port is not None else previous.get("port", 4096)
    if type(port) is not int or not 1024 <= port < 65536:
        raise DiagnosticError("Use an unprivileged loopback port between 1024 and 65535")
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind(("127.0.0.1", port))
        except OSError:
            if previous:
                raise DiagnosticError(text(
                    f"Loopback port {port} is unavailable. Identify the registered service using it and stop that "
                    f"service before retrying. Check with: systemctl --user status {UNIT}",
                    f"A porta local {port} está indisponível. Identifique o serviço registrado que a usa e pare "
                    f"esse serviço antes de tentar de novo. Confira com: systemctl --user status {UNIT}")) from None
            raise DiagnosticError(text(
                f"Loopback port {port} is unavailable. Free it or choose another port and rerun the installer.",
                f"A porta local {port} está indisponível. Libere essa porta ou escolha outra e execute o instalador de novo."
            )) from None


    if record["architecture"] != "linux-x86_64" or os.uname().machine != "x86_64":
        raise DiagnosticError("Release requires Linux x86_64")
    if "avx2" not in Path("/proc/cpuinfo").read_text().split():
        raise DiagnosticError("Release requires AVX2")
    for tool in record["requirements"]["tools"]:
        if not shutil.which(tool):
            raise DiagnosticError(f"Required host tool missing: {tool}")
    standalone = args.profile == "standalone" if args.profile else previous.get("profile") == "standalone"
    docker = endpoint = engine = None
    if standalone:
        require_no_mcp_state(home)
        if any((args.docker_context, args.docker_host, args.docker_engine, args.executor_socket,
                args.executor_token_file, args.policy_authority_key)):
            raise DiagnosticError("Docker and bridge options require the Docker profile")
    else:
        if not (source / "positronic_native_docker.py").is_file():
            raise DiagnosticError("Release does not support the pinned native Docker profile; restore the previous deployment from its backup")
        docker, endpoint, engine = resolve_engine(args, previous)

    bridge = None if standalone else previous.get("bridge")
    if args.executor_socket or args.executor_token_file:
        if not args.executor_socket or not args.executor_token_file:
            raise DiagnosticError("Executor socket and token file must be configured together")
        if not args.executor_socket.is_absolute() or args.executor_socket.resolve() != args.executor_socket:
            raise DiagnosticError("Executor socket path must be canonical and absolute")
        bridge = dict(socket=str(args.executor_socket), tokenFile=str(file_path(args.executor_token_file, private=True)))
    policy_key = None if standalone else args.policy_authority_key or previous.get("policyAuthorityKey")
    if policy_key:
        if not bridge:
            raise DiagnosticError("Policy authority requires a configured executor")
        policy_key = file_path(Path(policy_key), private=True)
        if any(policy_key.is_relative_to(root) for root in (home, projects / "Projects")):
            raise DiagnosticError("Policy authority source must be outside Positronic HOME and projects")

    unit = account / ".config/systemd/user" / UNIT
    launcher = account / ".local/bin/positronic"
    cli = account / ".local/bin/positronic-server-cli"
    password = Path(previous.get("passwordFile", config_path.with_name("server-password")))
    if os.path.lexists(password):
        value = file_path(password, private=True).read_text().removesuffix("\n")
        if not value or len(value.encode()) > 16383 or any(char in value for char in "\r\n\0"):
            raise DiagnosticError("Invalid existing password")
    elif previous:
        raise DiagnosticError("Existing deployment credential is missing")

    log.done("Paths, service and host requirements checked.")
    if previous:
        installed = previous.get("version")
        if installed not in (None, record["version"]):
            log.operation = "Upgrade"
            log.identify(record["version"])
        log.compare_versions(installed, record["version"])
    # Enable and linger are one-way here: an already-enabled unit or an
    # existing linger policy is left in place when the flag is absent.
    login_on = args.enable or boot == "enabled"
    linger_on = args.linger or linger == "yes"
    log.account_effect(
        home, projects, PRESERVED_INSTALL, REMOVED_INSTALL,
        install_service(
            starts=bool(args.start or args.enable), login=login_on, linger=linger_on,
            preserve_startup=boot not in ("", "disabled", "enabled")),
        visible=args.bootstrap_mode is None)
    log.begin("Staging", "Validating the executable and configuration in an isolated directory.")
    log.state = "Staging files or directories may remain. The active deployment has not been switched."
    log.next_action = "Correct the staging or validation failure and rerun the verified installer."
    destination = root / package
    backup_root = account / ".local/state/positronic/backups"
    backup_root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".stage-", dir=root) as temp:
        stage = Path(temp)
        staged_release = stage / "release"
        shutil.copytree(source, staged_release, symlinks=True)
        staged_release.chmod(0o700)
        if verify(staged_release, architecture="linux-x86_64")[1] != package:
            raise DiagnosticError("Release changed while being copied")
        assets = staged_release / "share/templates/global-skills"
        if run(staged_release / "opencode", "--version", cwd=stage,
               env=dict(os.environ, POSITRONIC_SKILL_ASSETS_DIR=str(assets))) != record["version"]:
            raise DiagnosticError("Binary differs from recorded version")
        validation = stage / "validation"
        validation.mkdir()
        env = {key: value for key, value in os.environ.items()
               if not key.startswith(("XDG_", "OPENCODE_", "POSITRONIC_"))}
        env.update(HOME=str(validation), POSITRONIC_HOME=str(validation), EXPERIMENTAL_POSITRONIC="true",
                   OPENCODE_CONFIG=str(config if config.exists() else staged_release / "opencode.jsonc"),
                   OPENCODE_DISABLE_AUTOUPDATE="true", OPENCODE_DISABLE_MODELS_FETCH="true", OPENCODE_DB=":memory:",
                   POSITRONIC_SKILL_ASSETS_DIR=str(assets))
        env.update({f"XDG_{kind.upper()}_HOME": str(validation / kind) for kind in ("data", "config", "cache", "state")})
        resolved = json.loads(run(staged_release / "opencode", "debug", "config", env=env, cwd=validation))
        if standalone and any(isinstance(entry, dict) and entry.get("type") == "docker"
                              for entry in resolved.get("mcp", {}).values()):
            raise DiagnosticError("Standalone configuration cannot reference Docker MCPs")
        initial_db = validation / "initial.sqlite"
        if not upgrading:
            env["OPENCODE_DB"] = str(initial_db)
            run(staged_release / "opencode", "db", "SELECT count(*) FROM session", env=env, cwd=validation)

        settings = dict(previous, home=str(home), projects=str(projects), binary=str(destination / "opencode"),
                        release=str(destination), sha256=record["sha256"], package=package,
                        version=record["version"], commit=record.get("commit"), database=str(database), requireDatabase=True,
                        passwordFile=str(password),
                        opencodeConfig=str(config), profile="standalone" if standalone else "docker",
                        docker=docker, dockerHost=endpoint, engine=engine, port=port, cli=str(cli), bridge=bridge,
                        policyAuthorityKey=str(policy_key) if policy_key else None)
        settings.pop("dockerContext", None)
        settings.update(target="linux-x86_64", archiveSha256=archive)
        activation(settings)
        settings["environment"] = dict(previous.get("environment", {}))
        if managed_home is not None:
            settings["managedHome"] = managed_home
        if args.journal_okf:
            settings["environment"]["POSITRONIC_JOURNAL_OKF"] = "1"
        invocation = shlex.join(["/usr/bin/python3", str(destination / "positronic-serve-native.py"), str(config_path)])
        files = {
            launcher: (render_launcher(invocation), 0o755),
            cli: (f'#!/bin/sh\nexec {invocation} cli "$@"\n', 0o755),
            unit: (render_unit(staged_release / UNIT, destination, config_path, standalone), 0o644),
            config_path: (json.dumps(settings, indent=2) + "\n", 0o600),
        }
        if record.get("nativePlacement") == "loopback-tls":
            settings["placement"], credentials = placement_credentials(stage, config_path, previous.get("placement"))
            files.update(credentials)
        elif previous.get("placement"):
            raise DiagnosticError("Restore the preserved deployment to return to a release without native placement")
        settings["managedComponents"] = {
            str(path): hashlib.sha256(files[path][0].encode()).hexdigest() for path in (launcher, cli, unit)
        }
        if not password.exists():
            files[password] = (secrets.token_urlsafe(48) + "\n", 0o600)
        settings["managedCredentials"] = dict(previous.get("managedCredentials", {}))
        for path in files.keys() & {password, *(Path(value) for value in settings.get("placement", {}).values())}:
            settings["managedCredentials"][str(path)] = hashlib.sha256(files[path][0].encode()).hexdigest()
        staged_files = stage / "files"
        staged_files.mkdir()
        log.done("Executable and configuration validated.")
        log.begin("Backup", "Backing up deployment records and any existing database.")
        backup = Path(tempfile.mkdtemp(prefix="native-", dir=backup_root))
        settings["managedBackups"] = dict(previous.get("managedBackups", {}))
        settings["managedBackups"][str(backup)] = directory_identity(backup)
        # A same-directory rename keeps the inode, including when the release is still staged.
        release_identity = directory_identity(destination if destination.exists() else staged_release)
        record_installation_inventory(settings, files, launcher, cli, unit, destination, release_identity, home, managed_home)
        files[config_path] = (json.dumps(settings, indent=2) + "\n", 0o600)
        for index, (target, (content, mode)) in enumerate(files.items()):
            atomic_file(staged_files / str(index), content.encode(), mode)
            if os.path.lexists(target) and not target.is_symlink() and not target.is_file():
                raise DiagnosticError("Deployment artifact must be a regular file or symlink")
            snapshot(target, backup / str(index))
        authority(home)
        if upgrading:
            snapshot(database, backup / "database.sqlite")
        snapshot(unit.with_name(UNIT + ".d"), backup / "unit-drop-ins")
        atomic_file(backup / "deployment.json", (json.dumps(dict(
            package=package, paths=[str(path) for path in files], database=str(database), upgrading=upgrading,
            previousBoot=boot, previousLinger=linger, previousRelease=previous.get("release")), indent=2) + "\n").encode(), 0o600)

        log.done(f"Backup saved at {backup}.")
        if destination.exists():
            if verify(destination)[1] != package:
                raise DiagnosticError("Existing release cannot be reused")
        else:
            for path in staged_release.rglob("*"):
                if path.is_file():
                    path.chmod(0o555 if path.stat().st_mode & 0o111 else 0o444)
            staged_release.rename(destination)
            sync_directory(root)

        log.begin("Deployment", "Preparing the release and publishing the user service and launchers.")
        log.state = "The release or initial state files may have been prepared."
        published = []
        started = enabled = linger_changed = created_db = False
        pending = root / ".install-pending"
        activation_pending = backup / "activation.json"
        atomic_file(pending, (str(backup) + "\n").encode(), 0o600)
        log.state = "The deployment may be partially applied."
        log.emit("INFO", f"Installation journal: {pending}. Deployment backup: {backup}.", visible=False)
        log.next_action = "Use the diagnostic log and the installation guide to reconcile the user unit and backup before retrying."
        try:
            authority(home)
            if not upgrading:
                seed(destination, account, home, config)
                # Seed from the real schema only after preflight; link refuses any raced creation.
                db_stage = database.with_name(".native-db-" + secrets.token_hex(8) + ".sqlite")
                try:
                    snapshot(initial_db, db_stage)
                    os.link(db_stage, database)
                    created_db = True
                    sync_directory(database.parent)
                finally:
                    db_stage.unlink(missing_ok=True)
            # Publish configuration last. It is the release reference read by the bridge.
            for index, target in sorted(enumerate(files), key=lambda item: item[1] == config_path):
                published.append((index, target))
                publish(staged_files / str(index), target)
            run(*SYSTEMCTL, "daemon-reload")
            log.done("User service and launchers published.")
            if args.enable and boot != "enabled":
                log.begin("Startup policy", "Enabling automatic startup with the user manager.")
                enabled = True
                run(*SYSTEMCTL, "enable", UNIT)
                log.done("Login startup enabled.")
            if args.linger and linger == "no":
                log.begin("Startup policy", "Keeping the user manager running outside login sessions.")
                linger_changed = True
                run("loginctl", "enable-linger", user)
                log.done("Linger enabled.")
            if args.start or args.enable:
                if archive:
                    # Record the policy after the unit exists. A first install
                    # reads an empty UnitFileState before daemon-reload, then
                    # the published unit is disabled. Reconcile compares this
                    # journal with the live unit, so the pre-install value
                    # would reject a healthy candidate.
                    recorded_boot = run(*SYSTEMCTL, "show", UNIT, "-p", "UnitFileState", "--value")
                    recorded_linger = run("loginctl", "show-user", user, "-p", "Linger", "--value")
                    atomic_file(activation_pending, json.dumps(dict(
                        configurationSha256=hashlib.sha256(files[config_path][0].encode()).hexdigest(),
                        boot=recorded_boot, linger=recorded_linger,
                    )).encode(), 0o600)
                log.begin("Service", f"Starting {UNIT} (command timeout 180s).",
                          compact_message=text("Starting the user service.", "Iniciando o serviço."))
                started = True
                with activation_permit(root / ".install.lock"):
                    run(*SYSTEMCTL, "start", UNIT)
                log.done("Service start accepted.")
                log.begin("Readiness", "Checking the local service health and version (command timeout 180s).",
                          compact_message=text("Checking whether Positronic is ready.",
                                              "Verificando se o Positronic está pronto."))
                health = json.loads(run("/usr/bin/python3", destination / "positronic-serve-native.py", config_path, "health"))
                if (health.get("version") != record["version"] or
                        str(health["pid"]) != run(*SYSTEMCTL, "show", UNIT, "-p", "MainPID", "--value")):
                    raise DiagnosticError("Healthy authority does not match the native unit")
                log.done("Service is ready.")
        except (OSError, ValueError, KeyError, sqlite3.Error, subprocess.SubprocessError, KeyboardInterrupt):
            failed_stage = log.stage
            log.begin("Recovery", "Restoring the previous deployment from its backup.")
            try:
                if started:
                    log.emit("INFO", f"Stopping {UNIT} (command timeout 180s).")
                    run(*SYSTEMCTL, "stop", UNIT)
                    authority(home)
                    log.done("Candidate service stopped and the state directory released.")
                if started or created_db:
                    restore_database(database, backup / "database.sqlite")
                if enabled:
                    run(*SYSTEMCTL, "disable", UNIT)
                if linger_changed:
                    run("loginctl", "disable-linger", user)
                for index, target in reversed(published):
                    publish(backup / str(index), target)
                run(*SYSTEMCTL, "daemon-reload")
            except (OSError, ValueError, sqlite3.Error, subprocess.SubprocessError):
                log.state = ("Recovery did not finish. The deployment needs reconciliation before another install. "
                             "Service, database and published files require reconciliation.")
                log.next_action = ("Continue the recovery already started. Read the private diagnostic log and the "
                                   "installation journal before running the installer again.")
                raise
            # Drop the activation intent only after rollback finishes. Removing it
            # first left a pending install that reconcile could no longer accept.
            activation_pending.unlink(missing_ok=True)
            sync_directory(backup)
            pending.unlink()
            sync_directory(root)
            log.done("Recovery completed. Previous deployment files and database restored where applicable.")
            log.stage = failed_stage
            log.state = ("Recovery completed. The previous deployment was restored and the service is stopped. "
                         "The staged release or seeded files may remain.")
            log.next_action = (f"Read the private diagnostic log, then check journalctl --user -u {UNIT} -n 50. "
                               "Correct the failure before starting the service.")
            raise
        # Publication is the commit point. If it is interrupted, keep the journal
        # so reconciliation can check the running candidate before retrying.
        if started and archive:
            log.next_action = f"Run {launcher} reconcile-activation while the verified service is running."
            write_activation(root, settings)
        pending.unlink()
        removed_path.unlink(missing_ok=True)
        sync_directory(root)
        sync_directory(removed_path.parent)
        if not (started and archive):
            # Presentation must not turn a completed deployment into a rollback.
            recorded_boot = read_policy(log, *SYSTEMCTL, "show", UNIT, "-p", "UnitFileState", "--value")
            recorded_linger = read_policy(log, "loginctl", "show-user", user, "-p", "Linger", "--value")
        log.emit("INFO", f"Effective unit file state: {recorded_boot}. Effective linger: {recorded_linger}.",
                 visible=False)
    started_now = args.start or args.enable
    if args.bootstrap_mode != "guided" or not sys.stdout.isatty():
        print(json.dumps(dict(release=str(destination), package=package, sha256=record["sha256"],
                              backup=str(backup), unit=str(unit), database=str(database)), indent=2), flush=True)
    open_command = posix_launcher_guidance(log, launcher, ssh=True) or "positronic"
    log.install_result(record["version"], home, projects, running=bool(started_now),
                       login={"enabled": True, "disabled": False}.get(recorded_boot),
                       linger={"yes": True, "no": False}.get(recorded_linger))
    tui_commands(log, first=not previous, open_command=open_command,
                 start=None if started_now else f"systemctl --user start {UNIT}")


def read_policy(log, *command):
    try:
        return run(*command, timeout=10)
    except (OSError, ValueError, subprocess.SubprocessError):
        log.emit("WARNING", f"Could not read the effective policy from {command[0]}.", visible=False)
        return None


def record_installation_inventory(settings, files, launcher, cli, unit, release, release_identity, home, managed_home):
    owner = account_owner()
    components = {
        str(path): file_entry(role, owner, hashlib.sha256(files[path][0].encode()).hexdigest())
        for path, role in ((launcher, "launcher"), (cli, "cli"), (unit, "unit"))
    }
    components[str(release)] = directory_entry("release", owner, release_identity)
    data = {}
    if managed_home is not None:
        data[str(home)] = directory_entry("state", owner, managed_home)
    for path, identity in settings["managedBackups"].items():
        data[path] = directory_entry("backup", owner, identity)
    for path, digest in settings["managedCredentials"].items():
        data[path] = file_entry("credential", owner, digest)
    settings["installationInventory"] = make_inventory(
        settings["version"], {"kind": "systemd-user", "id": UNIT, "owner": owner}, components, data)


def _database_file(path):
    info = path.lstat()
    if (stat.S_ISLNK(info.st_mode) or not stat.S_ISREG(info.st_mode) or
            info.st_nlink != 1 or info.st_uid != os.getuid()):
        raise DiagnosticError("Cannot restore a database over an unsafe path")


def restore_database(database, backup):
    """Replace or remove the database without discarding its WAL first.

    The previous files move aside and return if the replacement is not published.
    A symlink backup is refused. Only a stopped candidate reaches this function.
    """
    sidecars = [Path(str(database) + suffix) for suffix in ("-wal", "-shm", "-journal")]
    for path in (database, *sidecars):
        if os.path.lexists(path):
            _database_file(path)
    source = None
    if os.path.lexists(backup):
        _database_file(backup)
        source = backup
    staged = None
    aside = []
    published = False
    try:
        if source is not None:
            flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC
            descriptor = os.open(source, flags)
            staged = database.with_name(".restore-" + secrets.token_hex(8) + ".sqlite")
            try:
                opened = os.fstat(descriptor)
                current = source.lstat()
                if (not stat.S_ISREG(opened.st_mode) or opened.st_nlink != 1 or
                        (opened.st_dev, opened.st_ino) != (current.st_dev, current.st_ino)):
                    raise DiagnosticError("Cannot restore a database from an unsafe path")
                with os.fdopen(descriptor, "rb") as incoming:
                    descriptor = None
                    with staged.open("xb") as outgoing:
                        shutil.copyfileobj(incoming, outgoing)
                        outgoing.flush()
                        os.fsync(outgoing.fileno())
            finally:
                if descriptor is not None:
                    os.close(descriptor)
            staged.chmod(0o600)
        for path in (database, *sidecars):
            if not os.path.lexists(path):
                continue
            held = path.with_name(".aside-" + secrets.token_hex(8) + "-" + path.name)
            path.replace(held)
            aside.append((path, held))
        if staged is not None:
            staged.replace(database)
            staged = None
            published = True
            sync_directory(database.parent)
        for _path, held in aside:
            held.unlink()
    except (OSError, DiagnosticError):
        if not published:
            restored = True
            for path, held in reversed(aside):
                if os.path.lexists(held) and not os.path.lexists(path):
                    try:
                        held.replace(path)
                    except OSError:
                        restored = False
            if not restored:
                if staged is not None:
                    staged.unlink(missing_ok=True)
                    staged = None
                raise DiagnosticError("Cannot restore the previous database.") from None
        if staged is not None:
            staged.unlink(missing_ok=True)
            staged = None
        raise


def main(log):
    parser = DiagnosticParser(description=__doc__)
    parser.add_argument("--release", type=Path, required=True)
    parser.add_argument("--archive-sha256", help="SHA-256 of the independently verified archive")
    parser.add_argument("--inventory-sha256", help="inventory SHA-256 from the verified archive record")
    parser.add_argument("--home", type=Path, required=True)
    parser.add_argument("--projects", type=Path, help="directory containing Projects")
    parser.add_argument("--opencode-config", type=Path)
    parser.add_argument("--database", type=Path, help="existing database selected by the previous deployment")
    parser.add_argument("--upgrade", action="store_true", help="require the existing database even on first native install")
    parser.add_argument("--port", type=int)
    parser.add_argument("--profile", choices=["docker", "standalone"])
    parser.add_argument("--docker-context", help="resolve a context to a pinned Unix endpoint at install time")
    parser.add_argument("--docker-host", help="explicit Unix socket URL")
    parser.add_argument("--docker-engine", help="expected Docker Engine ID")
    parser.add_argument("--executor-socket", type=Path)
    parser.add_argument("--executor-token-file", type=Path)
    parser.add_argument("--policy-authority-key", type=Path)
    parser.add_argument("--journal-okf", action="store_true", help="preserve an already-authorized Journal opt-in")
    parser.add_argument("--guided-record", help=argparse.SUPPRESS)
    parser.add_argument("--bootstrap-mode", choices=("guided", "explicit"), help=argparse.SUPPRESS)
    parser.add_argument("--bootstrap-log", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--start", action="store_true")
    parser.add_argument("--enable", action="store_true", help="start and enable boot")
    parser.add_argument("--linger", action="store_true", help="explicitly enable boot without login")
    args = parser.parse_args()
    log.bootstrap_log = args.bootstrap_log
    if os.geteuid() == 0:
        raise DiagnosticError(ROOT_INSTALL)
    if args.archive_sha256 is not None or args.inventory_sha256 is not None:
        if not all(value and re.fullmatch(r"[a-fA-F0-9]{64}", value)
                   for value in (args.archive_sha256, args.inventory_sha256)):
            raise DiagnosticError("Pass both verified archive and inventory SHA-256 values")
        args.archive_sha256 = args.archive_sha256.lower()
        args.inventory_sha256 = args.inventory_sha256.lower()
    os.umask(0o077)
    account = Path.home()
    if account.resolve(strict=True) != account or account.stat().st_uid != os.getuid():
        raise DiagnosticError("Account HOME must be canonical and owned by the current UID")
    for name in (".local/share/positronic/native", ".local/state/positronic/backups",
                 ".config/positronic", ".local/bin", ".config/systemd/user"):
        for path in (account / name, *(account / name).parents):
            if path == account:
                break
            if os.path.lexists(path) and (path.is_symlink() or not path.is_dir() or
                                          path.stat().st_uid != os.getuid() or path.stat().st_mode & 0o022):
                raise DiagnosticError(f"Unsafe deployment directory: {path}")
    root = account / ".local/share/positronic/native"
    if not root.exists():
        log.state = "Setup directories may remain. No service switch was attempted."
    root.mkdir(parents=True, exist_ok=True)
    with lifecycle_lock(root / ".install.lock"):
        if os.path.lexists(root / ".uninstall-pending"):
            log.state = "The earlier removal requires reconciliation."
            raise DiagnosticError("Previous uninstall interrupted; resume it with the verified uninstall script")
        pending = root / ".install-pending"
        if os.path.lexists(pending):
            log.state = "An earlier installation requires reconciliation."
            log.next_action = (f"Continue the installation already started. If the candidate is running, try "
                               f"{account / '.local/bin/positronic'} reconcile-activation. Otherwise read the private "
                               "diagnostic log and the installation guide. Do that before running the installer again.")
            backup = file_path(pending, private=True).read_text().strip()
            log.emit("INFO", f"Installation journal: {pending}. Deployment backup: {backup}.", visible=False)
            raise DiagnosticError("Previous install interrupted")
        signal.signal(signal.SIGTERM, interrupt)
        if args.guided_record is not None:
            check_record(account / ".config/positronic", args.guided_record)
        if args.guided_record == "new":
            args.home = new_state_path(account, args.home)
            args.projects = projects_path(args.projects, args.home, root)
            log.state = "Setup or state directories may remain. No service switch was attempted."
            args.home.mkdir(mode=0o700, exist_ok=True)
        install(args, account, root, log)


def interrupt(_signal, _frame):
    raise KeyboardInterrupt


if __name__ == "__main__":
    use_language()
    log = Diagnostics("Upgrade" if "--upgrade" in sys.argv else "Install", "linux-x86_64",
                      persist=not any(flag in sys.argv for flag in ("-h", "--help")),
                      compact=True, show_opening=False)
    try:
        main(log)
    except (OSError, ValueError, KeyError, sqlite3.Error, subprocess.SubprocessError, KeyboardInterrupt) as error:
        sys.exit(log.fail(error))
