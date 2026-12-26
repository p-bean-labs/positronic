"""Read and validate guided or explicit installation choices before download."""

import ctypes
import json
import os
from pathlib import Path
import platform
import re
import shutil
import socket
import subprocess
import sys

from positronic_native_choices import new_state_path, projects_path, record_bytes, recorded_deployment, record_token
from positronic_native_diagnostics import (
    PRESERVED_INSTALL, REMOVED_INSTALL, ROOT_INSTALL, DiagnosticError, DiagnosticParser, install_service,
    installation_paths, linux_startup_rows, localized, text,
)
from positronic_native_docker import require_no_mcp_state, resolve_engine

UNIT = "positronic-broker-native.service"


def query(command, instruction):
    result = subprocess.run(command, capture_output=True, text=True, timeout=10)
    if result.returncode:
        raise DiagnosticError(instruction)
    return result.stdout.strip()


def host_preflight(target):
    linux = target == "linux-x86_64"
    windows = target == "windows-x64"
    if linux and (platform.libc_ver()[0] != "glibc" or
                  "avx2" not in Path("/proc/cpuinfo").read_text().split()):
        raise DiagnosticError("The Linux release requires glibc and AVX2. Use a supported Linux host")
    if target == "macos-arm64" and int(platform.mac_ver()[0].split(".")[0]) < 15:
        raise DiagnosticError("Upgrade to macOS 15 or newer")
    if windows and sys.getwindowsversion().build < 22000:
        raise DiagnosticError("Use Windows 11 x64")
    tools = (["systemctl", "loginctl", "openssl"] if linux else
             ["powershell.exe", "schtasks.exe"] if windows else ["pkgutil", "launchctl"])
    for tool in ["git", "rg", *tools]:
        if not shutil.which(tool):
            raise DiagnosticError(
                f"Install the host prerequisite {tool} and make it available on PATH. "
                f"Check with: {prerequisite_check(tool, target)}")
    if linux:
        try:
            ctypes.CDLL("libcrypto.so.3")
        except OSError:
            raise DiagnosticError(
                "Install the OpenSSL 3 runtime providing libcrypto.so.3. "
                "Check with: ls /usr/lib/*/libcrypto.so.3") from None
        if not Path("/usr/bin/python3").is_file():
            raise DiagnosticError(
                "Install system Python 3.11.4 or newer at /usr/bin/python3. "
                "Check with: /usr/bin/python3 --version")
        # The Linux archive extractor calls extractall(filter="data"), which
        # Python 3.11.0–3.11.3 rejects. macOS and Windows do not use that argument.
        query(["/usr/bin/python3", "-I", "-c", "import sys; sys.exit(sys.version_info < (3, 11, 4))"],
              "Install system Python 3.11.4 or newer at /usr/bin/python3. Check with: /usr/bin/python3 --version")
        linger = query(["loginctl", "show-user", str(os.getuid()), "-p", "Linger", "--value"],
                       "Open a login session with systemd-logind before running the installer")
        service = query(["systemctl", "--user", "show", UNIT, "-p", "ActiveState", "--value"],
                        "Open a login session with a working systemd user manager")
        return service, linger
    if windows:
        query(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
               "if ((Get-Service -Name Schedule).Status -ne 'Running') { exit 1 }"],
              "Start the Windows Task Scheduler service or ask your administrator to enable it")
    else:
        query(["launchctl", "print", f"gui/{os.getuid()}"],
              "Open a terminal from a macOS graphical login session")
    return None, None


def read_record(path):
    content = record_bytes(path)
    result = json.loads(content)
    if not isinstance(result, dict):
        raise DiagnosticError("Installation record is invalid. Reconcile it using the installation guide")
    return result, record_token(path, content)


def prompt(label, default):
    print(f"{label} [{default}]: ", file=sys.stderr, end="", flush=True)
    answer = sys.stdin.readline()
    if not answer:
        raise KeyboardInterrupt
    return answer.strip() or default


