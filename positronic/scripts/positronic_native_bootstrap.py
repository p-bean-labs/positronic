"""Runtime embedded in the two versioned native installation assets."""

import argparse
import os
import platform
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import time
import tarfile
import tempfile
import urllib.error
import zipfile
from urllib.request import urlopen

from positronic_native_diagnostics import DiagnosticError, DiagnosticParser, Diagnostics, text, use_language
from positronic_native_guided import preflight
from positronic_native_package import INSTALLERS, digest, extract, verify


def shell_quote(value, target):
    text = str(value)
    if target == "windows-x64":
        return "'" + text.replace("'", "''") + "'"
    return shlex.quote(text)


def archive_retry(target, path, flag, sha256, *, kind):
    """Copyable check and retry for the package that belongs to this version and target."""
    quoted = shell_quote(path, target)
    if target == "windows-x64":
        check = f"Get-FileHash -Algorithm SHA256 -LiteralPath {quoted}"
        retry = f".\\install.ps1 {flag} {quoted}"
    else:
        check = f"sha256sum {quoted}"
        retry = f"sh install {flag} {quoted}"
    name = Path(path).name
    if kind == "missing":
        return text(
            f"The local package was not found. Expected {name}. "
            f"Place that file and retry with the same integrity checks: {retry}",
            f"O pacote local não foi encontrado. Esperado: {name}. "
            f"Coloque esse arquivo e tente de novo com as mesmas verificações: {retry}")
    if kind == "integrity":
        return text(
            f"The package failed the integrity check. Expected SHA-256 {sha256}. "
            f"Check the local copy with {check} and retry with the same checks: {retry}",
            f"O pacote falhou na verificação de integridade. SHA-256 esperado: {sha256}. "
            f"Confira a cópia local com {check} e tente de novo com as mesmas verificações: {retry}")
    return text(
        f"Network is unavailable. Check network access or supply a verified local copy with {flag}, then retry. "
        f"Package {name}. Expected SHA-256 {sha256}. Check with {check}. Retry: {retry}",
        f"A rede está indisponível. Confira o acesso à rede ou forneça uma cópia local verificada com {flag} "
        f"e tente de novo. Pacote {name}. SHA-256 esperado: {sha256}. Confira com {check}. Tentar de novo: {retry}")


def download_archive(url, archive, log, timeout):
    """Write the package and report progress without moving the cursor."""
    got = 0
    total = None
    last = time.monotonic()
    with urlopen(url, timeout=timeout) as response, archive.open("wb") as output:
        length = response.headers.get("Content-Length") if response.headers else None
        if isinstance(length, str) and length.isdigit() and int(length) > 0:
            total = int(length)
        while True:
            chunk = response.read(64 * 1024)
            if not chunk:
                break
            output.write(chunk)
            got += len(chunk)
            now = time.monotonic()
            if now - last < 2 or got < 64 * 1024:
                continue
            last = now
            if total:
                percent = min(100, got * 100 // total)
                log.emit("INFO", text(
                    f"Downloaded {got} bytes ({percent}%).",
                    f"Baixados {got} bytes ({percent}%)."))
            else:
                log.emit("INFO", text(f"Downloaded {got} bytes.", f"Baixados {got} bytes."))
    return got


def bootstrap(release_identity, packages, operation="install"):
    use_language()
    removing = operation == "uninstall"
    parser = DiagnosticParser(description=f"{operation.capitalize()} a verified Positronic native release.",
                                     allow_abbrev=False)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--describe", action="store_true", help="show the selected package without downloading it")
    mode.add_argument("--verify-only", action="store_true", help="verify the archive and extracted payload")
    parser.add_argument("--archive", type=Path, help="verify a local copy instead of downloading it")
    if removing:
        parser.add_argument("--purge", action="store_true", help="permanently delete verified managed data")
    else:
        parser.add_argument("installer_options", nargs=argparse.REMAINDER, help="pass installer flags after --")
    args = parser.parse_args()
    options = [] if removing else args.installer_options
    if options and (options[0] != "--" or args.describe or args.verify_only):
        parser.error("Pass installer flags after -- only when installing")
    if removing and args.purge and (args.describe or args.verify_only):
        parser.error("--purge requires removal mode")

    target = {("linux", "x86_64"): "linux-x86_64", ("darwin", "arm64"): "macos-arm64",
              ("win32", "amd64"): "windows-x64"}.get((sys.platform, platform.machine().lower()))
    compact = not (removing or args.describe or args.verify_only)
    log = Diagnostics(operation.capitalize(), target or sys.platform,
                      version=release_identity["version"], persist=not args.describe,
                      compact=compact, show_opening=not compact)
    try:
        return run_bootstrap(args, options, operation, release_identity, packages, target, log)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError, tarfile.TarError,
            zipfile.BadZipFile, KeyboardInterrupt) as error:
        return log.fail(error)


