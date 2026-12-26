"""Install and operate a verified standalone Positronic payload on macOS or Windows."""
import argparse
import base64
import csv
import ctypes
import hashlib
import http.client
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import secrets
import shlex
import shutil
import socket
import sqlite3
import stat
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True

from positronic_native_choices import check_record, empty_state, projects_path, state_path
from positronic_native_diagnostics import (
    ALREADY_REMOVED, ALREADY_REMOVED_SERVICE, PRESERVED_INSTALL, PRESERVED_REMOVAL, REMOVED_INSTALL, ROOT_INSTALL,
    DiagnosticError, DiagnosticParser, Diagnostics, install_service, public_failure, removal_messages,
    posix_launcher_guidance, restrict_windows_directory, text, tui_commands, use_language,
)
from positronic_native_activation import (
    ACTIVATION_NEXT, ACTIVATION_REMAINS, activation, observe_activation, read_activation,
    release_active_activation, removed_installation, sync_directory,
)
from positronic_native_lock import activation_permit, lifecycle_lock, supervisor_admission
from positronic_native_inventory import (
    PRESERVE, account_owner, confirm_entry, directory_entry, file_entry, make_inventory, require_inventory, scope_lines,
)
from positronic_native_purge import (
    IRREVERSIBLE, apply_purge, confirm_purge, delete_managed_tree, mcp_message, plan_purge, reconcile_mcp,
)
from positronic_native_quiesce import OUTSTANDING, UNCONFIRMED, require_quiescent
from positronic_native_package import BINARIES, digest, verify


WINDOWS = sys.platform == "win32"
LABEL = "com.positronicbean.positronic.native"
TARGET = "windows-x64" if WINDOWS else "macos-arm64"


def command(*args, check=True, timeout=90, **options):
    result = subprocess.run(args, capture_output=True, timeout=timeout, **options)
    if result.returncode and check:
        raise DiagnosticError(f"{Path(args[0]).name} failed with status {result.returncode}")
    return result


def redirected(path):
    info = path.lstat()
    return (stat.S_ISLNK(info.st_mode) or
            bool(getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT))


def identity(path):
    info = path.lstat()
    if (redirected(path) or path.resolve(strict=True) != path or not stat.S_ISDIR(info.st_mode) or
            (not WINDOWS and (info.st_uid != os.getuid() or info.st_mode & 0o022))):
        raise DiagnosticError(f"Unsafe managed directory: {path}")
    return [info.st_dev, info.st_ino]


def check_tree(path, expected):
    if identity(path) != expected:
        raise DiagnosticError(f"Managed directory was replaced: {path}")
    for entry in path.rglob("*"):
        info = entry.lstat()
        if (redirected(entry) or info.st_dev != expected[0] or os.path.ismount(entry) or
                (not WINDOWS and info.st_uid != os.getuid()) or
                not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode) and info.st_nlink == 1)):
            raise DiagnosticError(f"Unsafe entry in managed directory: {entry}")


def read(path):
    if redirected(path) or not path.is_file():
        raise DiagnosticError(f"Expected a regular file: {path}")
    return json.loads(path.read_bytes())


def record_present(path):
    """Return whether a JSON record is present.

    A symlink or other non-file is refused. Treating it as absent made a broken
    native.json look like no installation while its launcher and release remained.
    """
    if not os.path.lexists(path):
        return False
    if redirected(path) or not path.is_file():
        raise DiagnosticError(f"Expected a regular file: {path}")
    return True


def directory_present(path):
    """Return whether a managed directory is present. A symlink is refused."""
    if not os.path.lexists(path):
        return False
    if redirected(path) or not stat.S_ISDIR(path.lstat().st_mode):
        raise DiagnosticError(f"Unsafe managed directory: {path}")
    return True


def publish_activation(root, settings):
    receipt = activation(settings)
    if receipt is None:
        raise DiagnosticError("The registered release has no verified archive identity")
    record(root / "deployment.lock", receipt)


def file_operation(operation, *args, seconds=15):
    # Windows can retain a sharing lock while it scans a newly copied executable.
    deadline = time.monotonic() + seconds
    while True:
        try:
            return operation(*args)
        except OSError as error:
            if not WINDOWS or getattr(error, "winerror", None) not in (5, 32, 33) or time.monotonic() >= deadline:
                raise
            time.sleep(0.25)


def remove_tree(path):
    """Delete a managed directory, including Windows read-only files."""
    if WINDOWS:
        for entry in (path, *path.rglob("*")):
            try:
                os.chmod(entry, stat.S_IWRITE | stat.S_IREAD)
            except OSError:
                pass

        def retry(function, target, _error):
            try:
                os.chmod(target, stat.S_IWRITE | stat.S_IREAD)
            except OSError:
                pass
            function(target)

        if sys.version_info >= (3, 12):
            shutil.rmtree(path, onexc=retry)
        else:
            shutil.rmtree(path, onerror=lambda function, target, _error: retry(function, target, _error))
        return
    # A release can contain a group-writable file. Purge still refuses those.
    # The walk itself does not follow a symlink substituted for one of them.
    delete_managed_tree(path, identity(path), allow_shared_write=True)


def atomic(path, data, mode=0o600):
    if os.path.lexists(path) and (redirected(path) or not path.is_file()):
        raise DiagnosticError(f"Expected a regular file: {path}")
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            temporary.chmod(mode)
            file_operation(temporary.replace, path)
            sync_directory(path.parent)
        finally:
            temporary.unlink(missing_ok=True)


def record(path, value):
    atomic(path, (json.dumps(value, indent=2) + "\n").encode())


def windows_sid():
    value = command("whoami.exe", "/user", "/fo", "csv", "/nh").stdout.decode(errors="replace")
    sid = next(csv.reader(value.splitlines()))[-1]
    if not re.fullmatch(r"S-1-[0-9-]+", sid):
        raise DiagnosticError("Cannot identify the current Windows account")
    return sid