def yes_no(label, default):
    while True:
        shown = text("yes" if default else "no", "sim" if default else "não")
        choice = prompt(label + text(" (yes/no)", " (sim/não)"), shown).lower()
        if choice in ("yes", "y", "sim", "s"):
            return True
        if choice in ("no", "n", "não", "nao"):
            return False
        print(text("Enter yes or no.", "Digite sim ou não. yes e no também valem."), file=sys.stderr)


def prerequisite_check(tool, target):
    """Command the person can run on the detected system to confirm the fix."""
    if target == "windows-x64":
        return f"Get-Command {tool}"
    if tool == "openssl":
        return "openssl version"
    if tool in ("pkgutil", "launchctl", "schtasks.exe", "powershell.exe"):
        return f"command -v {tool}"
    return f"{tool} --version"


def port_free(port):
    """Match the server bind: POSIX SO_REUSEADDR ignores TIME_WAIT, Windows does not."""
    try:
        with socket.socket() as probe:
            if os.name != "nt":
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("127.0.0.1", int(port)))
        return True
    except OSError:
        return False


def port_refusal(port, *, previous, target):
    if previous:
        if target == "linux-x86_64":
            check = text(f" Check with: systemctl --user status {UNIT}",
                         f" Confira com: systemctl --user status {UNIT}")
        else:
            check = text(" Check the registered service before retrying.",
                         " Confira o serviço registrado antes de tentar de novo.")
        return text(
            f"Loopback port {port} is unavailable. Identify the registered service using it "
            f"and stop that service before retrying.{check}",
            f"A porta local {port} está indisponível. Identifique o serviço registrado que a usa "
            f"e pare esse serviço antes de tentar de novo.{check}")
    return text(
        f"Loopback port {port} is unavailable. Free it or choose another port.",
        f"A porta local {port} está indisponível. Libere essa porta ou escolha outra.")


def ensure_port(port, *, previous, target, guided):
    if not re.fullmatch(r"[0-9]{4,5}", str(port)) or not 1024 <= int(port) <= 65535:
        message = text(
            "Choose an unprivileged loopback port between 1024 and 65535.",
            "Escolha uma porta local sem privilégio entre 1024 e 65535.")
        if not guided:
            message += text(" Set --port to another port and retry.", " Defina --port com outra porta e tente de novo.") if target != "windows-x64" else text(" Set -Port and retry.", " Defina -Port e tente de novo.")
        raise DiagnosticError(message)
    if not port_free(port):
        message = port_refusal(port, previous=previous, target=target)
        if not guided and not previous:
            message += text(" Set --port to another port and retry.", " Defina --port com outra porta e tente de novo.") if target != "windows-x64" else text(" Set -Port and retry.", " Defina -Port e tente de novo.")
        raise DiagnosticError(message)
    return int(port)


def choose_port(default, *, previous, target):
    """Ask again without discarding the other guided choices."""
    while True:
        value = prompt(text("Loopback port", "Porta local"), default)
        try:
            return ensure_port(value, previous=previous, target=target, guided=True)
        except DiagnosticError as error:
            if previous:
                raise
            say(f"{error}")


def say(message):
    print(message, file=sys.stderr)


def choose_profile():
    """Accept the two Linux profiles without requiring a particular letter case."""
    while True:
        profile = prompt(text(
            "Run on this machine without Docker, or use Docker? (standalone/docker)",
            "Rodar nesta máquina sem Docker, ou usar Docker? (standalone/docker)"), "standalone").lower()
        if profile in ("standalone", "docker"):
            return profile
        say(text("Enter standalone or docker.", "Digite standalone ou docker."))


