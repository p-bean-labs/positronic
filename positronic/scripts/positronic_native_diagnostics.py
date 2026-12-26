"""User-facing diagnostics for native installation operations."""

import argparse
import ctypes
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile


class DiagnosticError(ValueError):
    """An application-authored message safe for the terminal and private log."""


ROOT_INSTALL = "Installing as root is unsupported. Sign in with your regular account and run the installer without sudo."


def preferred_language():
    """pt-BR from the process environment, otherwise English.

    POSIX uses LC_ALL, then LC_MESSAGES, then LANG. An explicit
    POSITRONIC_LANGUAGE wins so the packaged installer matches the bootstrap.
    """
    forced = os.environ.get("POSITRONIC_LANGUAGE", "").lower().replace("-", "_")
    if forced.startswith("pt"):
        return "pt"
    if forced.startswith("en") or forced in ("c", "posix"):
        return "en"
    for key in ("LC_ALL", "LC_MESSAGES", "LANG"):
        value = os.environ.get(key, "").lower().replace("-", "_")
        if not value or value in ("c", "posix"):
            continue
        token = value.split(".", 1)[0]
        return "pt" if token.startswith("pt") else "en"
    return "en"


def use_language(language=None):
    """Publish the language for this process and its installer child."""
    if language not in ("pt", "en"):
        language = preferred_language()
    os.environ["POSITRONIC_LANGUAGE"] = language
    return language


def text(english, portuguese):
    return portuguese if preferred_language() == "pt" else english


_PT = {
    "Enabled": "Ativado",
    "Disabled": "Desativado",
    "Check effective policy": "Confira a política efetiva",
    "Service": "Serviço",
    "Running and healthy": "Em execução e saudável",
    "Start deferred": "Partida adiada",
    "Automatic startup": "Início automático",
    "Lingering": "Lingering",
    "After SSH disconnect": "Depois de encerrar o SSH",
    "After reboot": "Depois de reiniciar",
    "Keeps running": "Continua em execução",
    "May stop after your last login ends": "Pode parar quando o último login terminar",
    "Keeps running once started": "Continua em execução depois de iniciado",
    "Once started, may stop after your last login ends":
        "Depois de iniciado, pode parar quando o último login terminar",
    "Check the account's lingering policy with loginctl":
        "Confira o lingering da conta com loginctl",
    "Check the user unit and lingering policy":
        "Confira a unidade de usuário e o lingering",
    "Start manually": "Inicie manualmente",
    "Starts at boot": "Inicia no boot",
    "Starts when the user manager starts, usually at next login":
        "Inicia quando o gerenciador de usuário iniciar, em geral no próximo login",
    "State": "Dados",
    "Projects directory": "Diretório de projetos",
}


def localized(english):
    """Return the Portuguese phrase when that language is active."""
    if preferred_language() != "pt":
        return english
    return _PT.get(english, english)


def unchanged_state():
    return text(
        "No deployment changes were applied.",
        "Nenhuma alteração foi aplicada na instalação.")


def public_failure(error):
    """Return a terminal line that does not include an exception payload.

    ``DiagnosticError`` text is written for the operator. OS, database and
    subprocess messages can contain paths or session data.
    """
    if isinstance(error, DiagnosticError):
        return f"Positronic native: {error}"
    return "Positronic native: a system or network operation failed."