def powershell(script, *, timeout=90):
    prefix = "$ErrorActionPreference = 'Stop'; "
    encoded = base64.b64encode((prefix + script).encode("utf-16-le")).decode()
    system = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0"
    env = dict(os.environ, PSModulePath=str(system / "Modules"))
    result = command(str(system / "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive",
                     "-EncodedCommand", encoded, env=env, check=False, timeout=timeout)
    if result.returncode:
        detail = " ".join(result.stderr.decode(errors="replace").split())[:400]
        raise DiagnosticError("Windows account or Task Scheduler operation failed"
                              + f" (status {result.returncode})" + (f" {detail}" if detail else ""))
    return result.stdout.strip()


def ps_literal(value):
    return "'" + str(value).replace("'", "''") + "'"


class Supervisor:
    def __init__(self, root, account, login):
        self.root = root
        self.login = login
        if WINDOWS:
            self.sid = windows_sid()
            self.name = LABEL + "." + self.sid
            # Query this task only. Enumerating every task with ErrorAction Stop
            # aborts when another account's task is unreadable.
            self.query = ("$task = $null; try { $task = Get-ScheduledTask -TaskName " + ps_literal(self.name)
                          + " -TaskPath '\\' } catch { $missing = $_.CategoryInfo.Category -eq 'ObjectNotFound' "
                          "-or $_.FullyQualifiedErrorId -like 'CmdletizationQuery_NotFound*' "
                          "-or $_.Exception.Message -like 'No MSFT_ScheduledTask objects found*' "
                          "-or $_.Exception.Message -like '*cannot find the file specified*'; "
                          "if (-not $missing) { throw } }; ")
        else:
            self.domain = f"gui/{os.getuid()}"
            self.name = f"{self.domain}/{LABEL}"
            self.plist = (account / "Library/LaunchAgents" if login else root) / (LABEL + ".plist")

    def registered(self):
        if WINDOWS:
            xml = powershell(self.query + "if ($task) { Export-ScheduledTask -InputObject $task }")
            return hashlib.sha256(xml).hexdigest() if xml else None
        if not os.path.lexists(self.plist):
            return None
        if redirected(self.plist) or self.plist.resolve() != self.plist or not self.plist.is_file():
            raise DiagnosticError("Unsafe LaunchAgent path")
        return digest(self.plist)

    def running(self, pid=None):
        if WINDOWS:
            if pid is not None and read(self.root / "server-instance.json")["pid"] != pid:
                return False
            status = powershell(self.query + "if ($task) { $task.State.ToString() }")
            return status == b"Running" or (pid is None and status == b"Queued")
        result = command("/bin/launchctl", "print", self.name, check=False)
        if result.returncode:
            return False
        self.check_loaded(result.stdout)
        owner = re.search(rb"(?m)^\s*pid = ([1-9][0-9]*)\s*$", result.stdout)
        return owner is not None and (pid is None or int(owner[1]) == pid)

    def check_loaded(self, output):
        matches = re.findall(rb"(?m)^\s*path = (.*)$", output)
        if not matches or os.fsdecode(matches[0].strip()) != str(self.plist):
            raise DiagnosticError("A different LaunchAgent is loaded under the Positronic label")

    def register(self, settings):
        if self.registered() or self.running():
            raise DiagnosticError("A supervisor entry already exists under the Positronic name")
        entry = Path(settings["release"]) / Path(__file__).name
        args = [str(Path(sys.executable).resolve()), str(entry), "serve"]
        if WINDOWS:
            exe, arguments = ps_literal(args[0]), ps_literal(subprocess.list2cmdline(args[1:]))
            trigger = (" -Trigger (New-ScheduledTaskTrigger -AtLogOn -User " + ps_literal(self.sid) + ")"
                       if self.login else "")
            powershell(
                f"$action = New-ScheduledTaskAction -Execute {exe} -Argument {arguments}; "
                f"$principal = New-ScheduledTaskPrincipal -UserId {ps_literal(self.sid)} "
                "-LogonType Interactive -RunLevel Limited; "
                "$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([timespan]::Zero) "
                "-MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries; "
                f"Register-ScheduledTask -TaskName {ps_literal(self.name)} -Action $action "
                f"-Principal $principal -Settings $settings{trigger} | Out-Null"
            )
        else:
            self.plist.parent.mkdir(exist_ok=True)
            identity(self.plist.parent)
            atomic(self.plist, plistlib.dumps(dict(
                Label=LABEL, ProgramArguments=args, RunAtLoad=self.login,
                WorkingDirectory=settings["account"], StandardOutPath=str(self.root / "server.log"),
                StandardErrorPath=str(self.root / "server.log"),
            )))
        return self.registered()

    def start(self):
        if WINDOWS:
            powershell(self.query + "if (!$task) { throw 'Missing Positronic task' }; Start-ScheduledTask -InputObject $task")
        else:
            loaded = command("/bin/launchctl", "print", self.name, check=False)
            if loaded.returncode:
                command("/bin/launchctl", "bootstrap", self.domain, self.plist)
                if self.login:  # RunAtLoad starts it during bootstrap.
                    return
            else:
                self.check_loaded(loaded.stdout)
            command("/bin/launchctl", "kickstart", self.name)

    def stop(self, home=None):
        if WINDOWS:
            self._stop_windows(home)
            return
        loaded = command("/bin/launchctl", "print", self.name, check=False)
        if not loaded.returncode:
            self.check_loaded(loaded.stdout)
            command("/bin/launchctl", "bootout", self.name)

    def _stop_windows(self, home):
        """Stop the logon task. With ``home``, also wait until its lock is free.

        Task Scheduler reports Ready as soon as the task action exits. Another
        process can rewrite ``serve.lock`` after that, while ``unregister``
        still sees a task that is not Running and would return without waiting.
        """
        deadline = time.monotonic() + 30
        request = self.root / "stop-request.json"
        requested = False
        while True:
            running = self.running()
            released = home is None or authority_released(home)
            if running:
                instance = self.root / "server-instance.json"
                if not record_present(instance):
                    if time.monotonic() >= deadline:
                        raise DiagnosticError("The task has no registered server instance")
                else:
                    receipt = read(instance)
                    if not record_present(request) or read(request) != receipt:
                        record(request, receipt)
                    requested = True
            elif released:
                if requested:
                    request.unlink(missing_ok=True)
                    if self.running() or (home is not None and not authority_released(home)):
                        requested = False
                        time.sleep(0.2)
                        continue
                return
            if time.monotonic() >= deadline:
                if running or home is None:
                    raise DiagnosticError("The task did not finish stopping its server")
                raise DiagnosticError("The identified service did not release the state directory.")
            time.sleep(0.2)

    def unregister(self, expected, missing_ok=False, home=None):
        actual = self.registered()
        if actual is None and missing_ok:
            if self.running():
                raise DiagnosticError("Supervisor is still running without its registered entry")
            if home is not None:
                wait_for(lambda: authority_released(home),
                         "The identified service did not release the state directory.")
            return
        if not expected or actual != expected:
            raise DiagnosticError("Supervisor entry changed. Reconcile it before continuing.")
        if WINDOWS:
            # Disable before the quiet window. A logon task can leave Running,
            # start again, and rewrite the state lock before it is removed.
            # The digest was already compared; the disabled XML is not rechecked.
            powershell(self.query + "if ($task) { Disable-ScheduledTask -InputObject $task | Out-Null }")
            self._stop_windows(home)
            if home is not None and (self.running() or not authority_released(home)):
                self._stop_windows(home)
            powershell(self.query + "if ($task) { Unregister-ScheduledTask -InputObject $task -Confirm:$false }")
        else:
            self.stop()
            # bootout returns before the process closes the state directory.
            # Keep the plist until that wait succeeds so a retry can still see it.
            if home is not None:
                wait_for(lambda: not self.running() and authority_released(home),
                         "The identified service did not release the state directory.")
            self.plist.unlink()
        if self.registered() or self.running():
            raise DiagnosticError("Supervisor entry is still present after removal")
        if home is not None and not authority_released(home):
            raise DiagnosticError("State directory is still in use")


def port_available(port):
    """Return whether this account's server can bind the loopback port.

    Node sets SO_REUSEADDR on Linux and macOS, so TIME_WAIT does not block the
    next server. That option still fails while another socket is listening.
    On Windows it can take a live listener, so the probe stays strict.
    """
    try:
        with socket.socket() as probe:
            if not WINDOWS:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("127.0.0.1", int(port)))
        return True
    except OSError:
        return False


def authority_released(home):
    lock = home / "runtime/serve.lock"
    if not os.path.lexists(lock):
        return True
    try:
        if redirected(lock):
            return False
        info = read(lock / "owner.json")
        pid = info["pid"]
        host = info["host"]
        if (not isinstance(host, str) or host.casefold() != socket.gethostname().casefold() or
                type(pid) is not int or not 0 < pid < 2**32):
            return False
        if WINDOWS:
            # A pid at or above 2**31 overflows the default c_int conversion.
            # Inconclusive and failed probes stay held so removal does not continue.
            alive = _windows_process_alive(pid)
            if alive is None:
                return False
            return not alive
        os.kill(pid, 0)
        return False
    except ProcessLookupError:
        return True
    except (OSError, KeyError, ValueError, OverflowError, ctypes.ArgumentError):
        return False


def _windows_process_alive(pid):
    """Return whether a Windows pid is running. None means the probe failed."""
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = [ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32]
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    kernel.WaitForSingleObject.restype = ctypes.c_uint32
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel.CloseHandle.restype = ctypes.c_int
    handle = kernel.OpenProcess(0x100000, False, pid)  # SYNCHRONIZE
    if not handle:
        error = ctypes.get_last_error()
        if error == 87:  # ERROR_INVALID_PARAMETER: the pid is not running.
            return False
        if error == 5:  # ERROR_ACCESS_DENIED: the process exists.
            return True
        return None
    try:
        state = kernel.WaitForSingleObject(ctypes.c_void_p(handle), 0)
    finally:
        kernel.CloseHandle(ctypes.c_void_p(handle))
    if state == 0:  # WAIT_OBJECT_0: the process handle is signaled.
        return False
    if state == 258:  # WAIT_TIMEOUT: the process is still running.
        return True
    return None


def server_password(settings):
    if "passwordFile" not in settings:
        # Legacy deployment records and the isolated version probe.
        return settings["password"]
    path = Path(settings["passwordFile"])
    info = path.lstat()
    if (path != Path(settings["home"]) / "server-password" or path.resolve() != path or
            redirected(path) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or
            (not WINDOWS and (info.st_uid != os.getuid() or info.st_mode & 0o077)) or info.st_size > 16384):
        raise DiagnosticError("Unsafe native server credential reference")
    value = path.read_text().removesuffix("\n")
    if not value or any(character in value for character in "\r\n\0"):
        raise DiagnosticError("Invalid native server credential")
    return value


def environment(settings):
    path = Path(settings["home"])
    release = Path(settings["release"])
    env = {key: value for key, value in os.environ.items()
           if not key.upper().startswith(("XDG_", "OPENCODE_", "POSITRONIC_"))}
    env.update(HOME=settings["account"], POSITRONIC_HOME=str(path), POSITRONIC_PROJECTS=settings["projects"],
               EXPERIMENTAL_POSITRONIC="true", OPENCODE_CONFIG=str(path / "opencode.jsonc"),
               OPENCODE_SERVER_USERNAME="opencode", OPENCODE_SERVER_PASSWORD=server_password(settings),
               OPENCODE_DB=str(path / "opencode.db"), OPENCODE_DISABLE_AUTOUPDATE="true",
               POSITRONIC_IMMUTABLE_RUNTIME="true",
               POSITRONIC_PROJECT_TEMPLATES_DIR=str(release / "share/templates/project"),
               POSITRONIC_SKILL_ASSETS_DIR=str(release / "share/templates/global-skills"))
    env.update({f"XDG_{kind.upper()}_HOME": str(path / "runtime" / kind)
                for kind in ("data", "config", "state", "cache")})
    return env