def menu(default, allowed):
    """One screen. Enter accepts the default. Cancel stops before download."""
    labels = {
        "install": text("Install", "Instalar"),
        "customize": text("Customize", "Personalizar"),
        "cancel": text("Cancel", "Cancelar"),
    }
    accepted = {}
    for key in allowed:
        accepted[key] = allowed[key]
        accepted[labels[key].lower()] = allowed[key]
    accepted.update({"instalar": "install", "personalizar": "customize", "cancelar": "cancel",
                     "install": "install", "customize": "customize", "cancel": "cancel"})
    while True:
        answer = prompt(text("Choice", "Escolha"), labels[default.lower()]).lower()
        if answer in accepted and accepted[answer] in allowed.values():
            if accepted[answer] == "cancel":
                raise KeyboardInterrupt
            return accepted[answer]
        names = ", ".join(labels[key] for key in dict.fromkeys(allowed))
        print(text(f"Enter {names}.", f"Digite {names}."), file=sys.stderr)


def choose_path(label, default, validate, *, guided, flag):
    while True:
        value = prompt(label, default) if guided else default
        try:
            return validate(value)
        except DiagnosticError as error:
            if not guided:
                raise DiagnosticError(f"{error}. Set {flag} to another path and retry.") from None
            print(f"{error}.", file=sys.stderr)