def run_bootstrap(args, options, operation, release_identity, packages, target, log):
    removing = operation == "uninstall"
    if target not in packages:
        raise DiagnosticError("Unsupported platform. Release matrix: Linux x86-64 (glibc and AVX2), "
                              "macOS 15+ Apple Silicon, and Windows 11 x64. "
                              f"This script supports: {', '.join(packages)}")
    package = packages[target]
    version = release_identity["version"]
    commit = release_identity["commit"]
    tag = release_identity["tag"]
    repository = release_identity["repository"]
    url = f"https://github.com/{repository}/releases/download/{tag}/{package['name']}"
    log.done(f"Positronic {version} ({tag}). Repository: {repository}. Commit: {commit}.")
    log.emit("INFO", f"Package: {package['name']}. SHA-256: {package['sha256']}. "
             f"Inventory SHA-256: {package['inventorySha256']}. URL: {url}.", visible=not log.compact)
    if args.describe:
        return
    if not removing and not args.verify_only:
        mode = "explicit" if options else "guided"
        log.begin("Preflight", f"Checking the host for Positronic {version} ({target}).",
                  compact_message=text("Checking what this computer needs.",
                                       "Verificando o que seu computador precisa."))
        options = preflight(target, version, commit, package, options[1:], log)

    # Windows TEMP can use an 8.3 alias. The installer requires canonical paths.
    temp_root = Path(tempfile.gettempdir()).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="positronic-install-", dir=temp_root) as work:
        # Verify and extract the same privately staged bytes, including for a local archive.
        archive = Path(work) / package["name"]
        log.begin("Archive" if args.archive and log.compact else "Download",
                  "Staging the local archive." if args.archive else
                  f"Downloading {package['name']} (60s network inactivity timeout).",
                  compact_message=text("Reading the local package.", "Lendo o pacote local.") if args.archive
                  else text("Downloading Positronic.", "Baixando o Positronic."))
        archive_flag = "-Archive" if target == "windows-x64" else "--archive"
        local_copy = package["name"] if args.archive is None else str(args.archive)
        log.next_action = archive_retry(target, local_copy, archive_flag, package["sha256"], kind="network")
        if args.archive:
            if not Path(args.archive).is_file():
                log.next_action = archive_retry(target, local_copy, archive_flag, package["sha256"], kind="missing")
                raise DiagnosticError(text(
                    f"Local package was not found: {package['name']}",
                    f"O pacote local não foi encontrado: {package['name']}"))
            try:
                shutil.copyfile(args.archive, archive)
            except OSError:
                log.next_action = text(
                    "Free space in the temporary directory and rerun the installer.",
                    "Libere espaço no diretório temporário e execute o instalador de novo.")
                raise
        else:
            try:
                download_archive(url, archive, log, 60)
            except OSError as error:
                if not isinstance(error, (TimeoutError, urllib.error.URLError, ConnectionError)):
                    log.next_action = text(
                        "Free space in the temporary directory and rerun the installer.",
                        "Libere espaço no diretório temporário e execute o instalador de novo.")
                    raise
                raise DiagnosticError(text(
                    f"Network is unavailable. The package {package['name']} was not downloaded.",
                    f"A rede está indisponível. O pacote {package['name']} não foi baixado.")) from error
        log.done("Archive staged.")
        log.begin("Integrity", "Checking archive SHA-256 before extracting and verifying the inventory.",
                  compact_message=text("Verifying and extracting the package.",
                                       "Verificando e extraindo o pacote."))
        log.next_action = archive_retry(target, local_copy, archive_flag, package["sha256"], kind="integrity")
        if digest(archive) != package["sha256"]:
            raise DiagnosticError(text(
                "Package SHA-256 differs from the pinned release",
                "O SHA-256 do pacote difere da versão publicada"))
        payload = extract(archive, Path(work) / "extracted", target)
        record, inventory_sha256 = verify(payload, architecture=target)
        if (record["version"], record["commit"], inventory_sha256) != (version, commit, package["inventorySha256"]):
            raise DiagnosticError("Extracted version, commit or inventory differs from the pinned release")
        log.done(f"Verified {target} package and inventory.")
        if args.verify_only:
            return

        # Keep the packaged installer's sibling imports and ignore Python environment overrides.
        python = [sys.executable, "-E", "-s", "-B"]
        log.begin("Installer", "Starting the verified packaged operation.", visible=not log.compact)
        log.state = "The deployment result could not be confirmed."
        log.next_action = "Check the local deployment record and supervisor before retrying."
        if removing:
            command = ([payload / "positronic-native-uninstall.py"] if target == "linux-x86_64"
                       else [payload / "positronic-native-portable.py", "uninstall"])
            arguments = ["--purge"] if args.purge else []
        elif target == "linux-x86_64":
            command = [payload / INSTALLERS[target]]
            arguments = [*options, "--release", payload, "--archive-sha256", package["sha256"],
                         "--inventory-sha256", inventory_sha256]
        else:
            command = [payload / "positronic-native-portable.py", "install"]
            arguments = [*options, "--release", payload, "--version", version, "--commit", commit,
                         "--archive-sha256", package["sha256"], "--inventory-sha256", inventory_sha256]
        if not removing:
            arguments.extend(("--bootstrap-mode", mode))
            if log.log:
                arguments.extend(("--bootstrap-log", log.log))
        # Windows ConPTY delivers the confirmation line to this process. A
        # subprocess grandchild sees the console but cannot read that line.
        status = launch_packaged(python, command, arguments,
                                 console=removing and args.purge and os.name == "nt")
        if log.compact:
            log.emit("OK" if status == 0 else "ERROR", f"Packaged installer exited with status {status}.",
                     visible=False)
            # Normal installer exits already include their own result or refusal.
            if status not in (0, 1, 2, 130):
                level = "CANCELLED" if status == -2 else "ERROR"
                log.emit(level, f"Installer exited with status {status}. {log.state} {log.next_action}")
                log.log_paths()
        elif status == 0:
            log.done("Packaged operation finished. See its summary for the deployment result.")
        elif status == 130 or status == -2:
            log.emit("CANCELLED", "Packaged operation interrupted. See its diagnostics before retrying.")
        else:
            log.emit("ERROR", f"Packaged operation exited with status {status}. "
                     "Follow its diagnostics for the deployment state and next action.")
        return status if status >= 0 else 128 - status