def health(settings, supervisor, expected_pid=None):
    home = Path(settings["home"])
    if authority_released(home):
        return False
    port = settings.get("port")
    if type(port) is not int:
        return False
    try:
        authorization = "Basic " + base64.b64encode(
            f"opencode:{server_password(settings)}".encode()).decode()
        # One request to loopback. urllib follows redirects and would repeat
        # this header, including the password, at Location.
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        try:
            connection.connect()
            peer = connection.sock.getpeername()
            if not peer or peer[0] != "127.0.0.1":
                return False
            connection.request("GET", "/global/health", headers={"Authorization": authorization})
            response = connection.getresponse()
            body = response.read(1_000_001)
        finally:
            connection.close()
        if response.status != 200 or len(body) > 1_000_000:
            return False
        result = json.loads(body)
        owner = read(home / "runtime/serve.lock/owner.json")["pid"]
        return (isinstance(result, dict) and result.get("healthy") is True and
                result.get("version") == settings["version"] and
                (expected_pid is None or owner == expected_pid) and supervisor.running(owner))
    except (OSError, KeyError, ValueError, http.client.HTTPException, TypeError, AttributeError):
        return False


def wait_for(predicate, diagnostic, seconds=30):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.2)
    raise DiagnosticError(diagnostic)


def observe_login_start(root, settings, pid, **output):
    if not settings["login"]:
        return
    receipt = root / "deployment.lock"
    expected = activation(settings)
    # A missing archive hash must not match a JSON null lock or publish one.
    if expected is None or (os.path.lexists(receipt) and read(receipt) == expected):
        return
    invocation = [sys.executable, Path(__file__).resolve(), "record-login-start", str(pid)]
    if WINDOWS:
        subprocess.Popen(invocation, stdin=subprocess.DEVNULL, **output)
        return
    # The LaunchAgent execs the authority in place. Reap the intermediary so
    # the authority does not inherit a finished Python child at every login.
    intermediary = os.fork()
    if intermediary:
        os.waitpid(intermediary, 0)
        return
    try:
        subprocess.Popen(invocation, stdin=subprocess.DEVNULL)
    finally:
        os._exit(0)


def record_login_start(root, account, active, pid):
    settings = read(active)
    if not settings["login"] or Path(__file__).resolve().parent != installed_release(root, settings):
        return
    supervisor = Supervisor(root, account, True)
    # Wait outside the account lock: a foreground start may be waiting for the same process.
    wait_for(lambda: health(settings, supervisor, pid), "Login start did not reach readiness")
    with lifecycle_lock(root / "installation.lock"):
        if (os.path.lexists(root / "install-pending.json") or os.path.lexists(root / "uninstall-pending.json") or
                not record_present(active) or read(active) != settings or supervisor.registered() != settings["supervisor"] or
                not health(settings, supervisor, pid)):
            return
        publish_activation(root, settings)


def run_windows_server(root, invocation, settings, account, env, delegated):
    instance = root / "server-instance.json"
    request = root / "stop-request.json"
    with (root / "server.log").open("ab") as log:
        process = subprocess.Popen(invocation, env=env, cwd=account, stdout=log, stderr=log)
        try:
            receipt = {"pid": process.pid, "token": secrets.token_hex(24)}
            record(instance, receipt)
            if not delegated:
                observe_login_start(root, settings, process.pid, stdout=log, stderr=log)
            while process.poll() is None:
                if record_present(request) and read(request) == receipt:
                    process.terminate()
                    process.wait(timeout=15)
                    return 0
                time.sleep(0.2)
            return process.returncode
        finally:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=15)
            instance.unlink(missing_ok=True)


def start(root, supervisor, settings, log=None):
    if log:
        log.begin("Service", "Starting the registered service.")
    if supervisor.registered() != settings["supervisor"]:
        raise DiagnosticError("Supervisor entry differs from the installed record")
    if not health(settings, supervisor):
        with activation_permit(root / "installation.lock"):
            if not authority_released(Path(settings["home"])) and not supervisor.running():
                raise DiagnosticError("A different or unverifiable process owns the state directory")
            if not supervisor.running():
                supervisor.start()
            if log:
                log.done("The supervisor accepted the start.")
                log.begin("Readiness", "Waiting up to 30s for the registered service and expected version.",
                          compact_message=text("Checking whether Positronic is ready.",
                                              "Verificando se o Positronic está pronto."))
            wait_for(lambda: health(settings, supervisor), "The registered supervisor did not own a ready server")
    if log:
        log.done("Service is ready.")


def installed_release(root, settings):
    key = settings["package"]
    if not re.fullmatch(r"[a-f0-9]{64}", key) or Path(settings["release"]) != root / "releases" / key:
        raise DiagnosticError("Invalid installed release location")
    return Path(settings["release"])


def launcher(root):
    return root / ("positronic.cmd" if WINDOWS else "positronic")


def launcher_bytes(settings):
    script = str(Path(settings["release"]) / Path(__file__).name)
    python = str(Path(sys.executable).resolve())
    if WINDOWS:
        if any(c in python + script for c in "%!\r\n"):
            raise DiagnosticError("Unsupported character in the Windows launcher path")
        return f'@echo off\r\n"{python}" "{script}" launch %*\r\n'.encode()
    return ("#!/bin/sh\nexec " + shlex.join([python, script, "launch"]) + ' "$@"\n').encode()


def check_launcher(root, settings, missing_ok=False):
    path = launcher(root)
    if not os.path.lexists(path) and missing_ok:
        return
    if not path.is_file() or redirected(path) or digest(path) != settings["launcher"]:
        raise DiagnosticError("Installed launcher differs from the recorded component")


def backup_database(home, root, expected):
    source = home / "opencode.db"
    if not os.path.lexists(source):
        return expected, None
    if redirected(source) or not source.is_file():
        raise DiagnosticError("Unsafe installed database")
    backup = root / "backups"
    if expected:
        if identity(backup) != expected:
            raise DiagnosticError("Managed backup directory was replaced")
    else:
        backup.mkdir()
    identified = identity(backup)
    target = backup / (secrets.token_hex(12) + ".sqlite")
    original = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
    try:
        connection = sqlite3.connect(target)
        try:
            original.backup(connection)
            connection.execute("PRAGMA journal_mode=DELETE")
            if connection.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                raise DiagnosticError("SQLite backup integrity check failed")
        finally:
            connection.close()
    finally:
        original.close()
    return identified, target


def _regular_database_file(path):
    info = path.lstat()
    if (redirected(path) or not stat.S_ISREG(info.st_mode) or
            (not WINDOWS and (info.st_nlink != 1 or info.st_uid != os.getuid()))):
        raise DiagnosticError(f"Cannot restore a database over an unsafe path: {path}")