def preflight(target, version, commit, package, options, log):
    linux = target == "linux-x86_64"
    if os.name != "nt" and target != "windows-x64" and os.geteuid() == 0:
        raise DiagnosticError(ROOT_INSTALL)
    guided = not options
    if guided and not (sys.stdin.isatty() and sys.stderr.isatty()):
        hint = ("Pass flags after --, for example -- --profile standalone --start."
                if target != "windows-x64" else "Run with -Port 4096 for unattended installation.")
        raise DiagnosticError(f"Guided installation requires an interactive terminal. {hint}")
    parser = DiagnosticParser(prog="install --", allow_abbrev=False)
    parser.add_argument("--home")
    parser.add_argument("--projects", help="directory containing Projects")
    parser.add_argument("--port", type=int)
    parser.add_argument("--profile", choices=("standalone", "docker"))
    if linux:
        parser.add_argument("--enable", action="store_true")
        parser.add_argument("--linger", action="store_true")
        parser.add_argument("--start", action="store_true")
        docker = parser.add_mutually_exclusive_group()
        docker.add_argument("--docker-context")
        docker.add_argument("--docker-host")
        parser.add_argument("--docker-engine")
    else:
        parser.add_argument("--login", action="store_true")
    parser.add_argument("--defer-start", action="store_true")
    args = parser.parse_args(options)
    account = Path.home()
    if target == "windows-x64":
        account = account.resolve(strict=True)
    if (account.resolve(strict=True) != account or not account.is_dir() or
            (os.name != "nt" and account.stat().st_uid != os.getuid())):
        raise DiagnosticError("Use a canonical account HOME owned by the current user")
    root = account / (".local/share/positronic/native" if linux else ".positronic-native")
    config = account / ".config/positronic" if linux else root
    pending = (".install-pending", ".uninstall-pending") if linux else ("install-pending.json", "uninstall-pending.json")
    if any(os.path.lexists(root / name) for name in pending):
        log.state = "A previous operation still requires reconciliation."
        raise DiagnosticError("A lifecycle operation is pending. Follow the recovery instructions in the installation guide")
    record = recorded_deployment(config)
    previous, token = read_record(record) if record else (None, "new")
    if previous is not None:
        installed = previous.get("version")
        if isinstance(installed, str) and re.fullmatch(r"\d+\.\d+\.\d+", installed) and installed != version:
            log.operation = "Upgrade"
        log.identify(version)
        log.compare_versions(installed, version)
        if not isinstance(installed, str) or not re.fullmatch(r"\d+\.\d+\.\d+", installed):
            raise DiagnosticError("Use the documented manual upgrade or recovery procedure for this installation")
        if installed != version:
            if tuple(map(int, version.split("."))) < tuple(map(int, installed.split("."))):
                raise DiagnosticError("An older release requires the documented recovery procedure and its preserved backup")
            raise DiagnosticError("Guided upgrade is awaiting qualification. Use the manual upgrade procedure in the installation guide")
        installed_commit = previous.get("commit")
        if linux and not installed_commit and record.name == "native.json":
            installed_build = Path(previous["release"]) / "build.json"
            installed_commit = json.loads(installed_build.read_bytes())["commit"]
        if ((installed_commit and installed_commit != commit) or
                previous.get("package") not in (None, package["inventorySha256"]) or
                previous.get("archiveSha256") not in (None, package["sha256"])):
            raise DiagnosticError("This version has a different installed build. Use the matching release or the recovery guide")
        if ((args.home and Path(args.home).expanduser().absolute() != Path(previous["home"])) or
                (args.projects and Path(args.projects).expanduser().resolve() != Path(previous["projects"])) or
                (args.profile and args.profile != previous.get("profile", "docker" if linux else "standalone")) or
                (args.port is not None and args.port != previous["port"]) or
                getattr(args, "enable", False) or getattr(args, "linger", False) or
                (getattr(args, "login", False) and not previous["login"])):
            raise DiagnosticError("Reuse the recorded installation choices. See the installation guide for changes")
    elif linux and any(os.path.lexists(path) for path in (
            account / ".local/bin/positronic", account / ".local/bin/positronic-server-cli",
            account / ".config/systemd/user" / UNIT)):
        raise DiagnosticError("An unregistered Positronic launcher or unit exists. Identify the deployment and follow the installation guide")

    service, linger_state = host_preflight(target)
    if linux and service not in ("inactive", "failed"):
        raise DiagnosticError(f"Reconcile sessions, inputs and jobs, then run systemctl --user stop {UNIT}")
    log.done("Host prerequisites and account records checked.")
    windows = target == "windows-x64"
    if previous is not None:
        home = Path(previous["home"])
        projects = Path(previous["projects"])
        port = previous["port"]
        profile = previous.get("profile") or ("docker" if linux else "standalone")
        if home.resolve() != home or not home.is_dir():
            raise DiagnosticError("The recorded state directory is missing or redirected. Follow the recovery guide")
        projects_path(projects, home)
        if guided:
            say(text("This account already has Positronic settings. They will be reused.",
                     "Esta conta já tem ajustes do Positronic. Eles serão reutilizados."))
            say(installation_paths(home, projects))
            say(text(f"Loopback port: {port}. Profile: {profile}.",
                     f"Porta local: {port}. Perfil: {profile}."))
            say(text(f"Preserved: {PRESERVED_INSTALL}", f"Preservado: {PRESERVED_INSTALL}"))
            say(text("Press Enter to install again with the recorded settings.",
                     "Pressione Enter para instalar de novo com os ajustes registrados."))
            menu("Install", {"install": "install", "cancel": "cancel"})
        start = not args.defer_start and (not linux or args.start or args.enable or guided)
        login = args.enable if linux else args.login
        linger = linux and args.linger
    elif not guided:
        default_home = account / ".positronic" if linux else root / "state"
        home = choose_path(
            "Private state directory", args.home or default_home,
            lambda value: new_state_path(account, value, None if linux else root),
            guided=False, flag="-StateDirectory" if windows else "--home")
        projects = choose_path(
            "Projects directory (must be named Projects)", args.projects or account,
            lambda value: projects_path(value, home, root, destination=False),
            guided=False, flag="-Projects" if windows else "--projects")
        profile = args.profile or "standalone"
        port = 4096 if args.port is None else args.port
        start = not args.defer_start and (not linux or args.start or args.enable)
        login = args.enable if linux else args.login
        linger = linux and args.linger
    else:
        default_home = account / ".positronic" if linux else root / "state"
        try:
            recommended_home = new_state_path(account, default_home, None if linux else root)
            recommended_projects = projects_path(account / "Projects", recommended_home, root, destination=True)
            recommended_error = None
        except DiagnosticError as error:
            recommended_home = default_home
            recommended_projects = account
            recommended_error = error
        linger_on = linux and linger_state == "yes"
        say(text("Positronic will be installed for this account and run on this machine.",
                 "O Positronic será instalado nesta conta e vai rodar nesta máquina."))
        say(text("Connect a provider later, inside Positronic, with /connect.",
                 "Conecte um provedor depois, dentro do Positronic, com /connect."))
        say(installation_paths(recommended_home, recommended_projects))
        say(text("Loopback port: 4096. Profile: standalone.",
                 "Porta local: 4096. Perfil: standalone."))
        say(text("The service will start after installation.",
                 "O serviço vai iniciar depois da instalação."))
        if linux:
            effect = dict(linux_startup_rows(running=True, login=False, linger=linger_on))
            say(text(f"After your last login ends: {effect['After SSH disconnect']}.",
                     f"Depois que o último login terminar: {localized(effect['After SSH disconnect'])}."))
            say(text(f"After reboot: {effect['After reboot']}.",
                     f"Depois de reiniciar: {localized(effect['After reboot'])}."))
            if linger_on:
                say(text("Lingering is already enabled for this account and will stay on.",
                         "O lingering já está ativado nesta conta e vai continuar ativado."))
            else:
                say(text("Automatic startup is off. Lingering is off.",
                         "O início automático está desligado. O lingering está desligado."))
        else:
            say(text(f"State directory: {recommended_home}.",
                     f"Diretório de dados: {recommended_home}."))
            say(text("Start at sign-in is off. Customize to turn it on.",
                     "O início no login está desligado. Personalize para ligá-lo."))
        actions = {"customize": "customize", "cancel": "cancel"}
        if recommended_error:
            say(f"{recommended_error}.")
            say(text("The recommended configuration is not available. Press Enter to customize.",
                     "A configuração recomendada não está disponível. Pressione Enter para personalizar."))
            selected = menu("Customize", actions)
        else:
            actions = {"install": "install", **actions}
            say(text("Install with the recommended configuration, Customize, or Cancel.",
                     "Instalar com a configuração recomendada, Personalizar ou Cancelar."))
            say(text("Press Enter to install with the recommended configuration.",
                     "Pressione Enter para instalar com a configuração recomendada."))
            selected = menu("Install", actions)
        if selected == "install":
            home, projects, profile = recommended_home, recommended_projects, "standalone"
            start, login, linger = True, False, False
            try:
                port = ensure_port(4096, previous=None, target=target, guided=True)
            except DiagnosticError as error:
                say(text(f"{error} The other recommended choices stay in place.",
                         f"{error} As outras escolhas recomendadas permanecem."))
                port = choose_port("4096", previous=None, target=target)
        else:
            home = choose_path(
                text("Private state directory", "Diretório privado de dados"), default_home,
                lambda value: new_state_path(account, value, None if linux else root),
                guided=True, flag="-StateDirectory" if windows else "--home")
            projects = choose_path(
                text("Projects directory (must be named Projects)",
                     "Diretório de projetos (precisa se chamar Projects)"), account / "Projects",
                lambda value: projects_path(value, home, root, destination=True),
                guided=True, flag="-Projects" if windows else "--projects")
            if linux:
                profile = choose_profile()
            else:
                profile = "standalone"
            port = choose_port("4096", previous=previous, target=target)
            if linux:
                say(text("Automatic startup also starts the service now.",
                         "O início automático também inicia o serviço agora."))
                say(text("With lingering off, the service may stop after your last login ends and does not start at boot.",
                         "Com o lingering desligado, o serviço pode parar quando o último login terminar e não inicia ao ligar."))
                say(text("With lingering on, it keeps running after the last login. "
                         "With automatic startup as well, it starts at boot.",
                         "Com o lingering ligado, ele continua depois do último login. "
                         "Com o início automático também, ele inicia ao ligar."))
                login = yes_no(text("Start automatically when you log in? This also starts the service now",
                                    "Iniciar automaticamente quando você entrar? Isso também inicia o serviço agora"), False)
                if linger_on:
                    say(text("Lingering is already enabled and will stay on.",
                             "O lingering já está ativado e vai continuar ativado."))
                    linger = False
                else:
                    linger = yes_no(text("Keep running after your last login ends",
                                         "Continuar em execução depois que o último login terminar"), False)
                start = True if login else yes_no(text("Start the service now", "Iniciar o serviço agora"), True)
            else:
                login = yes_no(text("Start automatically at sign-in", "Iniciar automaticamente no login"), False)
                start = yes_no(text("Start the service now", "Iniciar o serviço agora"), True)
                linger = False
            say(text("Review the choices before installing.",
                     "Revise as escolhas antes de instalar."))
            say(installation_paths(home, projects))
            say(install_service(
                starts=start, login=login, linger=(linger or linger_on) if linux else None))
            say(text("Press Enter to install with these choices.",
                     "Pressione Enter para instalar com estas escolhas."))
            menu("Install", {"install": "install", "cancel": "cancel"})
    if profile not in ("standalone", "docker") or (profile == "docker" and not linux):
        raise DiagnosticError("Select standalone. The Docker profile is available through this installer on Linux only")
    if guided and previous is None and not isinstance(port, int):
        port = choose_port(port, previous=previous, target=target)
    else:
        port = ensure_port(port, previous=previous, target=target, guided=guided and previous is None)
    if args.defer_start and linux and (args.enable or args.start):
        raise DiagnosticError("Choose either deferred start or --start/--enable")
    # The port can be taken after this probe. The packaged installer checks again.
    result = ["--home", str(home), "--projects", str(projects), "--port", str(port), "--guided-record", token]
    if profile == "standalone":
        require_no_mcp_state(home)
    if linux:
        result.extend(("--profile", profile))
        if profile == "docker":
            try:
                _, endpoint, engine = resolve_engine(args, previous or {})
            except DiagnosticError as error:
                eligible = previous is None
                if eligible:
                    try:
                        require_no_mcp_state(home)
                    except DiagnosticError:
                        eligible = False
                if not (guided and eligible):
                    raise
                say(f"{error}")
                say(text(
                    "Docker is unavailable. The other choices can still install without Docker.",
                    "O Docker está indisponível. As outras escolhas ainda podem instalar sem Docker."))
                if not yes_no(text("Continue without Docker", "Continuar sem Docker"), True):
                    raise
                profile = "standalone"
                result[result.index("--profile") + 1] = profile
                say(text("Profile: standalone.", "Perfil: standalone."))
            else:
                if previous and previous.get("dockerHost") not in (None, endpoint):
                    raise DiagnosticError("The selected endpoint differs from the recorded Docker endpoint")
                result.extend(("--docker-host", endpoint, "--docker-engine", engine))
        elif any((args.docker_context, args.docker_host, args.docker_engine)):
            raise DiagnosticError("Docker endpoint and identity options require the Docker profile")
        result.extend(flag for enabled, flag in ((start, "--start"), (login, "--enable"), (linger, "--linger")) if enabled)

    else:
        result.extend(flag for enabled, flag in ((login, "--login"), (not start, "--defer-start")) if enabled)
    if previous is None:
        log.identify(version)
    service_login = bool(login)
    service_linger = (linger or linger_state == "yes") if linux else None
    preserve_startup = False
    if previous is not None and linux:
        # Reexecution does not pass --enable or --linger. Those flags would
        # describe a new policy and would also skip the start prompt.
        boot = query(["systemctl", "--user", "show", UNIT, "-p", "UnitFileState", "--value"],
                     "Open a login session with a working systemd user manager")
        if boot in ("", "disabled", "enabled") and linger_state in ("yes", "no"):
            service_login = boot == "enabled"
            service_linger = linger_state == "yes"
        else:
            preserve_startup = True
    elif previous is not None:
        recorded_login = previous.get("login")
        if isinstance(recorded_login, bool):
            service_login = recorded_login
        else:
            preserve_startup = True
    log.account_effect(
        home, projects, PRESERVED_INSTALL, REMOVED_INSTALL,
        install_service(
            starts=start, login=service_login, linger=service_linger, preserve_startup=preserve_startup),
        profile=profile, port=port)
    if previous is not None:
        log.emit("INFO", text(
            "Reusing the recorded installation settings.",
            "Reutilizando os ajustes de instalação registrados."))
    return result