def launch_packaged(python, command, arguments, *, console):
    argv = [*python, *map(str, command), *map(str, arguments)]
    if console:
        return run_packaged_console(command, arguments)
    return subprocess.run(argv).returncode


def run_packaged_console(command, arguments):
    """Run the packaged entry in this process so its prompt reads the console."""
    import runpy

    script_path = Path(command[0]).resolve()
    script = str(script_path)
    saved_modules = {name: module for name, module in sys.modules.items()
                     if name.startswith("positronic_native")}
    saved = dict(argv=sys.argv, path=sys.path[:], main=sys.modules.get("__main__"),
                 modules=saved_modules, bytecode=sys.dont_write_bytecode)
    # Drop the bootstrap copies first so the verified payload supplies its own modules.
    # run_path executes a file without putting its directory on sys.path; python script.py does.
    for name in saved_modules:
        del sys.modules[name]
    sys.path.insert(0, str(script_path.parent))
    sys.argv = [script, *map(str, command[1:]), *map(str, arguments)]
    sys.dont_write_bytecode = True
    try:
        runpy.run_path(script, run_name="__main__")
    except SystemExit as status:
        code = status.code
        if code is None or code == 0:
            return 0
        if type(code) is int:
            return code
        print(code, file=sys.stderr)
        return 1
    finally:
        sys.argv = saved["argv"]
        sys.path[:] = saved["path"]
        sys.dont_write_bytecode = saved["bytecode"]
        for name in [name for name in sys.modules if name.startswith("positronic_native")]:
            del sys.modules[name]
        sys.modules.update(saved["modules"])
        if saved["main"] is not None:
            sys.modules["__main__"] = saved["main"]
    return 0
