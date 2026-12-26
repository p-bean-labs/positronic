#!/usr/bin/env python3
"""Exercise the exact candidate archive on its target operating system."""

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import plistlib
import shutil
import socket
import stat
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from positronic_native_package import BINARIES, digest, extract, verify
from native_smoke_terminal import terminal


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--package", type=Path)
    source.add_argument("--distribution", type=Path, help="exercise the verified versioned assets on a hosted runner")
    parser.add_argument("--target", choices=BINARIES, required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--commit", required=True)
    args = parser.parse_args()

    operating_system = platform.system()
    machine = platform.machine().lower()
    supported = {"linux-x86_64": ("Linux", "x86_64"), "macos-arm64": ("Darwin", "arm64"),
                 "windows-x64": ("Windows", "amd64")}
    if (operating_system, machine) != supported[args.target]:
        raise ValueError(f"The {args.target} test requires its native host, got {operating_system} {machine}")

    if args.distribution:
        if args.target == "linux-x86_64":
            parser.error("The portable lifecycle smoke requires macOS or Windows")
        manifest = json.loads((args.distribution / "native-release.json").read_bytes())
        if (manifest["version"], manifest["commit"]) != (args.version, args.commit):
            raise ValueError("The verified distribution differs from the expected version or commit")
        asset = next(asset for asset in manifest["assets"] if asset.get("target") == args.target)
        exercise_installed_lifecycle(args.distribution.resolve(), args, asset["sha256"], asset["inventorySha256"],
                                     bootstrap_archive=asset["name"])
        return
    if not args.build:
        parser.error("--package requires --build")

    package = json.loads((args.package / "package-record.json").read_bytes())
    expected = (args.target, args.version, args.commit)
    if (package["architecture"], package["version"], package["commit"]) != expected:
        raise ValueError("Unexpected archive target, version, or commit")
    if Path(package["asset"]).name != package["asset"]:
        raise ValueError("The archive record must name a file in the package directory")
    archive = args.package / package["asset"]
    if digest(archive) != package["sha256"]:
        raise ValueError("Archive SHA-256 differs")

    with tempfile.TemporaryDirectory(prefix=".native-package-smoke-", dir=args.package.parent) as work:
        work = Path(work)
        extracted = work / "extracted"
        release = extract(archive, extracted, args.target)
        record, identity = verify(release, architecture=args.target)
        if (record["version"], record["commit"], identity) != (args.version, args.commit, package["inventorySha256"]):
            raise ValueError("Unexpected released inventory, version, or commit")
        binary = release / BINARIES[args.target]
        source_record = json.loads((args.build / "release/build.json").read_bytes())
        if record != source_record:
            raise ValueError("The extracted archive differs from the build used to inspect bundled libraries")
        metafile = next((args.build / "dist").glob("*/metafile.json"))
        outputs = json.loads(metafile.read_bytes())["outputs"]
        bundled = {Path(name).name for output in outputs.values() for name in output["inputs"]}
        libraries = {record["requirements"]["tui"], record["requirements"]["search"]}
        if not libraries <= bundled:
            raise ValueError(f"Missing bundled native libraries: {', '.join(sorted(libraries - bundled))}")

        links = verify_executable(binary, args.target, release)
        home = work / "home"
        home.mkdir(mode=0o700)
        environment = dict(os.environ, HOME=str(home), USERPROFILE=str(home), APPDATA=str(home / "appdata"),
                           LOCALAPPDATA=str(home / "localappdata"), POSITRONIC_HOME=str(home / "positronic"),
                           POSITRONIC_SKILL_ASSETS_DIR=str(release / "share/templates/global-skills"))
        environment.update({f"XDG_{part.upper()}_HOME": str(home / part) for part in ("data", "config", "state", "cache")})
        reported = subprocess.check_output([binary, "--version"], text=True, cwd=home, env=environment, timeout=60).strip()
        if reported != args.version:
            raise ValueError(f"Expected executable version {args.version}, got {reported}")
        if args.target != "linux-x86_64":
            exercise_installed_lifecycle(release, args, package["sha256"], identity)

    evidence = json.dumps({"package": package, "system": platform.platform(), "reportedVersion": reported,
                           "bundledLibraries": sorted(libraries), "dependencyInspection": links}, indent=2)
    (args.package / "smoke-record.json").write_text(evidence + "\n", encoding="utf-8")
    print(evidence)


def port_hold_diagnostic(port, state):
    """Print the TCP MSL, the serve lock owner and the sockets on this port.

    A busy loopback port after stop is either TIME_WAIT or a live listener.
    The MSL and the socket table choose which one. This never replaces the
    original lifecycle error.
    """
    print(f"Port hold diagnostic for 127.0.0.1:{port}", flush=True)

    def emit(command, keep=None):
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=15)
        except (OSError, subprocess.SubprocessError) as error:
            print(f"{Path(command[0]).name} failed: {error}", flush=True)
            return
        text = result.stdout or ""
        rows = text.splitlines()
        if keep is not None:
            rows = [line for line in rows if keep(line)]
        detail = "\n".join(rows).strip() or (result.stderr or "").strip() or "(no output)"
        print(f"{Path(command[0]).name} exit {result.returncode}: {detail}", flush=True)

    if sys.platform == "darwin":
        token = f".{port}"
        emit(["/usr/sbin/sysctl", "net.inet.tcp.msl"])
        emit(["/usr/sbin/lsof", "-nP", f"-iTCP:{port}"])
        emit(["/usr/sbin/netstat", "-anv", "-p", "tcp"],
             keep=lambda line: any(piece.endswith(token) for piece in line.split()))
    owner_path = state / "runtime" / "serve.lock" / "owner.json"
    print(f"serve.lock owner present: {owner_path.is_file()}", flush=True)
    if not owner_path.is_file():
        return
    try:
        info = json.loads(owner_path.read_bytes())
        pid = info.get("pid")
    except (OSError, json.JSONDecodeError, UnicodeError) as error:
        print(f"serve.lock owner unreadable: {error}", flush=True)
        return
    alive = "absent"
    if type(pid) is int and 0 < pid < 2**32:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            alive = "dead"
        except PermissionError:
            alive = "alive"
        except OSError as error:
            alive = f"oserror {getattr(error, 'errno', '')}"
        else:
            alive = "alive"
    print(f"serve.lock pid {pid} is {alive}", flush=True)


