#!/usr/bin/env python3
"""Exercise installation transactions with the real release and a disposable supervisor."""
import argparse
import base64
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import pty
import re
import select
import shlex
import shutil
import socket
import sqlite3
import ssl
import struct
import subprocess
import sys
import tarfile
import tempfile
import termios
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "scripts"))
from positronic_native_package import inventory, verify
from native_smoke_terminal import terminal

UNIT = "positronic-broker-native.service"
SUPERVISOR = """#!/usr/bin/python3
import os, shlex, signal, sqlite3, subprocess, sys, time
from pathlib import Path
account = Path.home()
command = sys.argv[2]
failure = account / "fail"
if command == "show":
    unit = account / ".config/systemd/user/positronic-broker-native.service"
    if "ActiveState" in sys.argv:
        print("active" if (account / "pid").exists() else "inactive")
    elif "FragmentPath" in sys.argv:
        print(unit if unit.exists() else "")
    elif "DropInPaths" in sys.argv:
        print(" ".join(str(path) for path in unit.with_suffix(".service.d").glob("*.conf")))
    elif "MainPID" in sys.argv:
        if os.environ.get("TEST_INSTALL_CONSOLE"):
            for _ in range(300):
                if (account / "readiness-released").exists():
                    break
                time.sleep(.05)
            else:
                sys.exit(1)
        if failure.exists() and failure.read_text() == "commit":
            failure.unlink()
            os.kill(os.getppid(), signal.SIGKILL)
        print((account / "pid").read_text() if (account / "pid").exists() else "0")
    else:
        print("enabled" if (account / "enabled").exists() else "disabled")
elif command == "daemon-reload":
    if failure.exists() and failure.read_text() == "interrupt":
        failure.unlink()
        os.kill(os.getppid(), signal.SIGKILL)
    if failure.exists() and failure.read_text() == "reload":
        failure.unlink()
        print("fixture-private-subprocess-output", file=sys.stderr)
        sys.exit(1)
elif command == "start":
    if os.environ.get("TEST_INSTALL_CONSOLE"):
        for _ in range(300):
            if (account / "start-released").exists():
                break
            time.sleep(.05)
        else:
            sys.exit(1)
    unit = (account / ".config/systemd/user/positronic-broker-native.service").read_text()
    args = [shlex.split(line.split("=", 1)[1]) for line in unit.splitlines()
            if line.startswith(("ExecStart=", "ExecStartPost="))]
    with (account / "server.log").open("ab") as logs:
        server = subprocess.Popen(args[0], stdout=logs, stderr=logs, start_new_session=True)
    (account / "pid").write_text(str(server.pid))
    if subprocess.run(args[1]).returncode:
        sys.exit(1)
    if failure.exists() and failure.read_text() == "start":
        failure.unlink()
        with sqlite3.connect(os.environ["TEST_DB"]) as db:
            db.execute("CREATE TABLE failed_candidate_change (id INTEGER)")
        sys.exit(1)
elif command == "stop":
    pidfile = account / "pid"
    if pidfile.exists():
        pid = int(pidfile.read_text())
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        for _ in range(100):
            state = Path(f"/proc/{pid}/stat")
            if not state.exists() or state.read_text().rsplit(")", 1)[1].split()[0] == "Z":
                break
            time.sleep(.05)
        else:
            sys.exit(1)
        pidfile.unlink()
elif command == "enable":
    (account / "enabled").touch()
elif command == "disable":
    (account / "enabled").unlink(missing_ok=True)
else:
    raise RuntimeError("Unexpected boot-policy mutation")
"""


def loaded_library(pid, name, symbol):
    mappings = Path(f"/proc/{pid}/maps").read_text()
    paths = set()
    for line in mappings.splitlines():
        fields = line.split(maxsplit=5)
        if len(fields) != 6:
            continue
        path = fields[5]
        if ("/.bun-" in path and path.endswith(".so")) or path.endswith("/opencode"):
            paths.add(Path(path))
    needle = name.encode()
    return name in mappings or any(symbol in (data := path.read_bytes()) or needle in data for path in paths)