def restrict_windows_directory(directory):
    """Replace a directory DACL with the account and SYSTEM, without elevation.

    Set-Acl writes every section of the security descriptor. A standard
    Windows 11 token does not hold SeSecurityPrivilege, so that write fails
    before the installation is registered. Only the DACL is replaced here.
    """
    if sys.platform != "win32":
        raise DiagnosticError("A private Windows ACL requires Windows")
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel32.CloseHandle.restype = ctypes.c_int
    kernel32.GetCurrentProcess.restype = ctypes.c_void_p
    advapi32.OpenProcessToken.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.POINTER(ctypes.c_void_p)]
    advapi32.OpenProcessToken.restype = ctypes.c_int
    advapi32.GetTokenInformation.argtypes = [
        ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.POINTER(ctypes.c_uint32)]
    advapi32.GetTokenInformation.restype = ctypes.c_int
    advapi32.ConvertSidToStringSidW.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
    advapi32.ConvertSidToStringSidW.restype = ctypes.c_int
    advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW.argtypes = [
        ctypes.c_wchar_p, ctypes.c_uint32, ctypes.POINTER(ctypes.c_void_p), ctypes.c_void_p]
    advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW.restype = ctypes.c_int
    advapi32.GetSecurityDescriptorDacl.argtypes = [
        ctypes.c_void_p, ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(ctypes.c_int)]
    advapi32.GetSecurityDescriptorDacl.restype = ctypes.c_int
    advapi32.SetNamedSecurityInfoW.argtypes = [
        ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p]
    advapi32.SetNamedSecurityInfoW.restype = ctypes.c_uint32

    class SidAndAttributes(ctypes.Structure):
        _fields_ = [("Sid", ctypes.c_void_p), ("Attributes", ctypes.c_uint32)]

    token = ctypes.c_void_p()
    if not advapi32.OpenProcessToken(kernel32.GetCurrentProcess(), 0x0008, ctypes.byref(token)):
        raise DiagnosticError("Cannot identify the current Windows account")
    try:
        length = ctypes.c_uint32()
        advapi32.GetTokenInformation(token, 1, None, 0, ctypes.byref(length))
        buffer = ctypes.create_string_buffer(length.value)
        if not advapi32.GetTokenInformation(token, 1, buffer, length, ctypes.byref(length)):
            raise DiagnosticError("Cannot identify the current Windows account")
        user = ctypes.cast(buffer, ctypes.POINTER(SidAndAttributes)).contents
        sid_text = ctypes.c_void_p()
        if not advapi32.ConvertSidToStringSidW(user.Sid, ctypes.byref(sid_text)):
            raise DiagnosticError("Cannot identify the current Windows account")
        try:
            sid = ctypes.wstring_at(sid_text)
        finally:
            kernel32.LocalFree(sid_text)
    finally:
        kernel32.CloseHandle(token)
    if not re.fullmatch(r"S-1-[0-9-]+", sid):
        raise DiagnosticError("Cannot identify the current Windows account")
    descriptor = ctypes.c_void_p()
    sddl = f"D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;{sid})"
    if not advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, ctypes.byref(descriptor), None):
        raise DiagnosticError("Cannot prepare the private Windows ACL")
    try:
        present = ctypes.c_int()
        dacl = ctypes.c_void_p()
        defaulted = ctypes.c_int()
        if not advapi32.GetSecurityDescriptorDacl(descriptor, ctypes.byref(present), ctypes.byref(dacl), ctypes.byref(defaulted)) or not present.value:
            raise DiagnosticError("Cannot prepare the private Windows ACL")
        # SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION.
        status = advapi32.SetNamedSecurityInfoW(str(directory), 1, 0x80000004, None, None, dacl, None)
    finally:
        kernel32.LocalFree(descriptor)
    if status != 0:
        raise DiagnosticError(f"Windows account operation failed (status {status})")


class DiagnosticParser(argparse.ArgumentParser):
    def error(self, _message):
        # argparse may include verbatim values for invalid or unexpected arguments.
        self.print_usage(sys.stderr)
        self.exit(2, "[Preflight] ERROR Invalid options. No deployment changes were applied. Use --help.\n")


def display_version(value):
    """Return a version token safe to print, or a fixed label."""
    if value in (None, "", "none recorded"):
        return "none recorded"
    if isinstance(value, str) and re.fullmatch(r"[0-9A-Za-z][0-9A-Za-z.+-]{0,63}", value):
        return value
    return "unknown"