def exercise_installed_lifecycle(release, args, checksum, inventory, *, bootstrap_archive=None):
    # Native supervisor smoke is enabled only on disposable hosted runners.
    if os.environ.get("GITHUB_ACTIONS") != "true":
        return
    root = Path.home().resolve() / ".positronic-native"
    if root.exists():
        raise ValueError("Installed smoke requires a clean runner account")
    windows = args.target == "windows-x64"
    launcher = root / ("positronic.cmd" if windows else "positronic")
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    if windows:
        shell = ["pwsh", "-NoProfile", "-File"]
        install = [*shell, release / "positronic-native-install.ps1", "-Version", args.version, "-Commit", args.commit,
                   "-ArchiveSha256", checksum, "-InventorySha256", inventory, "-Port", str(port), "-DeferStart", "-Login"]
        uninstall = [*shell, release / "uninstall.ps1"]
        purge = "-Purge"
    else:
        install = [release / "positronic-native-install", "--version", args.version, "--commit", args.commit,
                   "--archive-sha256", checksum, "--inventory-sha256", inventory, "--port", str(port), "--defer-start", "--login"]
        uninstall = [release / "uninstall"]
        purge = "--purge"
    guided = None
    state = root / "state"
    if bootstrap_archive:
        if windows:
            local_archive = ["-Archive", release / bootstrap_archive]
            guided = [*shell, release / "install.ps1", *local_archive]
            install = [*guided, "-Port", str(port), "-DeferStart"]
            uninstall = [*shell, release / "uninstall.ps1", *local_archive]
        else:
            local_archive = ["--archive", release / bootstrap_archive]
            guided = ["sh", release / "install", *local_archive]
            install = [*guided, "--", "--port", str(port), "--defer-start"]
            uninstall = ["sh", release / "uninstall", *local_archive]
    environment = dict(os.environ, OPENCODE_DISABLE_MODELS_FETCH="true")

    def run(*command, failure=None):
        print(f"Installed lifecycle: {Path(command[0]).name} {command[1] if len(command) == 2 else ''}",
              flush=True)
        result = subprocess.run(command, capture_output=True, text=True, timeout=130, env=environment,
                                stdin=subprocess.DEVNULL)
        if failure:
            if result.returncode == 0 or failure not in result.stderr:
                raise ValueError(f"Expected refusal: {failure}\n{result.stderr}")
        elif result.returncode:
            detail = result.stdout + result.stderr
            if "Server port is still in use" in detail:
                try:
                    port_hold_diagnostic(port, state)
                except Exception as error:
                    print(f"Port hold diagnostic failed: {error}", flush=True)
            log = root / "server.log"
            if log.is_file():
                print(log.read_text(errors="replace")[-6000:])
            raise ValueError(f"Lifecycle command failed: {result.stdout}\n{result.stderr}")
        return result.stdout.strip()

    if guided:
        run(*guided, failure="requires an interactive terminal")
        if windows:
            blocked = ["pwsh", "-NoProfile", "-ExecutionPolicy", "Restricted"]
            if run(*blocked, "-Command", "Get-ExecutionPolicy") != "Restricted":
                raise ValueError("The restriction policy test requires an effective policy of Restricted")
            # PowerShell 7's concise view names the category SecurityError and the
            # sentence below. Windows PowerShell also includes PSSecurityException.
            refusal = subprocess.run([*blocked, "-File", *guided[len(shell):], "-Port", str(port)],
                                     capture_output=True, text=True, timeout=130, env=environment,
                                     stdin=subprocess.DEVNULL)
            detail = refusal.stderr + refusal.stdout
            if refusal.returncode == 0 or not any(marker in detail for marker in (
                    "PSSecurityException", "running scripts is disabled")):
                raise ValueError(f"Expected the execution policy to block the installer\n{detail}")
            print("Installed lifecycle: execution policy blocked the installer", flush=True)
            if root.exists():
                raise ValueError("An installation appeared despite the script execution policy")
        state = Path.home().resolve() / ".positronic-guided-smoke"
        projects = release
        prompts = [
            (b"Press Enter to install with the recommended configuration.", b"customize"),
            (b"Private state directory", str(state)),
            (b"Projects directory", str(projects / "Projects")),
        ]
        if args.target == "linux-x86_64":
            prompts.extend((
                (b"without Docker", b""),
                (b"Loopback port", str(port)),
                (b"This also starts the service now", b""),
                (b"Keep running after your last login ends", b""),
                (b"Start the service now", b""),
            ))
        else:
            prompts.extend((
                (b"Loopback port", str(port)),
                (b"Start automatically at sign-in", b""),
                (b"Start the service now", b""),
            ))
        prompts.append((b"Press Enter to install with these choices.", b""))
        output = terminal_responses(guided, prompts, environment, final=b"Use /connect to configure your provider.")
        if (output.count(f"Positronic {args.version} is ready".encode()) != 1
                or b"Running and healthy" not in output or b"Packaged operation finished" in output):
            raise ValueError("The guided installer did not show one ready summary")
    else:
        run(*install)

    deployment = json.loads((root / "native.json").read_bytes())
    if Path(deployment["home"]) != state or (guided and Path(deployment["projects"]) != projects):
        raise ValueError("Installation did not persist the selected paths")
    installed = Path(deployment["release"])
    build, installed_inventory = verify(installed, architecture=args.target)
    expected = (args.version, args.commit, inventory)
    if ((deployment["version"], deployment["commit"], deployment["package"]) != expected or
            (build["version"], build["commit"], installed_inventory) != expected or
            run(launcher, "--version") != build["version"]):
        raise ValueError("Installed launcher and deployment differ from the verified build")

    # Exercise the documented PATH correction in the target's terminal shell.
    shell_env = dict(environment, PATH=str(launcher.parent) + os.pathsep + environment["PATH"])
    if windows:
        probe = ["pwsh", "-NoProfile", "-NonInteractive", "-Command",
                 "(Get-Command positronic -ErrorAction Stop).Path; positronic --version"]
    else:
        probe = ["/bin/zsh", "-f", "-c", "command -v positronic && positronic --version"]
    resolved, version = subprocess.check_output(probe, env=shell_env, text=True, timeout=30).splitlines()
    if not Path(resolved).samefile(launcher) or version != build["version"]:
        raise ValueError("The bare positronic command did not resolve to the installed release")

    spec = importlib.util.spec_from_file_location("native_portable", installed / "positronic-native-portable.py")
    portable = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(portable)
    supervisor = portable.Supervisor(root, root.parent, deployment["login"])
    if supervisor.registered() != deployment["supervisor"]:
        raise ValueError("The supervisor differs from the prepared deployment")
    lock = root / "deployment.lock"
    lifecycle = root / "installation.lock"
    lifecycle_identity = lifecycle.stat()
    credential = Path(deployment["passwordFile"])
    credential_digest = digest(credential)
    if not guided:
        if lock.exists() or supervisor.running() or not portable.authority_released(state):
            raise ValueError("Deferred installation started or recorded an active authority")
        verify_login_registration(windows)
        pending = root / "install-pending.json"
        pending.write_text("{}\n")
        try:
            run(launcher, "start", failure="An installation was interrupted")
            run(sys.executable, installed / "positronic-native-portable.py", "serve",
                failure="Reconcile the interrupted installation")
            run(launcher, "stop")
            if lock.exists() or supervisor.running():
                raise ValueError("Startup proceeded during interrupted installation")
        finally:
            pending.unlink()
        # Use the supervisor entry point that login uses. The launcher also records
        # activation, so invoking it here would hide a missing login receipt.
        supervisor.start()
        portable.wait_for(lock.is_file, "Supervisor start did not record the first healthy activation", seconds=45)
    if not portable.health(deployment, supervisor):
        raise ValueError("The recorded supervisor does not own a ready authority of the installed version")
    system, architecture = args.target.split("-", 1)
    receipt = dict(version=args.version, commit=args.commit, target=args.target, os=system,
                   architecture=architecture, archiveSha256=checksum)
    if json.loads(lock.read_bytes()) != receipt:
        raise ValueError("Activated deployment differs from the verified package identity")
    print("Installed readiness smoke passed (verified build, supervised authority, activation record).", flush=True)
    if guided:
        # The session script stops the server after the TUI reconnect. Removal then
        # sees an idle, stopped installation and still clears the login entry.
        subprocess.run([sys.executable, Path(__file__).with_name("native-installed-session.py"),
                        "--version", args.version, "--commit", args.commit, "--already-running"],
                       env=environment, check=True, timeout=240)
    run(*uninstall)
    config = state / "opencode.jsonc"
    preserved = hashlib.sha256(config.read_bytes()).hexdigest()
    run(*install)
    deployment = json.loads((root / "native.json").read_bytes())
    run(*uninstall)
    print("Installed lifecycle: cancel purge and confirm purge", flush=True)
    if launcher.exists() or Path(deployment["release"]).exists() or digest(config) != preserved:
        raise ValueError("Removal left components or changed user configuration")
    run(*uninstall, purge, failure="requires an interactive terminal")
    if guided:
        run(*install)
    else:
        # Use the verified installer and the real supervisor. Lose the
        # installer process at the first attempt to persist healthy activation.
        interrupt = """
import os
from pathlib import Path
import runpy
import sys

sys.argv = sys.argv[1:]
sys.path.insert(0, str(Path(sys.argv[0]).parent))
entry = runpy.run_path(sys.argv[0])["main"]
namespace = entry.__globals__
record = namespace["record"]

def interrupted_record(path, value):
    if path.name == "deployment.lock":
        os._exit(87)
    record(path, value)

namespace["record"] = interrupted_record
entry(namespace["Diagnostics"]("Install", namespace["TARGET"], persist=False))
"""
        result = subprocess.run(
            [sys.executable, "-B", "-c", interrupt, release / "positronic-native-portable.py", "install",
             "--release", release, "--version", args.version, "--commit", args.commit, "--archive-sha256", checksum,
             "--inventory-sha256", inventory], env=environment, capture_output=True, text=True, timeout=130,
        )
        if result.returncode != 87 or lock.exists() or not (root / "install-pending.json").is_file():
            raise ValueError(f"Expected interruption before activation publication. {result.stderr}")
        run(launcher, "reconcile-activation")
        if json.loads(lock.read_bytes()) != receipt or (root / "install-pending.json").exists():
            raise ValueError("Reconciliation did not commit the healthy activation")
        run(launcher, "stop")
    if digest(config) != preserved or digest(credential) != credential_digest:
        raise ValueError("Reinstall did not preserve configuration and credentials")
    run(*uninstall)
    terminal_responses([*uninstall, purge], [(b"Type PURGE to confirm:", "cancel")])
    if digest(config) != preserved:
        raise ValueError("A cancelled purge changed user data")
    terminal_responses([*uninstall, purge], [(b"Type PURGE to confirm:", "PURGE")])
    if config.exists() or (state / "opencode.db").exists():
        details = []
        for path in (config, state / "opencode.db"):
            if not os.path.lexists(path):
                continue
            info = path.lstat()
            details.append(f"{path.name} mode={oct(info.st_mode)} nlink={info.st_nlink}")
        raise ValueError("Managed database or configuration remains after confirmed purge: " + ", ".join(details))
    for suffix in ("-wal", "-shm", "-journal"):
        if Path(str(state / "opencode.db") + suffix).exists():
            raise ValueError("Session history remains after confirmed purge")
    if not credential.is_file() or digest(credential) != credential_digest:
        raise ValueError("Confirmed purge removed or changed the server credential")
    if not (root / "native-removed.json").is_file():
        raise ValueError("Removed installation record was deleted while managed state remains")
    if not Path(deployment["projects"]).is_dir():
        raise ValueError("Confirmed purge removed the projects directory")
    if not os.path.samestat(lifecycle_identity, lifecycle.stat()):
        raise ValueError("Removal or reinstall replaced the account lifecycle lock")
    # Confirmed purge keeps the credential and native-removed.json. The same
    # disposable account then runs the registered-install test, which requires
    # no installation record. Remove only the tree this smoke created.
    def retry(function, target, _error):
        try:
            os.chmod(target, stat.S_IWRITE | stat.S_IREAD)
        except OSError:
            pass
        function(target)
    if sys.version_info >= (3, 12):
        shutil.rmtree(root, onexc=retry)
    else:
        shutil.rmtree(root, onerror=lambda function, target, _error: retry(function, target, _error))
    print("Installed lifecycle smoke passed (prepare, start, stop, reexecute, uninstall, reinstall and purge).")