def diagnostic_logs(output, account):
    paths = re.findall(r"(?:Bootstrap log|Private diagnostic log): (.+?)(?:\. It remains after data removal\.)?$",
                       output, re.MULTILINE)
    logs = []
    for value in paths:
        path = Path(value)
        assert path.parent.parent == account
        assert path.parent.stat().st_mode & 0o777 == 0o700
        assert path.stat().st_mode & 0o777 == 0o600
        logs.append(path.read_text())
    return logs


def guided_output(release, archive, archive_sha, fixture, env, port):
    build, package = verify(release)
    scripts = ROOT / "scripts"
    spec = importlib.util.spec_from_file_location("native_release", scripts / "positronic-native-release.py")
    native_release = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(native_release)
    manifest = native_release.identity(build["version"], build["commit"])
    manifest["assets"] = [dict(target=target, name=archive.name, sha256=archive_sha, inventorySha256=package)
                          for target in native_release.SUFFIXES]
    native_release.add_bootstraps(fixture, manifest)
    account = fixture / "guided-account"
    account.mkdir(mode=0o700)
    env = dict(env, HOME=str(account), NO_COLOR="1", TEST_INSTALL_CONSOLE="1", TEST_LINGER="no")
    command = [shutil.which("sh", path=env["PATH"]), fixture / "install", "--archive", archive]

    def check_output(output, state, *, healthy):
        assert output.count(f"Positronic {build['version']} is {state}") == 1, output
        assert output.count("Open Positronic") == 1, output
        assert "Packaged operation finished" not in output and "\x1b[" not in output, output
        assert ("Running and healthy" in output) == healthy, output
        assert "Starts when the user manager starts, usually at next login" in output, output
        assert build["commit"] not in output and archive_sha not in output and package not in output, output
        logs = diagnostic_logs(output, account)
        assert len(logs) == 2 and archive_sha in logs[0] and package in logs[1], output

    try:
        with terminal(command, env=env) as console:
            for marker, answer in (
                (b"Press Enter to install with the recommended configuration.", "customize"),
                (b"Private state directory", ""),
                (b"Projects directory (must be named Projects)", ""),
                (b"without Docker", ""),
                (b"Loopback port", str(port)),
                (b"This also starts the service now", "yes"),
                (b"Keep running after your last login ends", "no"),
                (b"Press Enter to install with these choices.", ""),
            ):
                console.expect(marker)
                console.write(answer + "\n")
            for marker in (b"Archive: Reading", b"Integrity: Verifying", b"Service: Starting the user service"):
                console.expect(marker, seconds=60)
            assert not (account / "pid").exists(), console.transcript()
            (account / "start-released").touch()
            console.expect(b"Readiness: Checking whether Positronic is ready")
            assert b"Running and healthy" not in console.output, console.transcript()
            (account / "readiness-released").touch()
            console.expect(b"Use /connect to configure your provider.")
            console.wait()
            while console.poll():
                pass
            output = console.output.decode().replace("\r", "")
            check_output(output, "ready", healthy=True)
            assert '"release":' not in output and "Use /connect to configure your provider." in output
            assert output.rstrip().endswith("Explain in one sentence what you can do.")
    finally:
        if (account / "pid").exists():
            subprocess.run(["systemctl", "--user", "stop", UNIT], env=env, check=True)

    env.pop("NO_COLOR")
    env["TERM"] = "dumb"
    with tempfile.TemporaryFile() as stdout, terminal(command, env=env, stdout=stdout) as console:
        console.expect(b"Start the service now")
        console.write("no\n")
        console.expect(b"Open Positronic", seconds=60)
        console.wait()
        while console.poll():
            pass
        check_output(console.output.decode().replace("\r", ""), "prepared", healthy=False)
        stdout.seek(0)
        result = json.load(stdout)
        assert set(result) == {"release", "package", "sha256", "backup", "unit", "database"}
        assert result["package"] == package and result["sha256"] == build["sha256"]
    print("PASS generated installer in a PTY and with stderr interactive and stdout captured", flush=True)