PRESERVED_INSTALL = "Existing state, history, configuration, backups, and projects."
REMOVED_INSTALL = "No managed account data. The release is staged until the deployment is published."
PRESERVED_REMOVAL = "State, history, configuration, backups, and projects."
REMOVED_COMPONENTS = "The supervisor registration, launchers, and active release."
PRESERVED_PURGE = "Projects, external configuration, credentials, Docker, Percival, and shared MCP resources."
REMOVED_PURGE = (
    "The supervisor registration, launchers, active release, and, after confirmation, "
    "the managed database, history, configuration, state, and backups."
)
ALREADY_REMOVED = "Nothing further. The deployment is already removed."
ALREADY_REMOVED_SERVICE = "The service is already unregistered. Preserved data stays in place."


def install_service(*, starts, login, linger=None, preserve_startup=False):
    """Service effect shared by guided and flag-driven installation.

    ``preserve_startup`` reports an existing policy that this run will not
    change. Callers that know the resulting policy pass it in ``login`` and
    ``linger`` instead.
    """
    parts = [
        text("The service must already be stopped.", "O serviço precisa já estar parado."),
        text("The service will start after installation.", "O serviço vai iniciar depois da instalação.")
        if starts else text("Service start is deferred.", "A partida do serviço fica adiada."),
    ]
    if preserve_startup:
        parts.append(
            text("Login startup and lingering stay as recorded.",
                 "O início no login e o lingering permanecem como registrados.") if linger is not None
            else text("Login startup stays as recorded.", "O início no login permanece como registrado."))
    else:
        parts.append(text("Login startup will be enabled.", "O início no login será ativado.") if login
                     else text("Login startup is disabled.", "O início no login está desativado."))
        if linger is not None:
            parts.append(text("Lingering will be enabled.", "O lingering será ativado.") if linger
                         else text("Lingering is disabled.", "O lingering está desativado."))
    return " ".join(parts)


def linux_startup_rows(*, running, login, linger):
    if linger is None:
        after_ssh = "Check the account's lingering policy with loginctl"
    elif running:
        after_ssh = "Keeps running" if linger else "May stop after your last login ends"
    else:
        after_ssh = "Keeps running once started" if linger else "Once started, may stop after your last login ends"
    if login is None or (login and linger is None):
        after_reboot = "Check the user unit and lingering policy"
    elif not login:
        after_reboot = "Start manually"
    elif linger:
        after_reboot = "Starts at boot"
    else:
        after_reboot = "Starts when the user manager starts, usually at next login"
    return (
        ("Lingering", startup_label(linger)),
        ("After SSH disconnect", after_ssh),
        ("After reboot", after_reboot),
    )


def startup_label(enabled):
    if enabled is None:
        return "Check effective policy"
    return "Enabled" if enabled else "Disabled"


def removal_messages(purge):
    """Preservation, removal, and service effect shared by both uninstallers."""
    service = (
        "Open work is reconciled and the identified service is stopped before its registration, "
        "launchers and active release are removed."
    )
    if purge:
        return PRESERVED_PURGE, REMOVED_PURGE, service + " Managed data is deleted only after confirmation."
    return PRESERVED_REMOVAL, REMOVED_COMPONENTS, service


def installation_paths(state, projects):
    projects_dir = Path(projects) / "Projects"
    return text(
        f"State: {state}. Projects directory: {projects_dir}.",
        f"Dados: {state}. Diretório de projetos: {projects_dir}.")