def verify_login_registration(windows):
    label = "com.positronicbean.positronic.native"
    if windows:
        script = (
            "$ErrorActionPreference = 'Stop'; "
            "$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value; "
            f"$task = Get-ScheduledTask -TaskName ('{label}.' + $sid) -TaskPath '\\'; "
            "$trigger = @($task.Triggers); "
            "if ($task.State -ne 'Ready' -or $trigger.Count -ne 1 -or "
            "$trigger[0].CimClass.CimClassName -ne 'MSFT_TaskLogonTrigger' -or "
            "!$trigger[0].Enabled) { exit 1 }; "
            "$user = $trigger[0].UserId; "
            "if ($user -notmatch '^S-1-') { $user = "
            "([System.Security.Principal.NTAccount]::new($user)).Translate([System.Security.Principal.SecurityIdentifier]).Value }; "
            "if ($user -ne $sid) { exit 1 }"
        )
        subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
                       check=True, timeout=30)
        return
    plist = Path.home() / "Library/LaunchAgents" / f"{label}.plist"
    if plistlib.loads(plist.read_bytes()).get("RunAtLoad") is not True:
        raise ValueError("Login startup was requested but the LaunchAgent lacks RunAtLoad")
    loaded = subprocess.run(["launchctl", "print", f"gui/{os.getuid()}/{label}"],
                            capture_output=True, timeout=20)
    if not loaded.returncode:
        raise ValueError("The deferred LaunchAgent loaded before the first start")