def _copy_regular_database(source, destination):
    """Copy one regular file without following a link swapped onto the source."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0)
    descriptor = os.open(source, flags)
    try:
        opened = os.fstat(descriptor)
        current = source.lstat()
        if (redirected(source) or not stat.S_ISREG(opened.st_mode) or
                (opened.st_dev, opened.st_ino) != (current.st_dev, current.st_ino) or
                (not WINDOWS and opened.st_nlink != 1)):
            raise DiagnosticError(f"Cannot restore a database from an unsafe path: {source}")
        with os.fdopen(descriptor, "rb") as incoming:
            descriptor = None
            with destination.open("xb") as outgoing:
                shutil.copyfileobj(incoming, outgoing)
                outgoing.flush()
                os.fsync(outgoing.fileno())
    finally:
        if descriptor is not None:
            os.close(descriptor)
    destination.chmod(0o600)


def restore_database(home, backup):
    """Replace or remove the database without discarding its WAL first.

    The previous database and its sidecars are moved aside. They are deleted
    only after the restored file is in place. A failure before that publication
    puts those files back.
    """
    database = home / "opencode.db"
    sidecars = [Path(str(database) + suffix) for suffix in ("-wal", "-shm", "-journal")]
    for path in (database, *sidecars):
        if os.path.lexists(path):
            _regular_database_file(path)
    source = Path(backup) if backup is not None else None
    if source is not None:
        _regular_database_file(source)
    staged = None
    aside = []
    published = False
    try:
        if source is not None:
            staged = database.with_name(".restore-" + secrets.token_hex(8) + ".sqlite")
            _copy_regular_database(source, staged)
        for path in (database, *sidecars):
            if not os.path.lexists(path):
                continue
            held = path.with_name(".aside-" + secrets.token_hex(8) + "-" + path.name)
            file_operation(path.replace, held)
            aside.append((path, held))
        if staged is not None:
            file_operation(staged.replace, database)
            staged = None
            published = True
        for _path, held in aside:
            file_operation(held.unlink)
    except (OSError, DiagnosticError):
        # Once the new database is in place, an old sidecar must not return
        # beside it. SQLite would replay that WAL onto the restored file.
        if not published:
            restored = True
            for path, held in reversed(aside):
                if os.path.lexists(held) and not os.path.lexists(path):
                    try:
                        file_operation(held.replace, path)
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
    finally:
        if staged is not None:
            staged.unlink(missing_ok=True)


def verify_source(args):
    source = args.release.absolute()
    identity(source)
    build, package = verify(source, architecture=TARGET)
    if (not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", args.version) or
            not re.fullmatch(r"[a-f0-9]{40}", args.commit) or
            (build["version"], build["commit"], package) != (args.version, args.commit, args.inventory_sha256)):
        raise DiagnosticError("Expected version, commit or inventory differs from the payload")
    for tool in ("git", "rg"):
        if not shutil.which(tool):
            raise DiagnosticError(f"Missing host tool: {tool}")
    if not 1024 <= args.port <= 65535 or not re.fullmatch(r"[a-f0-9]{64}", args.archive_sha256):
        raise DiagnosticError("Use an unprivileged port and the verified archive SHA-256")
    return source, build, package


def assert_private_windows_dacl(directory):
    sid = windows_sid()
    powershell(
        f"$acl = Get-Acl -LiteralPath {ps_literal(directory)}; "
        f"$allowed = @({ps_literal(sid)}, 'S-1-5-18'); "
        "if (!$acl.AreAccessRulesProtected) { throw 'The Positronic directory ACL inherits permissions' }; "
        "$rules = @($acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])); "
        "$allow = @($rules | Where-Object { $_.AccessControlType -eq 'Allow' }); "
        "if ($allow.Count -lt 1) { throw 'The Positronic directory ACL has no access entry' }; "
        "$unexpected = @($allow | Where-Object { $_.IdentityReference.Value -notin $allowed }); "
        "if ($unexpected.Count -gt 0) { throw 'The Positronic directory ACL grants access to another identity' }"
    )


def restrict_directory(directory):
    if WINDOWS:
        restrict_windows_directory(directory)
        assert_private_windows_dacl(directory)


def stage_release(releases, source, package, version):
    destination = releases / package
    with tempfile.TemporaryDirectory(dir=releases) as temporary:
        staged = Path(temporary) / "release"
        payload = destination
        if not destination.exists():
            shutil.copytree(source, staged, symlinks=True)
            payload = staged
        if verify(payload, architecture=TARGET)[1] != package:
            raise DiagnosticError("Staged release inventory differs")
        validation = Path(temporary) / "validation"
        validation.mkdir()
        probe = dict(account=str(validation), home=str(validation), projects=str(validation),
                     release=str(payload), password=secrets.token_urlsafe(24))
        result = command(payload / BINARIES[TARGET], "--version", cwd=validation, env=environment(probe))
        if result.stdout.decode().strip() != version:
            raise DiagnosticError("Executable version differs from the verified inventory")
        if payload == staged:
            file_operation(staged.rename, destination)
    return destination


def expected_service(supervisor, supervisor_hash):
    service = {"kind": "scheduled-task" if WINDOWS else "launchd", "id": supervisor.name, "owner": account_owner()}
    if supervisor_hash is not None:
        service["sha256"] = supervisor_hash
    return service


def data_entries(inventory):
    observed = {"state": {}, "backup": {}}
    for path, entry in inventory["data"].items():
        if entry["role"] not in observed or "identity" not in entry:
            return None
        observed[entry["role"]][path] = entry["identity"]
    return observed


def expected_data(settings, root):
    if "homeIdentity" not in settings or not isinstance(settings.get("home"), str):
        return None
    state = {str(Path(settings["home"])): settings["homeIdentity"]}
    backups = {}
    if settings.get("backupIdentity"):
        backups[str(root / "backups")] = settings["backupIdentity"]
    return {"state": state, "backup": backups}


def inventory_matches(previous, supervisor, root):
    recorded = previous.get("installationInventory")
    if "homeIdentity" not in previous or not isinstance(recorded, dict):
        return False
    try:
        inventory = require_inventory(recorded, expected_service(supervisor, previous.get("supervisor")))
        release = Path(previous["release"])
        components = inventory["components"]
        expected = {str(launcher(root)): previous.get("launcher")}
        if not WINDOWS:
            expected[str(supervisor.plist)] = previous.get("supervisor")
        hashed = {path: entry["sha256"] for path, entry in components.items() if "sha256" in entry}
        releases = [(path, entry) for path, entry in components.items() if entry["role"] == "release"]
        if (inventory["version"] != previous.get("version") or hashed != expected or len(releases) != 1 or
                Path(releases[0][0]) != release or releases[0][1]["identity"] != identity(release)):
            return False
        return data_entries(inventory) == expected_data(previous, root)
    except (DiagnosticError, KeyError, OSError, TypeError):
        return False


def record_portable_inventory(settings, supervisor, root, destination):
    if Path(settings["release"]) != Path(destination):
        raise DiagnosticError("Installation inventory is inconsistent.")
    owner = account_owner()
    components = {str(launcher(root)): file_entry("launcher", owner, settings["launcher"])}
    components[str(destination)] = directory_entry("release", owner, identity(destination))
    if not WINDOWS:
        components[str(supervisor.plist)] = file_entry("launch-agent", owner, settings["supervisor"])
    data = {settings["home"]: directory_entry("state", owner, settings["homeIdentity"])}
    if settings.get("backupIdentity"):
        data[str(root / "backups")] = directory_entry("backup", owner, settings["backupIdentity"])
    settings["installationInventory"] = make_inventory(
        settings["version"], expected_service(supervisor, settings["supervisor"]), components, data)


def load_portable_inventory(settings, supervisor, root, resuming, log):
    if not resuming:
        log.state = "No files were removed."
    log.next_action = PRESERVE
    removed = bool(settings.get("removed"))
    recorded = settings.get("installationInventory")
    supervisor_hash = None if removed else settings.get("supervisor")
    if removed and isinstance(recorded, dict) and isinstance(recorded.get("service"), dict):
        # The task or plist is already gone, so keep its recorded content hash
        # only to identify this account's service. Data identity is checked separately.
        supervisor_hash = recorded["service"].get("sha256")
    service = expected_service(supervisor, supervisor_hash)
    try:
        inventory = require_inventory(recorded, service)
    except DiagnosticError as error:
        reason = "No installation inventory." if str(error) == "No installation inventory." else "Installation inventory is inconsistent."
        raise DiagnosticError(reason) from None
    if inventory["version"] != settings.get("version") or data_entries(inventory) != expected_data(settings, root):
        raise DiagnosticError("Installation inventory is inconsistent.")
    if removed:
        return inventory
    components = inventory["components"]
    expected = {str(launcher(root)): settings.get("launcher")}
    if not WINDOWS:
        expected[str(supervisor.plist)] = settings.get("supervisor")
    hashed = {path: entry["sha256"] for path, entry in components.items() if entry["role"] != "release"}
    releases = [(path, entry) for path, entry in components.items() if entry["role"] == "release"]
    package = settings.get("package")
    release_value = settings.get("release")
    if (not isinstance(package, str) or re.fullmatch(r"[a-f0-9]{64}", package) is None or
            not isinstance(release_value, str) or hashed != expected or len(releases) != 1 or
            Path(releases[0][0]) != Path(release_value) or Path(release_value) != root / "releases" / package):
        raise DiagnosticError("Installation inventory is inconsistent.")
    return inventory


def activation_reconcilable(root, account, active, journal):
    """Return whether the candidate is healthy and can still record its activation."""
    candidate = journal.get("candidate") if isinstance(journal, dict) else None
    if not isinstance(journal, dict) or not journal.get("activationPending") or not isinstance(candidate, dict):
        return False
    try:
        if not record_present(active) or read(active) != candidate:
            return False
        supervisor = Supervisor(root, account, bool(candidate.get("login")))
        return health(candidate, supervisor) is True
    except (DiagnosticError, OSError, sqlite3.Error, KeyError, TypeError, ValueError):
        return False


def rollback_install(root, account, active, removed, journal):
    """Reverse a published candidate and remove the install journal.

    activationPending stays in the journal until this completes. A failure leaves
    the marker so a healthy candidate can still be reconciled. A later install
    retries this rollback when the candidate is not healthy.
    """
    if not isinstance(journal, dict) or not isinstance(journal.get("candidate"), dict):
        raise DiagnosticError("The installation journal is inconsistent.")
    candidate = journal["candidate"]
    previous = journal.get("previous")
    if (previous is not None and not isinstance(previous, dict)) or "home" not in candidate:
        raise DiagnosticError("The installation journal is inconsistent.")
    home = Path(candidate["home"])
    backup = Path(journal["databaseBackup"]) if journal.get("databaseBackup") else None
    supervisor = Supervisor(root, account, bool(candidate.get("login")))
    actual = supervisor.registered()
    candidate_supervisor = candidate.get("supervisor")
    if candidate_supervisor and actual == candidate_supervisor:
        supervisor.unregister(candidate_supervisor, home=home)
        wait_for(lambda: authority_released(home), "Candidate server is still using the HOME")
        actual = None
    if candidate_supervisor and actual is None and os.path.lexists(home):
        restore_database(home, backup)
    previous_supervisor = previous.get("supervisor") if previous else None
    if journal.get("previousActive"):
        if actual not in (None, previous_supervisor):
            raise DiagnosticError("Supervisor entry changed. Reconcile it before continuing.")
        if actual is None:
            if previous is None:
                raise DiagnosticError("The installation journal is inconsistent.")
            previous["supervisor"] = supervisor.register(previous)
            previous["backupIdentity"] = candidate.get("backupIdentity")
            record(active, previous)
            atomic(launcher(root), launcher_bytes(previous), 0o700)
    elif actual is not None:
        raise DiagnosticError("Supervisor entry changed. Reconcile it before continuing.")
    else:
        active.unlink(missing_ok=True)
        launcher(root).unlink(missing_ok=True)
        if previous:
            previous["backupIdentity"] = candidate.get("backupIdentity")
            record(removed, previous)
        elif os.path.lexists(home) and not os.path.lexists(home / "opencode.db"):
            check_tree(home, candidate["homeIdentity"])
            delete_managed_tree(home, candidate["homeIdentity"], allow_shared_write=True)
    (root / "install-pending.json").unlink()
    sync_directory(root)


def install(root, account, active, removed, args, verified, log):
    source, build, package = verified
    previous = read(active) if record_present(active) else read(removed) if record_present(removed) else None
    if previous and "homeIdentity" not in previous:
        raise DiagnosticError(f"No installation inventory. {PRESERVE}")
    home = state_path(account, previous["home"] if previous else args.home or root / "state", root)
    projects = (Path(previous["projects"]) if previous else projects_path(args.projects or account, home, root))
    if previous and ((args.home and args.home != home) or (args.projects and args.projects != projects)):
        raise DiagnosticError("Reuse the registered state and projects paths")
    login = previous["login"] if previous else args.login
    supervisor = Supervisor(root, account, login)
    was_active = record_present(active)
    if previous and previous["version"] != args.version:
        log.operation = "Upgrade"
    log.identify(args.version)
    if previous:
        log.compare_versions(previous["version"], args.version)
    log.account_effect(
        home, projects, PRESERVED_INSTALL, REMOVED_INSTALL,
        install_service(starts=not args.defer_start, login=bool(login)), visible=args.bootstrap_mode is None)
    log.next_action = f"Reconcile sessions and jobs and run the installed launcher with stop ({launcher(root)}), then retry."
    if previous:
        if Path(previous["home"]) != home or identity(home) != previous["homeIdentity"]:
            raise DiagnosticError("The registered state directory was replaced")
        if not re.fullmatch(r"[0-9]+(?:\.[0-9]+)*", previous["version"]):
            raise DiagnosticError("The registered version is invalid")
        version = lambda value: tuple(map(int, value.split(".")))
        if version(args.version) < version(previous["version"]):
            raise DiagnosticError("Select the installed or a higher release version")
    if was_active:
        check_launcher(root, previous)
        if supervisor.registered() != previous["supervisor"]:
            raise DiagnosticError("Installed supervisor differs from its record")
        if supervisor.running() or not authority_released(home):
            raise DiagnosticError("Reconcile sessions and jobs, then run the installed launcher with stop")
    elif os.path.lexists(launcher(root)) or supervisor.registered() or supervisor.running():
        if os.path.lexists(launcher(root)) and (redirected(launcher(root)) or not launcher(root).is_file()):
            raise DiagnosticError(f"Expected a regular file: {launcher(root)}")
        raise DiagnosticError("Unregistered launcher or supervisor entry already exists")
    if not previous:
        if not port_available(args.port):
            raise DiagnosticError(
                f"Loopback port {args.port} is unavailable. Free it or choose another port and rerun the installer.")
        empty_state(home)
        if WINDOWS and os.path.lexists(home):
            raise DiagnosticError("Choose a new state path so the installer can apply a private Windows ACL")
    log.done("Installation record, paths and supervisor checked.")
    log.begin("Staging", "Validating and staging the release.")
    log.state = "A staged release or setup directory may remain. The active deployment has not been switched."
    log.next_action = "Correct the validation error and rerun the verified installer."
    releases = root / "releases"
    releases.mkdir(exist_ok=True)
    identity(releases)
    destination = stage_release(releases, source, package, args.version)
    log.done("Staged release verified.")
    if was_active and previous["package"] == package:
        if previous["archiveSha256"] != args.archive_sha256:
            raise DiagnosticError("Archive SHA-256 differs from the recorded release")
        # The same package stays in place only when its inventory already agrees.
        # Otherwise this rerun publishes the record a legacy installation lacks.
        if inventory_matches(previous, supervisor, root):
            if not args.defer_start:
                log.state = "The existing deployment was retained. The service may have started."
                log.next_action = f"Check the registered supervisor and use the launcher to stop or start it ({launcher(root)})."
                start(root, supervisor, previous, log)
                publish_activation(root, previous)
            removed.unlink(missing_ok=True)
            sync_directory(root)
            install_summary(root, previous, args.defer_start, False, log)
            return

    backup_identity = None
    backup = None
    if previous:
        log.begin("Backup", "Backing up the existing database.")
        backup_identity, backup = backup_database(home, root, previous.get("backupIdentity"))
        log.done(f"Database backup saved at {backup}." if backup else "No existing database to back up.")
    else:
        home.mkdir(mode=0o700, exist_ok=not WINDOWS)
        restrict_directory(home)
    password_file = home / "server-password"
    password = server_password(previous) if previous else secrets.token_urlsafe(36)
    log.begin("Deployment", "Publishing the registered supervisor and launcher.")
    settings = dict(account=str(account), home=str(home), homeIdentity=identity(home),
                    projects=str(projects), login=login,
                    port=previous["port"] if previous else args.port,
                    passwordFile=str(password_file),
                    release=str(destination), package=package, version=args.version, commit=args.commit,
                    backupIdentity=backup_identity,
                    target=TARGET, archiveSha256=args.archive_sha256, binarySha256=build["sha256"])
    content = launcher_bytes(settings)
    settings["launcher"] = hashlib.sha256(content).hexdigest()
    pending = root / "install-pending.json"
    journal = dict(previous=previous, candidate=settings, previousActive=was_active,
                   databaseBackup=str(backup) if backup else None)
    record(pending, journal)
    log.state = "The supervisor, launcher or database may require reconciliation."
    log.emit("INFO", f"Installation journal: {pending}. Database backup: {backup}.", visible=False)
    log.next_action = ("Continue the installation already started. Read the private diagnostic log and reconcile the "
                       "supervisor before running the installer again.")
    try:
        if not previous:
            atomic(home / "opencode.jsonc", (destination / "opencode.jsonc").read_bytes())
        if not os.path.lexists(password_file):
            atomic(password_file, (password + "\n").encode())
        elif server_password(settings) != password:
            raise DiagnosticError("An unrelated server credential exists in the registered state directory")
        if was_active:
            supervisor.unregister(previous["supervisor"], home=home)
        settings["supervisor"] = supervisor.register(settings)
        record_portable_inventory(settings, supervisor, root, destination)
        record(pending, journal)
        record(active, settings)
        atomic(launcher(root), content, 0o700)
        log.done("Supervisor and launcher published.")
        if not args.defer_start:
            journal["activationPending"] = True
            record(pending, journal)
            start(root, supervisor, settings, log)
    except (OSError, ValueError, sqlite3.Error, subprocess.SubprocessError, KeyboardInterrupt):
        failed_stage = log.stage
        log.begin("Recovery", "Removing the candidate supervisor and restoring the previous deployment.")
        log.state = ("Recovery did not finish. The deployment needs reconciliation before another install. "
                     "Supervisor registration, launcher and database require reconciliation.")
        log.next_action = ("Continue the recovery already started. Read the private diagnostic log before "
                           "running the installer again.")
        # Leave activationPending in the journal until rollback finishes. Clearing it
        # first made a failed rollback impossible to reconcile or resume.
        rollback_install(root, account, active, removed, journal)
        log.done("Recovery completed. Previous registration and available database state restored.")
        log.stage = failed_stage
        log.state = ("Recovery completed. The previous deployment was restored and the service is stopped. "
                     "Staged release files may remain.")
        log.next_action = ("Read the private diagnostic log. The service is stopped. "
                           "Run positronic start only after correcting the failure.")
        raise
    if not args.defer_start:
        log.next_action = f"Run {launcher(root)} with reconcile-activation while the verified service is running."
        publish_activation(root, settings)
    finish_install(root, pending, removed)
    install_summary(root, settings, args.defer_start, previous is None, log)


def install_summary(root, settings, deferred, first, log):
    path = launcher(root)
    if WINDOWS:
        log.begin("Launcher", "Checking the positronic command in PowerShell.")
        open_command = windows_launcher_guidance(log, path) or "positronic"
    else:
        open_command = posix_launcher_guidance(log, path) or "positronic"
    log.install_result(settings["version"], settings["home"], settings["projects"],
                       running=not deferred, login=settings["login"])
    tui_commands(log, first=first, open_command=open_command,
                 start=f"{open_command} start" if deferred else None)


def windows_launcher_guidance(log, path):
    # A child can check application resolution in the inherited environment.
    # Aliases and functions defined in the invoking PowerShell stay in that shell.
    try:
        resolved = powershell(
            "$PSModuleAutoLoadingPreference = 'None'; "
            "$app = Get-Command -Name positronic -ErrorAction SilentlyContinue; "
            "if ($app.Path) { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); "
            "[Console]::WriteLine($app.Path) }", timeout=10).decode("utf-8")
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        log.emit("WARNING", text(
            "Could not check command resolution in PowerShell with the current environment.",
            "Não foi possível conferir a resolução do comando no PowerShell com o ambiente atual."))
    else:
        if resolved and os.path.normcase(os.path.realpath(resolved)) == os.path.normcase(os.path.realpath(path)):
            log.emit("INFO", text(
                "Aliases and functions in your PowerShell are not visible to this check. "
                "Confirm with Get-Command positronic -All.",
                "Aliases e funções do seu PowerShell não aparecem nesta verificação. "
                "Confira com Get-Command positronic -All."))
            return
        if resolved:
            log.emit("WARNING", text(
                f"PowerShell finds {resolved} before the installed launcher with the current PATH.",
                f"O PowerShell encontra {resolved} antes do launcher instalado com o PATH atual."))
        else:
            log.emit("WARNING", text(
                "PowerShell cannot find the installed launcher with the current PATH and PATHEXT.",
                "O PowerShell não encontra o launcher instalado com o PATH e o PATHEXT atuais."))
    log.emit("INFO", text(
        "Check with Get-Command positronic -All in your PowerShell session. Remove or rename a "
        "conflicting alias or function, or put the launcher directory before a conflicting executable in Path.",
        "Confira com Get-Command positronic -All na sua sessão do PowerShell. Remova ou renomeie um "
        "alias ou uma função em conflito, ou coloque o diretório do launcher antes de um executável em conflito no Path."))
    if os.pathsep not in str(path.parent):
        directory = ps_literal(path.parent)
        log.emit("INFO", text(
            f"For this PowerShell session, run $env:Path = {directory} + ';' + $env:Path",
            f"Nesta sessão do PowerShell, execute $env:Path = {directory} + ';' + $env:Path"))
        log.emit("INFO", text(
            f"For future sessions, add or reorder {directory} in your user Path in Environment Variables, "
            "then close and reopen your terminal application.",
            f"Nas próximas sessões, acrescente ou reordene {directory} no Path do usuário em Variáveis de Ambiente, "
            "e feche e abra de novo o terminal."))
        log.emit("INFO", text(
            "If the conflict is in the system Path, prepend the launcher directory in your PowerShell profile.",
            "Se o conflito estiver no Path do sistema, coloque o diretório do launcher primeiro no perfil do PowerShell."))
    else:
        log.emit("INFO", text(
            "The launcher directory contains the Path separator. Use its absolute path.",
            "O diretório do launcher contém o separador do Path. Use o caminho absoluto."))
    if ".CMD" not in os.environ.get("PATHEXT", "").upper().split(os.pathsep):
        log.emit("INFO", text(
            "Use a PATHEXT containing .CMD and keep the existing executable extensions.",
            "Use um PATHEXT que contenha .CMD e mantenha as extensões de executável já existentes."))
    fallback = f"& {ps_literal(path)}"
    log.emit("INFO", text(
        f"The summary uses the absolute command {fallback}. "
        "In a new session, put that directory first and keep the rest of Path. "
        "The short command is then positronic.",
        f"O resumo usa o comando absoluto {fallback}. "
        "Numa sessão nova, coloque esse diretório primeiro e mantenha o restante do Path. "
        "O comando curto passa a ser positronic."))
    return fallback


def stop_identified_supervisor(supervisor, settings, home, log, resuming, *, stop=True, pending_written=False):
    """Stop this installation's LaunchAgent or logon task once its work is idle.

    The plist and task definition stay unchanged until the entry is removed, so
    a refusal does not leave a supervisor record that no longer matches the
    inventory. Another agent or task is never addressed. `stop=False` only
    reads the supervisor and the open work, before the pending record exists.
    """
    if not supervisor.running():
        if not authority_released(home):
            raise DiagnosticError("The state directory is still in use. The installation was preserved.")
        try:
            require_quiescent(home, Path(settings["home"]) / "opencode.db", Path(settings["projects"]), http=False)
        except DiagnosticError as error:
            if not resuming and not pending_written:
                log.state = "No files were removed."
            log.next_action = (
                "Finish or cancel sessions, pending inputs and jobs, then rerun the verified uninstaller."
                if str(error) == OUTSTANDING else
                "Inspect the authority and rerun the verified uninstaller after its work is idle.")
            raise
        return
    try:
        password = settings.get("passwordFile")
        if not isinstance(password, str):
            raise DiagnosticError(UNCONFIRMED)
        require_quiescent(home, Path(settings["home"]) / "opencode.db", Path(settings["projects"]),
                          settings.get("port"), Path(password))
    except DiagnosticError as error:
        if not resuming and not pending_written:
            log.state = "No files were removed."
        log.next_action = (
            "Finish or cancel sessions, pending inputs and jobs, then rerun the verified uninstaller."
            if str(error) == OUTSTANDING else
            "Inspect the authority and rerun the verified uninstaller after its work is idle.")
        raise
    if not stop:
        return
    supervisor.stop(home)
    # launchctl bootout returns before the process leaves the state directory.
    # On Windows, stop(home) also waits through a task that leaves Running and
    # is replaced by a process that rewrites the state lock.
    wait_for(lambda: not supervisor.running() and authority_released(home),
             "The identified service did not release the state directory.")


def portable_credentials_remain(inventory):
    for path, entry in inventory["data"].items():
        if entry["role"] != "credential":
            continue
        candidate = Path(path)
        if not candidate.is_absolute() or not os.path.lexists(candidate) or redirected(candidate):
            return False
    return True


def portable_data_preserved(inventory):
    if not portable_credentials_remain(inventory):
        return False
    for path, entry in inventory["data"].items():
        if entry["role"] == "credential":
            continue
        try:
            confirm_entry(path, entry, kind="data")
        except DiagnosticError:
            return False
    return True


def portable_deletions_done(plan):
    if any(os.path.lexists(path) for path in plan.files):
        return False
    return all(not os.path.lexists(path) for path, _identity in plan.directories)


def portable_removal_complete(inventory, purge, plan, removing, root, supervisor, home, release):
    """Return whether this removal has nothing left to apply."""
    active = root / "native.json"
    removed = root / "native-removed.json"
    lock = root / "deployment.lock"
    if removing:
        retired = None if release is None else release.with_name(".retiring-" + release.name)
        watched = [launcher(root), active, lock]
        if release is not None:
            watched.append(release)
            if retired is not None:
                watched.append(retired)
        if not WINDOWS:
            watched.append(supervisor.plist)
        if any(os.path.lexists(path) for path in watched):
            return False
        if supervisor.running() or not authority_released(home):
            return False
    elif os.path.lexists(active) or os.path.lexists(lock):
        return False
    if not portable_credentials_remain(inventory):
        return False
    if not purge:
        return os.path.lexists(removed) and portable_data_preserved(inventory)
    if plan is None or not portable_deletions_done(plan):
        return False
    if plan.cleared():
        return not os.path.lexists(removed)
    return os.path.lexists(removed)


def finish_portable_pending(pending, inventory):
    """Re-read the resume inventory, then clear the marker after that check."""
    body = read(pending)
    if (not isinstance(body, dict) or not isinstance(body.get("settings"), dict) or
            body["settings"].get("installationInventory") != inventory):
        raise DiagnosticError("Installation inventory is inconsistent.")
    pending.unlink()


def portable_summary(purge, plan, removed, home, projects, *, already):
    if purge and plan is not None and plan.cleared():
        return (f"Removed the registered deployment and managed data. Projects remain under {projects}. "
                "Use the verified installer for the selected release to reinstall.")
    if purge:
        return (f"Removed registered components when they were still installed. "
                f"Preserved paths remain, including projects under {projects}. "
                f"Removed installation record: {removed}. "
                "Resolve the preserved paths, then rerun the verified uninstaller with the same purge option.")
    if already:
        return ("The registered deployment is already removed. Its data is preserved. "
                f"Removed installation record: {removed}. "
                "Use the verified installer to reinstall, or download and verify the removed release's "
                "uninstall script and rerun it with the purge option to delete managed data.")
    return (f"Removed the supervisor registration, launcher and active release. Data remains at {home}. "
            f"Removed installation record: {removed}. "
            "History, configuration, backups and projects remain. "
            "To delete managed data later, download and verify the removed release's uninstall script, "
            "then rerun it with the purge option. "
            "Use the verified installer for the selected release to reinstall.")


def launch_mcp(root, home, projects, account, args):
    """Run `positronic mcp server` without putting the server password in the environment."""
    binary = launcher(root)
    if not binary.is_file() or redirected(binary):
        raise DiagnosticError(mcp_message(home / "mcp"))
    env = {"HOME": str(account), "POSITRONIC_HOME": str(home), "POSITRONIC_PROJECTS": str(projects)}
    # The Windows launcher is a .cmd file. CreateProcess does not execute it.
    # This process is already the packaged entry the launcher would start.
    try:
        result = command(sys.executable, str(Path(__file__).resolve()), "launch", *args, check=False, env=env)
    except OSError:
        raise DiagnosticError(mcp_message(home / "mcp")) from None
    if result.returncode:
        raise DiagnosticError(mcp_message(home / "mcp"))
    try:
        return result.stdout.decode()
    except UnicodeError:
        raise DiagnosticError(mcp_message(home / "mcp")) from None


def finish_install(root, pending, removed):
    removed.unlink(missing_ok=True)
    pending.unlink(missing_ok=True)
    sync_directory(root)


def uninstall(root, account, active, removed, purge, log):
    pending = root / "uninstall-pending.json"
    resuming = record_present(pending)
    if resuming:
        log.state = "A previous removal may have applied some changes."
        log.next_action = f"Inspect {pending} and retry with the original purge option."
        log.emit("WARNING", "Resuming a recorded removal.")
        pending_record = read(pending)
        settings = pending_record["settings"]
        if record_present(active) and read(active) != settings:
            raise DiagnosticError("Installed record changed during removal")
        if pending_record["purge"] != purge:
            raise DiagnosticError("Resume with the same purge option")
    elif record_present(active):
        settings = read(active)
    elif record_present(removed) and not purge:
        retained = read(removed)
        if not isinstance(retained, dict):
            raise DiagnosticError("The removed installation record is inconsistent.")
        log.identify(retained.get("version"))
        log.account_effect(
            retained.get("home", "none recorded"), retained.get("projects", "none recorded"),
            PRESERVED_REMOVAL, ALREADY_REMOVED, ALREADY_REMOVED_SERVICE)
        try:
            release_active_activation(root / "deployment.lock", retained.get("activation"))
        except DiagnosticError:
            log.state = "No files were removed."
            log.next_action = ACTIVATION_NEXT
            raise
        log.done("The registered deployment is already removed. Its data is preserved. "
                 f"Removed installation record: {removed}. "
                 "Use the verified installer to reinstall, or download and verify the removed release's "
                 "uninstall script and rerun it with the purge option to delete managed data.")
        return
    elif record_present(removed):
        settings = read(removed)
    else:
        log.identify("none recorded")
        log.done("No active Positronic installation is registered. "
                 "Use the verified installer to reinstall or the verified uninstaller with --purge to delete any registered retained data.")
        return
    home = state_path(account, settings["home"], root)
    projects = Path(settings["projects"])
    if (not projects.is_absolute() or projects.resolve() != projects or
            projects.is_relative_to(home) or home.is_relative_to(projects / "Projects")):
        raise DiagnosticError("Registered project paths overlap managed state or are redirected")
    supervisor = Supervisor(root, account, settings["login"])
    removing_components = not settings.get("removed")
    inventory = load_portable_inventory(settings, supervisor, root, resuming, log)
    for line in scope_lines(inventory, remove_components=removing_components, purge=purge):
        log.emit("INFO", line)
    release = None
    release_identity = None
    if removing_components:
        confirm_entry(launcher(root), inventory["components"][str(launcher(root))], missing_ok=resuming)
        if not WINDOWS:
            confirm_entry(supervisor.plist, inventory["components"][str(supervisor.plist)], missing_ok=resuming)
        release = installed_release(root, settings)
        confirm_entry(release, inventory["components"][str(release)], missing_ok=resuming)
        actual = supervisor.registered()
        if actual is None and not resuming:
            raise DiagnosticError(f"Installed component is missing: {supervisor.name}")
        if actual is not None and actual != settings["supervisor"]:
            raise DiagnosticError(f"Installed component was modified: {supervisor.name}")
        check_launcher(root, settings, missing_ok=resuming)
        retired = release.with_name(".retiring-" + release.name)
        if directory_present(release):
            if directory_present(retired) or verify(release, architecture=TARGET)[1] != settings["package"]:
                raise DiagnosticError("Installed release inventory differs")
            release_identity = identity(release)
            if resuming and release_identity != pending_record["releaseIdentity"]:
                raise DiagnosticError("Installed release directory was replaced")
        elif resuming:
            release_identity = pending_record["releaseIdentity"]
        else:
            raise DiagnosticError("Installed release is missing")
    preserved, removed_text, service = removal_messages(purge)
    log.identify(settings["version"])
    log.account_effect(home, projects, preserved, removed_text, service)
    activation_receipt = None
    if removing_components:
        try:
            if resuming and "activation" in pending_record:
                activation_receipt = observe_activation(
                    root / "deployment.lock", pending_record["activation"], saved_known=True)
            else:
                activation_receipt = observe_activation(root / "deployment.lock")
        except DiagnosticError:
            if not resuming:
                log.state = "No files were removed."
            log.next_action = ACTIVATION_NEXT
            raise
    else:
        try:
            live_activation = read_activation(root / "deployment.lock")
        except DiagnosticError:
            if not resuming:
                log.state = "No files were removed."
            log.next_action = ACTIVATION_NEXT
            raise
        if live_activation is not None:
            if not resuming:
                log.state = "No files were removed."
            log.next_action = "Rerun the verified uninstaller without the purge option so it can record the activation."
            raise DiagnosticError(ACTIVATION_REMAINS)
    plan = None
    if purge:
        plan = plan_purge(settings, inventory, account=account, root=root, layout="portable")
        for line in plan.lines:
            log.emit("INFO", line)
        log.emit("WARNING", IRREVERSIBLE)
        # A fresh purge confirms before any supervisor query or pending record.
        if not resuming and not confirm_purge(log, resuming=False):
            return
    if removing_components:
        stop_identified_supervisor(supervisor, settings, home, log, resuming, stop=False)
    elif supervisor.running() or not authority_released(home):
        raise DiagnosticError("The state directory is still in use. The installation was preserved.")
    else:
        try:
            require_quiescent(home, Path(settings["home"]) / "opencode.db", projects, http=False)
        except DiagnosticError as error:
            if not resuming:
                log.state = "No files were removed."
            log.next_action = (
                "Finish or cancel sessions, pending inputs and jobs, then rerun the verified uninstaller."
                if str(error) == OUTSTANDING else
                "Inspect the authority and rerun the verified uninstaller after its work is idle.")
            raise
    log.done("Supervisor, component inventory and selected data checked.")
    if resuming and portable_removal_complete(
            inventory, purge, plan, removing_components, root, supervisor, home, release):
        finish_portable_pending(pending, inventory)
        log.done(portable_summary(purge, plan, removed, home, projects, already=True))
        return
    # Resuming a purge asks again, after the record, supervisor and paths were checked.
    if resuming and purge and not confirm_purge(log, resuming=True):
        return
    log.begin("Removal", "Removing the supervisor registration, launcher and active release as applicable.")
    if not resuming:
        record(pending, dict(settings=settings, purge=purge, releaseIdentity=release_identity,
                             activation=activation_receipt))
    log.state = "Removal may be partial. Supervisor registration, release files or selected data may still be present."
    log.next_action = f"Inspect {pending} and the supervisor, then retry with the same options."
    if purge:
        try:
            if plan.touches(home / "mcp"):
                reconcile_mcp(home, lambda args: launch_mcp(root, home, projects, account, args))
        except DiagnosticError:
            log.state = "Removal may be partial. MCP activation may have changed."
            log.next_action = (
                "Reconcile MCP servers with positronic mcp server, then rerun the verified uninstaller "
                "with the same purge option.")
            raise
    if not settings.get("removed"):
        try:
            observe_activation(root / "deployment.lock", activation_receipt, saved_known=True)
        except DiagnosticError:
            log.next_action = ACTIVATION_NEXT
            raise
        # A logon or launchd entry can start again while confirmation is open.
        stop_identified_supervisor(supervisor, settings, home, log, resuming, pending_written=True)
        supervisor.unregister(settings["supervisor"], missing_ok=resuming, home=home)
        if not authority_released(home):
            raise DiagnosticError("State directory is still in use")
        launcher(root).unlink(missing_ok=True)
        if directory_present(release):
            check_tree(release, release_identity)
            file_operation(release.rename, retired)
        if directory_present(retired):
            check_tree(retired, release_identity)
            file_operation(remove_tree, retired, seconds=30)
        retained = removed_installation(
            settings, activation_receipt, ("release", "package", "binarySha256", "launcher", "supervisor"))
        if not purge:
            record(removed, retained)
        active.unlink(missing_ok=True)
        if purge:
            (root / "deployment.lock").unlink(missing_ok=True)
        else:
            try:
                release_active_activation(root / "deployment.lock", retained.get("activation"))
            except DiagnosticError:
                log.next_action = ACTIVATION_NEXT
                raise
    if purge:
        log.begin("Data removal", "Deleting the verified managed database, history, configuration, state and backups.")
        apply_purge(plan)
        if plan.cleared():
            removed.unlink(missing_ok=True)
        elif not settings.get("removed"):
            record(removed, retained)
    if not portable_removal_complete(
            inventory, purge, plan, removing_components, root, supervisor, home, release):
        raise DiagnosticError("Removal is incomplete. Rerun the verified uninstaller with the same options.")
    finish_portable_pending(pending, inventory)
    log.begin("Summary", "Removal complete.")
    log.done(portable_summary(purge, plan, removed, home, projects, already=False))


def main(log):
    parser = DiagnosticParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    setup = actions.add_parser("install")
    setup.add_argument("--release", type=Path, required=True)
    setup.add_argument("--version", required=True)
    setup.add_argument("--commit", required=True)
    setup.add_argument("--archive-sha256", required=True)
    setup.add_argument("--inventory-sha256", required=True)
    setup.add_argument("--guided-record", help=argparse.SUPPRESS)
    setup.add_argument("--bootstrap-mode", choices=("guided", "explicit"), help=argparse.SUPPRESS)
    setup.add_argument("--bootstrap-log", type=Path, help=argparse.SUPPRESS)
    setup.add_argument("--home", type=Path)
    setup.add_argument("--projects", type=Path, help="directory containing Projects")
    setup.add_argument("--port", type=int, default=4096)
    setup.add_argument("--login", action="store_true")
    setup.add_argument("--defer-start", action="store_true")
    actions.add_parser("uninstall").add_argument("--purge", action="store_true")
    actions.add_parser("launch")
    actions.add_parser("serve")
    observer = actions.add_parser("record-login-start")
    observer.add_argument("pid", type=int)
    args = (argparse.Namespace(action="launch", arguments=sys.argv[2:])
            if sys.argv[1:2] == ["launch"] else parser.parse_args())
    if args.action == "install":
        log.bootstrap_log = args.bootstrap_log
    if sys.version_info < (3, 11):
        raise DiagnosticError("Python 3.11 or newer is required")
    if not ((WINDOWS and platform.machine().lower() == "amd64") or
            (sys.platform == "darwin" and platform.machine() == "arm64")):
        raise DiagnosticError("Use this installer on macOS Apple Silicon or Windows x64")
    os.umask(0o077)
    account = Path.home().resolve(strict=True)
    if not WINDOWS and os.geteuid() == 0:
        raise DiagnosticError(ROOT_INSTALL if args.action == "install" else "Run with your own account, without sudo")
    root = account / ".positronic-native"
    if args.action == "install":
        log.begin("Integrity", "Checking the requested release and host requirements.",
                  visible=args.bootstrap_mode is None)
        verified = verify_source(args)
        log.emit("INFO", f"Commit: {verified[1]['commit']}. Executable SHA-256: {verified[1]['sha256']}. "
                 f"Inventory SHA-256: {verified[2]}.", visible=False)
        log.done(f"Positronic {args.version}: release inventory, prerequisites and target verified.")
    if args.action == "install" and not os.path.lexists(root):
        log.state = f"The setup directory at {root} may have been created. No service switch was attempted."
        if WINDOWS:
            # Publish the root only after its ACL is private. Concurrent first
            # installs then open the same installation.lock under that root.
            with tempfile.TemporaryDirectory(prefix=".positronic-setup-", dir=account) as temporary:
                staged = Path(temporary) / root.name
                staged.mkdir()
                restrict_directory(staged)
                try:
                    staged.rename(root)
                except FileExistsError:
                    pass
        else:
            root.mkdir(mode=0o700, exist_ok=True)
    if not os.path.lexists(root) and args.action == "uninstall":
        log.identify("none recorded")
        log.done("No Positronic installation is registered.")
        return
    identity(root)
    if WINDOWS:
        assert_private_windows_dacl(root)
    active = root / "native.json"
    removed = root / "native-removed.json"
    if args.action == "record-login-start":
        return record_login_start(root, account, active, args.pid)
    if args.action == "serve":
        with supervisor_admission(root / "installation.lock", root / "install-pending.json",
                                  root / "uninstall-pending.json") as delegated:
            settings = read(active)
            release = installed_release(root, settings)
            if Path(__file__).resolve().parent != release:
                raise DiagnosticError("Supervisor is pointing to an obsolete release")
            home = Path(settings["home"])
            if identity(home) != settings["homeIdentity"]:
                raise DiagnosticError("The registered state directory was replaced")
            mcp = home / "mcp"
            if os.path.lexists(mcp) and (redirected(mcp) or not mcp.is_dir() or any(mcp.iterdir())):
                raise DiagnosticError("Standalone requires a HOME without managed Docker MCP state")
            binary = release / BINARIES[TARGET]
            if digest(binary) != settings["binarySha256"]:
                raise DiagnosticError("Installed executable differs from the verified release")
            invocation = [str(binary), "serve", "--hostname", "127.0.0.1", "--port", str(settings["port"])]
            env = environment(settings)
        if WINDOWS:
            sys.exit(run_windows_server(root, invocation, settings, account, env, delegated))
        if not delegated:
            observe_login_start(root, settings, os.getpid())
        os.chdir(account)
        os.execve(binary, invocation, env)

    with lifecycle_lock(root / "installation.lock"):
        action = args.arguments[0] if args.action == "launch" and args.arguments else ""
        pending = root / "install-pending.json"
        if action not in ("stop", "reconcile-activation") and os.path.lexists(pending):
            journal = read(pending)
            if args.action == "install" and not activation_reconcilable(root, account, active, journal):
                if log:
                    log.begin("Recovery", "Restoring the previous deployment from the installation journal.")
                    log.state = "Recovery interrupted. Supervisor registration, launcher and database require reconciliation."
                rollback_install(root, account, active, removed, journal)
                if log:
                    log.done("Recovery completed. Previous registration and available database state restored.")
                    log.state = "Recovery completed. The service is stopped. Staged release files may remain."
            else:
                if log:
                    log.state = "A previous installation requires reconciliation."
                    log.emit("INFO", f"Installation journal: {pending}.", visible=False)
                    log.next_action = "Use the diagnostic log and installation guide to check the supervisor before retrying."
                raise DiagnosticError("An installation was interrupted. If the candidate is running, use reconcile-activation.")
        if args.action == "uninstall":
            return uninstall(root, account, active, removed, args.purge, log)
        if action != "stop" and os.path.lexists(root / "uninstall-pending.json"):
            raise DiagnosticError("Resume the interrupted removal first")
        if args.action == "install":
            if args.guided_record is not None:
                check_record(root, args.guided_record)
            return install(root, account, active, removed, args, verified, log)
        settings = read(active)
        binary = installed_release(root, settings) / BINARIES[TARGET]
        if digest(binary) != settings["binarySha256"]:
            raise DiagnosticError("Installed executable differs from the verified release")
        supervisor = Supervisor(root, account, settings["login"])
        if supervisor.registered() != settings["supervisor"]:
            raise DiagnosticError("The supervisor differs from the registered installation")
        arguments = args.arguments
        if action == "reconcile-activation":
            incomplete = os.path.lexists(pending)
            if incomplete:
                journal = read(pending)
                if not journal.get("activationPending") or journal["candidate"] != settings:
                    raise DiagnosticError("Candidate differs from the activation journal. Reconcile the installation against its backup.")
            check_launcher(root, settings)
            if identity(Path(settings["home"])) != settings["homeIdentity"] or not health(settings, supervisor):
                raise DiagnosticError("The registered candidate is not healthy under its supervisor")
            publish_activation(root, settings)
            if incomplete:
                finish_install(root, pending, removed)
            print(f"Recorded healthy activation of Positronic {settings['version']}.")
            return
        if action == "stop":
            supervisor.stop()
            wait_for(lambda: authority_released(Path(settings["home"])), "Server still owns the HOME")
            # TIME_WAIT can outlive the listener. The probe matches the server bind.
            wait_for(lambda: port_available(settings["port"]), "Server port is still in use")
            return
        if action == "start" or not action or action.startswith(("--dir", "--continue", "--session")):
            start(root, supervisor, settings)
            publish_activation(root, settings)
            if action == "start":
                return
            arguments = ["attach", f"http://127.0.0.1:{settings['port']}", *arguments]
    sys.exit(subprocess.call([binary, *arguments], env=environment(settings)))


if __name__ == "__main__":
    use_language()
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    log = (Diagnostics(action.capitalize(), TARGET, persist=not any(flag in sys.argv for flag in ("-h", "--help")),
                       compact=action == "install", show_opening=action != "install")
           if action in ("install", "uninstall") else None)
    try:
        main(log)
    except (OSError, ValueError, KeyError, sqlite3.Error, subprocess.SubprocessError, KeyboardInterrupt) as error:
        if log:
            sys.exit(log.fail(error))
        if isinstance(error, KeyboardInterrupt):
            sys.exit(130)
        sys.exit(public_failure(error))