def posix_launcher_guidance(log, launcher, *, ssh=False):
    shell = Path(os.environ.get("SHELL", "")).name
    fish = shell == "fish"
    lookup = ("type -a positronic" if fish else "which positronic" if shell in ("csh", "tcsh", "nu")
              else "command -V positronic")
    resolved = shutil.which("positronic", path=os.environ.get("PATH", os.defpath) or os.curdir)
    if resolved and os.path.realpath(resolved) == os.path.realpath(launcher):
        log.emit("INFO", text(
            f"Aliases and functions in your shell are not visible to this check. Confirm with {lookup} in your terminal.",
            f"Aliases e funções do seu shell não aparecem nesta verificação. Confira com {lookup} no seu terminal."))
        if ssh:
            log.emit("INFO", text(
                f"The current PATH finds the installed launcher. In a new SSH login, verify with {lookup}",
                f"O PATH atual encontra o launcher instalado. Num novo login SSH, confira com {lookup}"))
        return "positronic"

    if resolved:
        log.emit("WARNING", text(
            f"The current PATH finds {Path(resolved).absolute()} before the installed launcher.",
            f"O PATH atual encontra {Path(resolved).absolute()} antes do launcher instalado."))
    else:
        log.emit("WARNING", text(
            "The installed launcher is missing from the current PATH.",
            "O launcher instalado não está no PATH atual."))
    log.emit("INFO", text(
        f"Check with {lookup} in your terminal. Remove or rename a conflicting alias or function, "
        "or put the launcher directory before a conflicting executable in PATH.",
        f"Confira com {lookup} no seu terminal. Remova ou renomeie um alias ou uma função em conflito, "
        "ou coloque o diretório do launcher antes de um executável em conflito no PATH."))

    # Fish single quotes also interpret backslashes. POSIX quoting is different.
    def quote(value):
        return "'" + str(value).replace("\\", "\\\\").replace("'", "\\'") + "'" if fish else shlex.quote(str(value))

    next_login = text("a new SSH login" if ssh else "a new login terminal",
                      "um novo login SSH" if ssh else "um novo terminal de login")
    if os.pathsep not in str(launcher.parent):
        directory = quote(launcher.parent)
        if fish:
            log.emit("INFO", text(
                f"For this terminal, run set -gx PATH {directory} $PATH",
                f"Neste terminal, execute set -gx PATH {directory} $PATH"))
            log.emit("INFO", text(
                "For future Fish sessions, put the directory first with fish_add_path --move " + directory,
                "Nas próximas sessões do Fish, coloque o diretório primeiro com fish_add_path --move " + directory))
        elif shell in ("bash", "zsh", "sh", "dash", "ksh"):
            log.emit("INFO", text(
                f'For this terminal, run export PATH={directory}:"$PATH"',
                f'Neste terminal, execute export PATH={directory}:"$PATH"'))
            profile = {"bash": "the first Bash login file that exists (~/.bash_profile, ~/.bash_login, ~/.profile)",
                       "zsh": "${ZDOTDIR:-$HOME}/.zprofile"}.get(shell, "~/.profile")
            log.emit("INFO", text(
                f"For future logins, add or reorder the directory in {profile} if needed, "
                f"then open {next_login}.",
                f"Nos próximos logins, acrescente ou reordene o diretório em {profile} se precisar, "
                f"e abra {next_login}."))
        else:
            log.emit("INFO", text(
                f"Put {directory} first in your account shell's PATH and open {next_login}.",
                f"Coloque {directory} primeiro no PATH do shell desta conta e abra "
                f"{next_login}."))
    else:
        log.emit("INFO", text(
            "The launcher directory contains the PATH separator. Use its absolute path.",
            "O diretório do launcher contém o separador do PATH. Use o caminho absoluto."))
    fallback = quote(launcher)
    log.emit("INFO", text(
        f"The summary uses the absolute command {fallback}. "
        "In a new session, put that directory first and keep the rest of PATH. The short command is then positronic.",
        f"O resumo usa o comando absoluto {fallback}. "
        "Numa sessão nova, coloque esse diretório primeiro e mantenha o restante do PATH. O comando curto passa a ser positronic."))
    return fallback


def tui_commands(log, *, first, start=None, open_command="positronic"):
    if start:
        log.emit("INFO", text("Start the service", "Inicie o serviço"))
        log.emit("INFO", f"  {start}")
        log.emit("INFO", "")
    log.emit("INFO", text("Open Positronic", "Abra o Positronic"))
    log.emit("INFO", f"  {open_command}")
    if first:
        log.emit("INFO", text("Use /connect to configure your provider. Type it inside Positronic.",
                              "Use /connect para configurar seu provedor. Digite isso dentro do Positronic."))
        log.emit("INFO", text("If you need to choose a model, enter /models.",
                              "Se precisar escolher um modelo, use /models."))
        log.emit("INFO", text(
            "Then send a short message, such as: Explain in one sentence what you can do.",
            "Depois envie uma mensagem curta, como: Explique em uma frase o que você pode fazer."))