def test(release, fixture, supervision=False, without_docker=False):
    os.umask(0o077)
    account = fixture / "account"
    account.mkdir()
    home = account / ".positronic"
    home.mkdir()
    tools = fixture / "tools"
    tools.mkdir()
    loginctl = '#!/bin/sh\necho "$*" >> "$HOME/linger-calls"\necho "${TEST_LINGER:-yes}"\n'
    for name, content in (("systemctl", SUPERVISOR), ("loginctl", loginctl)):
        (tools / name).write_text(content)
        (tools / name).chmod(0o700)
    database = home / "runtime/data/opencode/opencode-positronic-oci.db"
    env = dict(PATH=str(tools) + ":" + os.environ["PATH"], HOME=str(account), TEST_DB=str(database),
               OPENCODE_DISABLE_MODELS_FETCH="true", PYTHONDONTWRITEBYTECODE="1", TERM="xterm-256color")
    if without_docker:
        for name in ("python3", "git", "rg", "openssl", "sh", "bash", "uname", "dirname", "cat"):
            (tools / name).symlink_to(shutil.which(name))
        env.update(PATH=str(tools), DOCKER_HOST="unix://" + str(fixture / "absent-docker.sock"))
        assert shutil.which("docker", path=env["PATH"]) is None
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    launcher = account / ".local/bin/positronic"
    deployment = account / ".config/positronic/native.json"
    unit = account / ".config/systemd/user" / UNIT
    config = home / "runtime/config/opencode/opencode.jsonc"
    root = account / ".local/share/positronic/native"
    receipt = root / "deployment.lock"
    archives = {}

    def archive_hash(source):
        path = fixture / (source.name + ".tar.gz")
        with tarfile.open(path, "w:gz", compresslevel=1) as archive:
            archive.add(source, arcname="release")
        with path.open("rb") as stream:
            archives[source] = hashlib.file_digest(stream, "sha256").hexdigest()

    archive_hash(release)
    guided_output(release, fixture / (release.name + ".tar.gz"), archives[release], fixture, env, port)

    def assert_activation(source):
        build = json.loads((source / "build.json").read_text())
        assert json.loads(receipt.read_text()) == dict(
            version=build["version"], commit=build["commit"], target="linux-x86_64",
            os="linux", architecture="x86_64", archiveSha256=archives[source],
        )

    def invoke(source, *options, fails=None, stage=None, killed=False, with_archive=True):
        archive_options = (["--archive-sha256", archives[source], "--inventory-sha256", verify(source)[1]]
                           if with_archive and source in archives else [])
        result = subprocess.run([sys.executable, ROOT / "scripts/positronic-native-install.py",
                                 "--release", source, "--home", home, "--profile", "standalone", "--port", str(port),
                                 *archive_options, *options], env=env, cwd=account,
                                capture_output=True, text=True, timeout=120)
        if killed:
            assert result.returncode == -9, result.stderr
            return None
        logs = diagnostic_logs(result.stderr, account)
        assert len(logs) == 1, result.stderr
        logged = logs[0]
        assert "fixture-private-subprocess-output" not in result.stderr + logged
        assert "\x1b" not in result.stderr
        if stage:
            assert stage in logged, logged
        if fails:
            assert result.returncode == 1 and fails in result.stderr, (result.returncode, result.stderr)
            assert "Running and healthy" not in result.stderr and not result.stdout
            if fails in ("start failed", "daemon-reload failed"):
                assert "Recovery completed" in result.stderr and "journalctl --user -u" in result.stderr
                assert "No deployment changes were applied" not in result.stderr
            if fails == "Previous install interrupted":
                assert "requires reconciliation" in result.stderr and "Recovery completed" not in result.stderr
            return None
        assert result.returncode == 0, result.stderr
        assert "[Summary] INFO Open Positronic" in logged
        assert result.stderr.count("Open Positronic") == 1
        if "--start" not in options and "--enable" not in options:
            assert "Start deferred" in result.stderr and "Running and healthy" not in result.stderr
            assert f"  systemctl --user start {UNIT}" in result.stderr
        else:
            assert "Running and healthy" in result.stderr
        return json.loads(result.stdout)

    def stop():
        subprocess.run([tools / "systemctl", "--user", "stop"], env=env, check=True)

    # The clean seed refuses a redirected skill directory.
    victim = fixture / "victim"
    victim.mkdir()
    skills = home / "global-skills"
    skills.symlink_to(victim, target_is_directory=True)
    invoke(release, fails="positronic-seed")
    assert not list(victim.iterdir()) and not deployment.exists()
    skills.unlink()

    project = fixture / "project"
    project.mkdir()
    subprocess.run(["git", "init", "-q", project], env=env, check=True)
    (project / "proof.txt").write_text("native-search-fixture\n")
    try:
        (account / "fail").write_text("start")
        invoke(release, "--start", fails="start failed")
        assert not receipt.exists()
        first = invoke(release, "--journal-okf")
        assert not receipt.exists()
        login_env = dict(env, SHELL="/bin/bash")
        profile = account / ".bash_profile"
        profile.write_text('if [ -d "$HOME/.local/bin" ]; then export PATH="$HOME/.local/bin:$PATH"; fi\n')
        bash = shutil.which("bash", path=env["PATH"])
        login_command = [bash, "-lc", 'command -v positronic && exec positronic --version']
        assert subprocess.check_output(login_command, env=login_env, text=True).splitlines() == [
            str(launcher), json.loads((release / "build.json").read_text())["version"],
        ]
        subprocess.run([tools / "systemctl", "--user", "start", UNIT], env=env, check=True, timeout=105)
        assert_activation(release)
        subprocess.run([tools / "systemctl", "--user", "enable", UNIT], env=env, check=True)
        assert config.exists() and (home / "identity/SOUL.md").is_file()
        assert (skills / "mcp-docker-workflow/SKILL.md").is_file()
        assert subprocess.check_output([launcher, "db", "path"], env=env, text=True).strip() == str(database)
        settings = json.loads(deployment.read_text())
        password = Path(settings["passwordFile"]).read_text().strip()
        cert = settings.get("placement", {}).get("tls-server")
        tls = ssl.create_default_context(cafile=cert) if cert else None
        url = f"{'https' if cert else 'http'}://127.0.0.1:{port}"
        # Native content search and OpenTUI, with no provider traffic.
        headers = {"Authorization": "Basic " + base64.b64encode(("opencode:" + password).encode()).decode(),
                   "x-opencode-directory": str(project)}
        request = urllib.request.Request(f"{url}/find?pattern=native-search-fixture", headers=headers)
        with urllib.request.urlopen(request, timeout=15, context=tls) as response:
            assert any(item["path"]["text"] == "proof.txt" for item in json.load(response))
        request = urllib.request.Request(f"{url}/find/file?query=proof&type=file", headers=headers)
        deadline = time.monotonic() + 10
        while True:
            with urllib.request.urlopen(request, timeout=15, context=tls) as response:
                paths = json.load(response)
                if any(Path(path).name == "proof.txt" for path in paths):
                    break
            assert time.monotonic() < deadline, paths
            time.sleep(.2)
        server_pid = (account / "pid").read_text()
        assert loaded_library(server_pid, "libfff_c.so", b"fff_create_instance")
        sleeper = subprocess.Popen(["/bin/sleep", "60"], start_new_session=True)
        job_dir = home / "runtime/tmp/opencode/shell-jobs"
        job_dir.mkdir(parents=True, exist_ok=True)
        job_receipt = job_dir / "fixture-job.json"
        job_command = job_dir / "fixture-job.command"
        try:
            assert sleeper.pid not in (os.getpid(), int(server_pid))
            job_receipt.write_text(json.dumps({"state": "running", "pid": sleeper.pid, "location": str(home)}))
            job_command.write_text("/bin/sleep 60\n")
            refused = subprocess.run([ROOT / "scripts/uninstall"], env=env, cwd=account,
                                     capture_output=True, text=True, timeout=30)
            assert refused.returncode != 0 and "Reconcile sessions, pending inputs and jobs" in refused.stderr, refused.stderr
            assert (account / "pid").is_file() and launcher.is_file() and unit.is_file()
            assert (account / "enabled").is_file() and not (root / ".uninstall-pending").exists()
            assert sleeper.poll() is None
        finally:
            sleeper.kill()
            sleeper.wait(timeout=5)
            job_receipt.unlink(missing_ok=True)
            job_command.unlink(missing_ok=True)
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 30, 120, 0, 0))
        tui = subprocess.Popen([bash, "-lc", "exec positronic"], stdin=slave, stdout=slave, stderr=slave,
                               env=login_env, cwd=account)
        os.close(slave)
        try:
            transcript = bytearray()
            deadline = time.monotonic() + 30
            while b"Ask anything" not in transcript and time.monotonic() < deadline and tui.poll() is None:
                if select.select([master], [], [], .25)[0]:
                    transcript.extend(os.read(master, 65536))
            assert b"Ask anything" in transcript, transcript[-1000:]
            assert loaded_library(tui.pid, "libopentui.so", b"createOptimizedBuffer")
        finally:
            tui.terminate()
            tui.wait(timeout=10)
            os.close(master)
    finally:
        stop()

    if supervision:
        from native_supervision import qualify
        qualify(account, unit, deployment, launcher, env["PATH"] if without_docker else None)
        return

    skill = skills / "mcp-docker-workflow/SKILL.md"
    skill.write_text("operator customization\n")
    dropin = unit.with_name(UNIT + ".d") / "local.conf"
    dropin.parent.mkdir()
    dropin.write_text("[Service]\nNice=5\n")
    previous = {file: file.read_bytes() for file in (launcher, deployment, unit, dropin, config, skill)}
    changed = fixture / "changed"
    shutil.copytree(release, changed)
    with (changed / "opencode.jsonc").open("a") as target:
        target.write("\n// Different packaged config, same executable.\n")
    invoke(changed, fails="release inventory")
    record = json.loads((changed / "build.json").read_text())
    record["files"] = inventory(changed)
    (changed / "build.json").write_text(json.dumps(record))
    archive_hash(changed)

    previous_receipt = receipt.read_bytes()
    try:
        for fault in ("reload", "start"):
            (account / "fail").write_text(fault)
            invoke(changed, "--start", fails="daemon-reload" if fault == "reload" else "start failed",
                   stage="[Recovery] OK Recovery completed")
            assert all(path.read_bytes() == content for path, content in previous.items())
            assert receipt.read_bytes() == previous_receipt
            with sqlite3.connect(database) as db:
                assert not db.execute("SELECT 1 FROM sqlite_schema WHERE name='failed_candidate_change'").fetchone()
        second = invoke(changed)
        assert json.loads(deployment.read_text())["archiveSha256"] == archives[changed]
        assert receipt.read_bytes() == previous_receipt
        (account / "fail").write_text("commit")
        invoke(changed, "--start", killed=True)
        assert (root / ".install-pending").is_file()
        assert receipt.read_bytes() == previous_receipt
        subprocess.run([launcher, "reconcile-activation"], env=env, check=True, timeout=15)
        assert not (root / ".install-pending").exists()
        assert_activation(changed)
    finally:
        stop()
    checked = receipt.read_bytes()
    retry = invoke(changed, with_archive=False)
    assert receipt.read_bytes() == checked
    assert json.loads(deployment.read_text())["archiveSha256"] == archives[changed]
    assert second["package"] != first["package"] and second["sha256"] == first["sha256"]
    assert retry["package"] == second["package"] and retry["backup"] != second["backup"]
    assert Path(second["backup"], "database.sqlite").is_file()
    assert dropin.read_bytes() == previous[dropin] and skill.read_bytes() == previous[skill]
    assert Path(settings["passwordFile"]).read_text().strip() == password
    assert json.loads(deployment.read_text())["environment"]["POSITRONIC_JOURNAL_OKF"] == "1"
    assert not (account / "pid").exists()
    assert (account / "enabled").exists()
    alternative = account / ".other-state"
    alternative.mkdir()
    invoke(changed, "--home", alternative, fails="HOME change requires")
    assert not list(alternative.iterdir())
    subprocess.run([tools / "systemctl", "--user", "start", UNIT], env=env, check=True, timeout=105)
    stop()

    def uninstall(fails=None, *, pending=False, scope=None, timeout=30):
        result = subprocess.run([ROOT / "scripts/uninstall"], env=env, cwd=account,
                                capture_output=True, text=True, timeout=timeout)
        logs = diagnostic_logs(result.stderr, account)
        assert len(logs) == 1, result.stderr
        logged = logs[0]
        assert "fixture-private-subprocess-output" not in result.stderr + logged
        if pending:
            assert "Removal may be partial" in logged and ".uninstall-pending" in logged
        if fails:
            assert result.returncode != 0 and fails in result.stderr, result.stderr
        else:
            assert result.returncode == 0, result.stderr
        if scope is True:
            assert "Removal scope" in result.stderr and str(launcher) in result.stderr, result.stderr
            assert "Removed installation record" in result.stderr, result.stderr
        elif scope is False:
            assert "Removal scope" not in result.stderr, result.stderr
            assert "already removed" in result.stderr, result.stderr
        return result

    def assert_inventory(record):
        recorded = record["installationInventory"]
        assert recorded["schema"] == 1 and recorded["version"] == record["version"]
        assert recorded["service"] == {"kind": "systemd-user", "id": UNIT, "owner": os.getuid()}
        components = recorded["components"]
        assert components[str(launcher)]["role"] == "launcher"
        assert components[str(account / ".local/bin/positronic-server-cli")]["role"] == "cli"
        assert components[str(unit)]["role"] == "unit"
        assert [path for path, entry in components.items() if entry["role"] == "release"] == [record["release"]]
        assert {path: entry["sha256"] for path, entry in components.items() if entry["role"] != "release"} == record["managedComponents"]
        data = recorded["data"]
        if record.get("managedHome") is None:
            assert str(home) not in data
        else:
            assert data[str(home)] == {"role": "state", "owner": os.getuid(), "identity": record["managedHome"]}
        for path, identity in record["managedBackups"].items():
            assert data[path] == {"role": "backup", "owner": os.getuid(), "identity": identity}
        for path, digest in record["managedCredentials"].items():
            assert data[path] == {"role": "credential", "owner": os.getuid(), "sha256": digest}

    installed = json.loads(deployment.read_text())
    assert_inventory(installed)
    installed.pop("installationInventory")
    deployment.write_text(json.dumps(installed, indent=2) + "\n")
    uninstall(fails="No installation inventory")
    assert launcher.is_file() and unit.is_file() and not (root / ".uninstall-pending").exists()
    invoke(changed)
    assert_inventory(json.loads(deployment.read_text()))

    uninstall(fails="drop-ins")
    dropin.unlink()
    current_launcher = launcher.read_bytes()
    launcher.write_bytes(current_launcher + b"# modified\n")
    uninstall(fails="was modified")
    launcher.write_bytes(current_launcher)
    preserved = {path: path.read_bytes() for path in (database, config, skill, Path(settings["passwordFile"]))}
    expected_activation = json.loads(receipt.read_text())
    lock = root / ".install.lock"
    lock_identity = lock.stat()
    (account / "fail").write_text("reload")
    uninstall(fails="daemon-reload", pending=True)
    invoke(changed, fails="Previous uninstall interrupted")
    uninstall(scope=True)
    removed_path = deployment.with_name("native-removed.json")
    removed_record = json.loads(removed_path.read_text())
    assert removed_record["removed"] is True
    assert removed_record["activation"] == expected_activation
    for key in ("binary", "release", "package", "sha256", "managedComponents", "cli"):
        assert key not in removed_record, key
    assert removed_record["home"] == str(home)
    assert removed_record["database"] == str(database)
    assert Path(removed_record["projects"]).is_dir()
    assert Path(removed_record["opencodeConfig"]).read_bytes() == preserved[config]
    assert removed_record["managedBackups"]
    assert all(Path(path).is_dir() for path in removed_record["managedBackups"])
    assert (project / "proof.txt").read_text() == "native-search-fixture\n"
    uninstall(scope=False)
    assert json.loads(removed_path.read_text())["activation"] == expected_activation
    assert not receipt.exists()
    assert os.path.samestat(lock_identity, lock.stat())
    assert all(not path.exists() for path in (launcher, deployment, unit))
    assert not Path(second["release"]).exists() and Path(first["release"]).exists()
    assert all(path.read_bytes() == content for path, content in preserved.items())
    invoke(changed)
    assert not removed_path.exists()
    published = json.loads(deployment.read_text())
    assert "removed" not in published and "activation" not in published
    assert not receipt.exists()
    assert all(path.exists() for path in (launcher, deployment, unit))
    other = unit.with_name("other.service")
    other_text = "[Service]\nExecStart=/bin/true\n"
    other.write_text(other_text)
    socket_unit = unit.with_suffix(".socket")
    socket_unit.write_text("[Socket]\nListenStream=1\n")
    uninstall(fails="On-demand startup")
    assert launcher.is_file() and unit.is_file() and socket_unit.is_file() and other.is_file()
    assert not (root / ".uninstall-pending").exists()
    socket_unit.unlink()
    (account / "enabled").touch()
    wants = unit.parent / "default.target.wants" / UNIT
    wants.parent.mkdir()
    wants.symlink_to(Path("..") / UNIT)
    subprocess.run([tools / "systemctl", "--user", "start", UNIT], env=env, check=True, timeout=105)
    try:
        with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True, timeout=5) as before:
            sessions_before = before.execute("SELECT count(*) FROM session").fetchone()[0]
        config_before = config.read_bytes()
        uninstall(scope=True, timeout=60)
        assert not wants.exists() and not unit.exists() and not launcher.exists() and not (account / "pid").exists()
        assert other.read_text() == other_text
        assert not receipt.exists()
        running_removed = json.loads(deployment.with_name("native-removed.json").read_text())
        assert running_removed["removed"] is True
        assert running_removed["activation"]["archiveSha256"] == archives[changed]
        assert config.read_bytes() == config_before
        with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True) as after:
            assert after.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
            assert after.execute("SELECT count(*) FROM session").fetchone()[0] == sessions_before
        assert (project / "proof.txt").is_file()
    finally:
        if (account / "pid").exists():
            stop()
    linger_log = (account / "linger-calls").read_text()
    assert "enable-linger" not in linger_log and "disable-linger" not in linger_log and "Linger" in linger_log
    invoke(changed)
    assert not deployment.with_name("native-removed.json").exists()
    assert "removed" not in json.loads(deployment.read_text())
    assert all(path.exists() for path in (launcher, deployment, unit))
    database.rename(database.with_suffix(".saved"))
    invoke(changed, fails="existing database is missing")
    assert not database.exists()
    database.with_suffix(".saved").rename(database)
    (account / "fail").write_text("interrupt")
    interrupted = subprocess.run(
        [sys.executable, ROOT / "scripts/positronic-native-install.py", "--release", changed, "--home", home],
        env=env, cwd=account, capture_output=True, text=True, timeout=120,
    )
    assert interrupted.returncode == -9 and (root / ".install-pending").is_file(), interrupted.stderr
    serve = next(line for line in unit.read_text().splitlines() if line.startswith("ExecStart="))
    rejected = subprocess.run(shlex.split(serve.partition("=")[2]), env=env, cwd=account,
                              capture_output=True, text=True, timeout=10)
    assert rejected.returncode == 78 and "Reconcile the interrupted installation" in rejected.stderr
    recovery = subprocess.run([launcher, "reconcile-activation"], env=env, capture_output=True, text=True, timeout=10)
    assert recovery.returncode == 78 and "did not reach activation" in recovery.stderr
    assert not receipt.exists()
    invoke(changed, fails="Previous install interrupted")
    uninstall(fails="interrupted installation")
    print("PASS install, TUI/search, deferred start, activation receipt and reconciliation, upgrade, rollback and removal")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", type=Path, required=True)
    parser.add_argument("--supervision", action="store_true", help="exercise the fixture under real user systemd")
    parser.add_argument("--without-docker", action="store_true", help="use a PATH without Docker and an absent Engine endpoint")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="positronic-native-install-test-") as temporary:
        test(args.release.resolve(strict=True), Path(temporary), args.supervision, args.without_docker)