def terminal_responses(command, responses, environment=None, *, final=None):
    with terminal(command, env=environment) as client:
        for prompt, response in responses:
            client.expect(prompt)
            if isinstance(response, bytes):
                response = response.decode()
            client.write(response + "\r")
        if final:
            client.expect(final, seconds=130)
        client.wait(seconds=130)
        return bytes(client.output)


def verify_executable(binary, target, release):
    if target == "macos-arm64":
        if subprocess.check_output(["lipo", "-archs", binary], text=True).strip() != "arm64":
            raise ValueError("macOS executable must be arm64")
        return subprocess.check_output(["otool", "-L", binary], text=True).splitlines()[1:]
    if target == "windows-x64":
        objdump = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "LLVM/bin/llvm-objdump.exe"
        output = subprocess.check_output([str(objdump) if objdump.is_file() else "llvm-objdump", "-p", binary], text=True)
        if "coff-x86-64" not in output:
            raise ValueError("Windows executable must be PE x86-64")
        return [line.strip() for line in output.splitlines() if "DLL Name:" in line]
    environment = dict(os.environ, LC_ALL="C")
    header = subprocess.check_output(["readelf", "-h", binary], env=environment, text=True)
    if "ELF64" not in header or "X86-64" not in header:
        raise ValueError("Linux executable must be ELF x86-64")
    seed = subprocess.check_output(["readelf", "-d", release / "positronic-seed"], env=environment, text=True)
    if "[libcrypto.so.3]" not in seed:
        raise ValueError("Linux seed helper must use libcrypto.so.3")
    subprocess.run([sys.executable, release / "positronic-native-install.py", "--help"], check=True,
                   stdout=subprocess.DEVNULL)
    executable = subprocess.check_output(["readelf", "-d", binary], env=environment, text=True)
    return [line.strip() for line in (executable + seed).splitlines() if "(NEEDED)" in line]


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, StopIteration, subprocess.SubprocessError) as error:
        sys.exit(f"Positronic native package smoke: {error}")