class Diagnostics:
    def __init__(self, operation, target, *, version=None, persist=True, compact=False, show_opening=True):
        self.operation = operation
        self.target = target
        self.stage = "Preflight"
        self.state = unchanged_state()
        self.next_action = text(
            "Correct the reported issue and rerun the same command.",
            "Corrija o problema indicado e execute o mesmo comando de novo.")
        self.log = None
        self.bootstrap_log = None
        self.compact = compact
        self.styled = (compact and os.name != "nt" and sys.stderr.isatty()
                       and os.environ.get("TERM", "") not in ("", "dumb") and "NO_COLOR" not in os.environ)
        self.applicable = None
        self.identified_operation = None
        opening = f"{operation} on {target}."
        if version is not None:
            self.applicable = display_version(version)
            self.identified_operation = operation
            opening = f"{operation} on {target}. Applicable version: {self.applicable}."
        self.emit("START", opening, visible=show_opening)
        if persist:
            try:
                account = Path.home()
                if account.resolve(strict=True) != account:
                    raise ValueError("Redirected account directory")
                if os.name != "nt" and account.stat().st_uid != os.getuid():
                    raise ValueError("Account directory belongs to another user")
                directory = Path(tempfile.mkdtemp(prefix=".positronic-diagnostics-", dir=account))
                if os.name == "nt":
                    # Restrict the new directory before creating a file with diagnostic data.
                    restrict_windows_directory(directory)
                elif stat.S_IMODE(directory.stat().st_mode) != 0o700:
                    directory.chmod(0o700)
                path = directory / "operation.log"
                with os.fdopen(
                    os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8"
                ) as stream:
                    stream.write(f"[{operation}] [Preflight] START {opening}\n")
                self.log = path
            except (OSError, ValueError, KeyError, subprocess.SubprocessError):
                self.emit("WARNING", "Private diagnostic log unavailable.")
            if self.log and not compact:
                self.emit("INFO", f"Private diagnostic log: {self.log}. It remains after data removal.")

    def emit(self, status, message, *, visible=True, display=None):
        # Escape control characters in paths and other recorded metadata.
        def escape(value):
            return re.sub(r"[\x00-\x1f\x7f-\x9f]", lambda match: ascii(match[0])[1:-1], value)

        message = escape(message)
        line = f"[{self.operation}] [{self.stage}] {status} {message}"
        if visible:
            if self.compact:
                line_text = message if display is None else escape(display)
                label = {
                    "START": self.stage,
                    "WARNING": text("Warning", "Aviso"),
                    "ERROR": self.stage + " " + text("failed", "falhou"),
                    "CANCELLED": text("Cancelled", "Cancelado"),
                }.get(status)
                if label:
                    if self.styled:
                        label = f"\x1b[1m{label}\x1b[0m"
                    line_text = f"{label}: {line_text}"
                print(line_text, file=sys.stderr, flush=True)
            else:
                print(line, file=sys.stderr, flush=True)
        if self.log:
            try:
                with self.log.open("a", encoding="utf-8") as stream:
                    stream.write(line + "\n")
            except OSError:
                self.log = None
                self.emit("WARNING", "Private diagnostic log unavailable.")

    def identify(self, version):
        """Name the operation, platform, and applicable version once they are known."""
        shown = display_version(version)
        if self.applicable == shown and self.identified_operation == self.operation:
            return
        self.applicable = shown
        self.identified_operation = self.operation
        self.emit("INFO", f"Operation: {self.operation}. Platform: {self.target}. Applicable version: {shown}.",
                  visible=not self.compact)

    def compare_versions(self, installed, requested):
        """Show both versions when an existing installation is being replaced."""
        self.emit(
            "INFO",
            f"Installed version: {display_version(installed)}. Requested version: {display_version(requested)}.",
        )

    def account_effect(self, state, projects, preserved, removed, service, *, profile=None, port=None,
                       visible=True):
        """Describe the account before the operation changes it."""
        extra = ""
        if profile:
            extra += text(f" Profile: {profile}.", f" Perfil: {profile}.")
        if port is not None:
            extra += text(f" Loopback port: {port}.", f" Porta local: {port}.")
        self.emit("INFO", installation_paths(state, projects) + extra, visible=visible)
        self.emit("INFO", f"Preserved: {preserved}", visible=visible and not self.compact)
        self.emit("INFO", f"Removed: {removed}", visible=visible and not self.compact)
        self.emit("INFO", f"Service: {service}", visible=visible and not self.compact)

    def begin(self, stage, message, *, visible=True, compact_message=None):
        self.stage = stage
        self.emit("START", message, visible=visible, display=compact_message)

    def done(self, message):
        self.emit("OK", message, visible=not self.compact)

    def log_paths(self):
        for label, path in (("Bootstrap log", self.bootstrap_log), ("Private diagnostic log", self.log)):
            if path:
                self.emit("INFO", f"{label}: {path}")

    def install_result(self, version, state, projects, *, running, login, linger=None):
        self.stage = "Summary"
        self.emit("INFO", "")
        ready = "ready" if running else "prepared"
        self.emit("INFO", text(
            f"Positronic {display_version(version)} is {ready}",
            f"O Positronic {display_version(version)} {'está pronto' if running else 'foi preparado'}"))
        rows = [
            (localized("Service"), localized("Running and healthy" if running else "Start deferred")),
            (localized("Automatic startup"), localized(startup_label(login))),
        ]
        if self.target == "linux-x86_64":
            for label, value in linux_startup_rows(running=running, login=login, linger=linger):
                rows.append((localized(label), localized(value)))
        rows.extend((
            (localized("State"), state),
            (localized("Projects directory"), Path(projects) / "Projects"),
        ))
        for label, value in rows:
            self.emit("INFO", f"  {label:22} {value}")
        self.emit("INFO", "")
        self.log_paths()
        self.emit("INFO", "")

    def fail(self, error):
        if isinstance(error, KeyboardInterrupt):
            if self.stage == "Preflight" and self.state == unchanged_state():
                self.next_action = text(
                    "Run the installer again when you want to continue.",
                    "Execute o instalador de novo quando quiser continuar.")
            self.emit("CANCELLED", text(
                f"Operation interrupted. {self.state} {self.next_action}",
                f"Operação interrompida. {self.state} {self.next_action}"))
            if self.compact:
                self.log_paths()
            return 130
        # Never render subprocess exceptions, OS filenames, parser input, or database
        # error strings. They can contain arguments, credentials or session contents.
        if isinstance(error, subprocess.TimeoutExpired):
            cause = f"The subprocess exceeded its {error.timeout}s timeout."
        elif isinstance(error, subprocess.CalledProcessError):
            cause = f"The subprocess exited with status {error.returncode}."
        elif isinstance(error, json.JSONDecodeError):
            cause = "A required JSON record is invalid."
        elif isinstance(error, UnicodeError):
            cause = "A required record has invalid text encoding."
        elif isinstance(error, sqlite3.Error):
            cause = f"The database operation failed ({getattr(error, 'sqlite_errorname', 'SQLite error')})."
        elif isinstance(error, OSError):
            detail = os.strerror(error.errno) if error.errno is not None else type(error).__name__
            cause = f"A system or network operation failed ({detail})."
        elif isinstance(error, DiagnosticError):
            cause = str(error)
        else:
            cause = f"A required record or operation is invalid ({type(error).__name__})."
        if self.compact and not cause.endswith((".", "!", "?")):
            cause += "."
        self.emit("ERROR", f"{cause} {self.state} {self.next_action}")
        if self.compact:
            self.log_paths()
        return 1
