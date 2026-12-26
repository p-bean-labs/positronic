#!/usr/bin/env python3
"""Exercise native bootstrap preflight and the Windows console handoff."""
from contextlib import redirect_stderr
import base64
import io
import json
import os
import re
import zlib
import shutil
import socket
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import positronic_native_bootstrap
import positronic_native_guided
from positronic_native_diagnostics import DiagnosticError, Diagnostics


class Terminal(io.StringIO):
    def isatty(self):
        return True


class InstallationPaths(unittest.TestCase):
    release = dict(repository="p-bean-labs/positronic", tag="v0.1.1", version="0.1.1", commit="a" * 40)
    package = dict(name="native.tar.gz", inventorySha256="b" * 64, sha256="c" * 64)

    def setUp(self):
        self.account = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(patch.dict(os.environ, HOME=str(self.account), USERPROFILE=str(self.account)))
        self.real_host = positronic_native_guided.host_preflight
        self.host = self.enterContext(patch.object(
            positronic_native_guided, "host_preflight", return_value=("inactive", "no")))
        if os.name == "posix":
            self.enterContext(patch.object(os, "geteuid", return_value=1000))
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            self.port = str(probe.getsockname()[1])

    def preflight(self, options, answers="", target="linux-x86_64"):
        with redirect_stderr(Terminal()) as console, patch.object(sys, "stdin", Terminal(answers)):
            log = Diagnostics("Install", target, persist=False)
            result = positronic_native_guided.preflight(
                target, self.release["version"], self.release["commit"], self.package, options, log)
        parsed = {}
        index = 0
        while index < len(result):
            flag = result[index]
            if index + 1 < len(result) and not str(result[index + 1]).startswith("--"):
                parsed[flag] = result[index + 1]
                index += 2
            else:
                parsed[flag] = flag
                index += 1
        return parsed, console.getvalue()

    def test_linux_modes_use_the_same_defaults(self):
        guided, console = self.preflight([], "\n")
        unattended, output = self.preflight(["--port", self.port, "--defer-start"])
        for args in (guided, unattended):
            self.assertEqual(args["--home"], str(self.account / ".positronic"))
            self.assertEqual(args["--projects"], str(self.account))
        destination = self.account / "Projects"
        self.assertEqual(guided["--port"], "4096")
        self.assertIn("--start", guided.values())
        self.assertNotIn("--enable", guided.values())
        self.assertNotIn("--linger", guided.values())
        self.assertEqual(console.count("Choice [Install]:"), 1)
        self.assertIn("Press Enter to install with the recommended configuration.", console)
        self.assertIn("/connect", console)
        self.assertIn(f"Projects directory: {destination}.", console)
        self.assertIn(f"Projects directory: {destination}.", output)
        self.assertIn("The service will start after installation.", console)
        self.assertIn("Automatic startup is off. Lingering is off.", console)
        self.assertNotIn("Private state directory", console)

    @unittest.skipUnless(os.name == "posix", "Linux account behavior")
    def test_already_lingering_does_not_ask_for_it_again(self):
        self.host.return_value = ("inactive", "yes")
        args, console = self.preflight([], "\n")
        self.assertNotIn("Enable lingering", console)
        self.assertNotIn("Private state directory", console)
        self.assertIn("Lingering is already enabled for this account and will stay on.", console)
        self.assertNotIn("--enable", args.values())
        self.assertNotIn("--linger", args.values())
        self.assertIn("Lingering will be enabled", console)

    @unittest.skipUnless(os.name == "posix", "Linux account behavior")
    def test_root_has_an_actionable_refusal_before_host_checks(self):
        with patch.object(os, "geteuid", return_value=0), redirect_stderr(io.StringIO()) as output:
            log = Diagnostics("Install", "linux-x86_64", persist=False, compact=True, show_opening=False)
            with self.assertRaises(DiagnosticError) as refusal:
                self.preflight(["--defer-start"])
            self.assertEqual(log.fail(refusal.exception), 1)
        self.host.assert_not_called()
        self.assertIn("Sign in with your regular account", output.getvalue())
        self.assertIn("without sudo", output.getvalue())
        self.assertIn("No deployment changes were applied", output.getvalue())

    def test_download_progress_is_written_before_opening_the_url(self):
        target = "linux-x86_64"
        args = types.SimpleNamespace(describe=False, verify_only=False, archive=None)
        with redirect_stderr(io.StringIO()) as output:
            log = Diagnostics("Install", target, persist=False, compact=True, show_opening=False)

            def fail_download(_url, *, timeout):
                self.assertEqual(timeout, 60)
                self.assertIn("Download: Downloading Positronic.", output.getvalue())
                self.assertNotIn(self.package["sha256"], output.getvalue())
                raise TimeoutError

            with patch.object(positronic_native_bootstrap, "urlopen", side_effect=fail_download):
                with self.assertRaises(DiagnosticError) as refusal:
                    positronic_native_bootstrap.run_bootstrap(
                        args, ["--", "--port", self.port, "--defer-start"], "install", self.release,
                        {target: self.package}, target, log)
                self.assertEqual(log.fail(refusal.exception), 1)
        text = output.getvalue()
        self.assertIn("Network is unavailable", text)
        self.assertIn("supply a verified local copy with --archive", text)
        self.assertIn(f"sha256sum {self.package['name']}", text)
        self.assertIn(f"sh install --archive {self.package['name']}", text)
        self.assertIn("No deployment changes were applied", text)

    def test_download_write_error_is_not_reported_as_a_network_failure(self):
        target = "linux-x86_64"
        args = types.SimpleNamespace(describe=False, verify_only=False, archive=None)
        with redirect_stderr(io.StringIO()) as output:
            log = Diagnostics("Install", target, persist=False, compact=True, show_opening=False)
            with patch.object(positronic_native_bootstrap, "urlopen", side_effect=OSError(28, "No space left on device")):
                with self.assertRaises(OSError):
                    positronic_native_bootstrap.run_bootstrap(
                        args, ["--", "--port", self.port, "--defer-start"], "install", self.release,
                        {target: self.package}, target, log)
            self.assertEqual(log.fail(OSError(28, "No space left on device")), 1)
        text = output.getvalue()
        self.assertIn("Free space in the temporary directory", text)
        self.assertNotIn("Network is unavailable", text)
        self.assertIn("No space left on device", text)
        present = self.account / "local-package.tar.gz"
        present.write_bytes(b"package")
        local = types.SimpleNamespace(describe=False, verify_only=False, archive=present)
        with redirect_stderr(io.StringIO()) as output:
            log = Diagnostics("Install", target, persist=False, compact=True, show_opening=False)
            with patch.object(positronic_native_bootstrap.shutil, "copyfile", side_effect=OSError(28, "No space left on device")):
                with self.assertRaises(OSError):
                    positronic_native_bootstrap.run_bootstrap(
                        local, ["--", "--port", self.port, "--defer-start"], "install", self.release,
                        {target: self.package}, target, log)
            self.assertEqual(log.fail(OSError(28, "No space left on device")), 1)
        copied = output.getvalue()
        self.assertIn("Free space in the temporary directory", copied)
        self.assertNotIn("Network is unavailable", copied)

    @unittest.skipUnless(os.name == "posix", "POSIX fresh state can be an existing private directory")
    def test_guided_retries_and_flags_take_the_parent(self):
        default = self.account / ".positronic"
        default.mkdir(mode=0o700)
        (default / "history").write_text("existing data")
        parent = self.account / "data"
        parent.mkdir()
        chosen = self.account / ".agent"
        destination = parent / "Projects"
        guided, output = self.preflight(
            [], "customize\n"
            f"\n{chosen}\n{parent}\n{parent / 'missing/Projects'}\n{destination}\n"
            f"\n{self.port}\n\n\nno\n\n")
        flags, _ = self.preflight(["--home", str(chosen), "--projects", str(parent), "--port", self.port])
        for args in (guided, flags):
            self.assertEqual(args["--home"], str(chosen))
            self.assertEqual(args["--projects"], str(parent))
        for message in ("already contains data", "must be named Projects", "existing, accessible parent",
                        f"Projects directory: {destination}."):
            self.assertIn(message, output)
        self.assertFalse(destination.exists())
        self.assertFalse(chosen.exists())
        self.assertEqual((default / "history").read_text(), "existing data")

    @unittest.skipUnless(os.name == "posix", "POSIX permissions and symlinks")
    def test_unsafe_default_stops_before_download(self):
        default = self.account / ".positronic"
        target = "linux-x86_64"
        args = types.SimpleNamespace(describe=False, verify_only=False, archive=None)

        def refused(message):
            with redirect_stderr(io.StringIO()) as output, patch.object(positronic_native_bootstrap, "urlopen") as download:
                log = Diagnostics("Install", target, persist=False)
                with self.assertRaisesRegex(DiagnosticError, message + r".*Set --home"):
                    positronic_native_bootstrap.run_bootstrap(
                        args, ["--", "--port", self.port], "install", self.release, {target: self.package}, target, log)
            download.assert_not_called()
            self.assertNotIn("[Download]", output.getvalue())
            self.assertFalse((self.account / ".config").exists())
            self.assertFalse((self.account / ".local").exists())

        default.symlink_to(self.account / "missing")
        refused("link or redirects")
        self.assertTrue(default.is_symlink())
        default.unlink()
        default.mkdir(mode=0o755)
        default.chmod(0o755)
        refused("mode 0700")
        default.chmod(0o700)
        (default / "history").touch()
        refused("already contains data")

    def test_reexecution_uses_the_recorded_paths_with_preserved_data(self):
        home = self.account / ".positronic-new"
        home.mkdir(mode=0o700)
        parent = self.account / "data"
        parent.mkdir()
        history = home / "history"
        history.write_text("recorded data")
        config = self.account / ".config/positronic"
        config.mkdir(parents=True)
        record = config / "native.json"
        record.write_text(json.dumps(dict(version=self.release["version"], commit=self.release["commit"],
                                          home=str(home), projects=str(parent), port=int(self.port),
                                          profile="standalone")))
        record.chmod(0o600)
        with patch.object(positronic_native_guided, "query", return_value="disabled"):
            for name in ("native.json", "native-removed.json"):
                with self.subTest(record=name):
                    args, console = self.preflight(["--defer-start"])
                    self.assertEqual(args["--home"], str(home))
                    self.assertEqual(args["--projects"], str(parent))
                    self.assertTrue(args["--guided-record"].startswith(name + ":"))
                    self.assertIn(f"Projects directory: {parent / 'Projects'}.", console)
                    self.assertFalse((self.account / ".positronic").exists())
                    self.assertEqual(history.read_text(), "recorded data")
                if name == "native.json":
                    record.rename(config / "native-removed.json")

    def test_guided_port_retry_keeps_the_other_choices(self):
        with socket.socket() as busy:
            busy.bind(("127.0.0.1", 0))
            occupied = str(busy.getsockname()[1])
            answers = "customize\n\n\n\n80\n" + occupied + "\n" + self.port + "\n\n\n\n\n"
            args, console = self.preflight([], answers)
        self.assertEqual(args["--home"], str(self.account / ".positronic"))
        self.assertEqual(args["--projects"], str(self.account))
        self.assertEqual(args["--port"], self.port)
        self.assertIn("between 1024 and 65535", console)
        self.assertIn(f"Loopback port {occupied} is unavailable", console)
        self.assertLess(console.index("Private state directory"), console.index("between 1024 and 65535"))

    def test_recommended_port_retry_keeps_the_recommended_paths(self):
        with socket.socket() as busy:
            busy.bind(("127.0.0.1", 4096))
            args, console = self.preflight([], "\n" + self.port + "\n")
        self.assertEqual(args["--home"], str(self.account / ".positronic"))
        self.assertEqual(args["--projects"], str(self.account))
        self.assertEqual(args["--port"], self.port)
        self.assertIn("The other recommended choices stay in place.", console)
        self.assertNotIn("Private state directory", console)

    def test_local_package_and_integrity_are_distinct(self):
        target = "linux-x86_64"
        spaced = self.account / "local copy.tar.gz"
        missing = types.SimpleNamespace(describe=False, verify_only=False, archive=spaced)
        flags = ["--", "--port", self.port, "--defer-start"]
        with redirect_stderr(io.StringIO()) as output:
            log = Diagnostics("Install", target, persist=False, compact=True, show_opening=False)
            with self.assertRaises(DiagnosticError) as refusal:
                positronic_native_bootstrap.run_bootstrap(
                    missing, flags, "install", self.release, {target: self.package}, target, log)
            self.assertEqual(log.fail(refusal.exception), 1)
        self.assertIn("was not found", output.getvalue())
        self.assertIn("sh install --archive " + __import__("shlex").quote(str(spaced)), output.getvalue())
        self.assertNotIn("Network is unavailable", output.getvalue())
        spaced.write_bytes(b"not a package")
        bad = types.SimpleNamespace(describe=False, verify_only=False, archive=spaced)
        with redirect_stderr(io.StringIO()) as output:
            log = Diagnostics("Install", target, persist=False, compact=True, show_opening=False)
            with self.assertRaises(DiagnosticError) as refusal:
                positronic_native_bootstrap.run_bootstrap(
                    bad, flags, "install", self.release, {target: self.package}, target, log)
            self.assertEqual(log.fail(refusal.exception), 1)
        self.assertIn("failed the integrity check", output.getvalue())
        self.assertIn(self.package["sha256"], output.getvalue())
        self.assertIn("sha256sum " + __import__("shlex").quote(str(spaced)), output.getvalue())

    def test_missing_git_names_the_check_for_this_system(self):
        def which(name):
            return None if name == "git" else "/usr/bin/" + name
        with patch.object(positronic_native_guided.shutil, "which", side_effect=which):
            with self.assertRaises(DiagnosticError) as refusal:
                self.real_host("linux-x86_64")
        self.assertIn("git --version", str(refusal.exception))

    def test_language_progress_and_plain_text(self):
        from positronic_native_diagnostics import preferred_language, text
        saved = os.environ.pop("POSITRONIC_LANGUAGE", None)
        try:
            with patch.dict(os.environ, {"LC_ALL": "pt_BR.UTF-8", "LC_MESSAGES": "en_US.UTF-8", "LANG": "en_US.UTF-8"}):
                self.assertEqual(preferred_language(), "pt")
            with patch.dict(os.environ, {"LC_ALL": "", "LC_MESSAGES": "pt-BR", "LANG": ""}):
                self.assertEqual(preferred_language(), "pt")
            with patch.dict(os.environ, {"LC_ALL": "", "LC_MESSAGES": "", "LANG": "fr_FR.UTF-8"}):
                self.assertEqual(preferred_language(), "en")
            with patch.dict(os.environ, {"LC_ALL": "", "LC_MESSAGES": "", "LANG": ""}):
                self.assertEqual(preferred_language(), "en")
        finally:
            if saved is not None:
                os.environ["POSITRONIC_LANGUAGE"] = saved
        with patch.dict(os.environ, {"POSITRONIC_LANGUAGE": "pt", "NO_COLOR": "1", "TERM": "dumb"}):
            with redirect_stderr(Terminal()) as output:
                log = Diagnostics("Install", "linux-x86_64", persist=False, compact=True, show_opening=False)
                log.install_result("0.1.1", "/dados", "/projetos", running=True, login=False, linger=False)
                log.begin("Download", "waiting", compact_message=text(
                    "Downloading Positronic.", "Baixando o Positronic."))
            shown = output.getvalue()
        self.assertIn("O Positronic 0.1.1 está pronto", shown)
        self.assertIn("Baixando o Positronic.", shown)
        self.assertNotIn("\x1b[", shown)
        self.assertNotIn("\r", shown)
        guided, console = self.preflight([], "\n")
        self.assertIn("Choice [Install]:", console)
        self.assertEqual(guided["--home"], str(self.account / ".positronic"))
        with patch.dict(os.environ, {"POSITRONIC_LANGUAGE": "pt", "NO_COLOR": "1", "TERM": "dumb"}):
            portuguese, shown = self.preflight([], "\n")
        self.assertIn("Escolha [Instalar]:", shown)
        self.assertIn("Pressione Enter para instalar com a configuração recomendada.", shown)
        self.assertIn("Depois que o último login terminar: Pode parar quando o último login terminar.", shown)
        self.assertIn("Depois de reiniciar: Inicie manualmente.", shown)
        self.assertNotIn("May stop after your last login ends", shown)
        self.assertNotIn("\x1b[", shown)
        self.assertEqual(portuguese["--home"], str(self.account / ".positronic"))
        with patch.dict(os.environ, {"POSITRONIC_LANGUAGE": "pt", "NO_COLOR": "1", "TERM": "dumb"}):
            with redirect_stderr(io.StringIO()) as output:
                log = Diagnostics("Install", "linux-x86_64", persist=False, compact=True, show_opening=False)
                self.assertEqual(log.fail(KeyboardInterrupt()), 130)
        cancelled = output.getvalue()
        self.assertIn("Operação interrompida.", cancelled)
        self.assertIn("Nenhuma alteração foi aplicada na instalação.", cancelled)
        self.assertIn("Execute o instalador de novo quando quiser continuar.", cancelled)
        self.assertIn("Cancelado:", cancelled)
        self.assertNotIn("Correct the reported issue", cancelled)
        with patch.dict(os.environ, {"POSITRONIC_LANGUAGE": "pt", "NO_COLOR": "1", "TERM": "dumb"}):
            with redirect_stderr(Terminal()) as console, patch.object(sys, "stdin", Terminal("nope\ncancelar\n")):
                log = Diagnostics("Install", "linux-x86_64", persist=False)
                with self.assertRaises(KeyboardInterrupt):
                    positronic_native_guided.preflight(
                        "linux-x86_64", self.release["version"], self.release["commit"], self.package, [], log)
        self.assertIn("Digite Instalar, Personalizar, Cancelar.", console.getvalue())

    def test_profile_accepts_either_letter_case(self):
        answers = "customize\n\n\nDock\nStandalone\n" + self.port + "\nno\nno\nno\n\n"
        args, console = self.preflight([], answers)
        self.assertEqual(args["--profile"], "standalone")
        self.assertIn("Enter standalone or docker.", console)
        self.assertNotIn("--start", args.values())

    def test_download_progress_uses_length_without_cursor_motion(self):
        target = "linux-x86_64"
        body = bytearray(b"x" * (128 * 1024))

        class Response:
            headers = {"Content-Length": str(len(body))}

            def read(self, size):
                nonlocal body
                chunk = bytes(body[:size])
                del body[:size]
                return chunk

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        clock = {"now": 0.0}

        def monotonic():
            clock["now"] += 3
            return clock["now"]

        with redirect_stderr(io.StringIO()) as output, patch.object(
                positronic_native_bootstrap.time, "monotonic", monotonic):
            log = Diagnostics("Install", target, persist=False, compact=True, show_opening=False)
            log.begin("Download", "waiting", compact_message="Downloading Positronic.")
            with patch.object(positronic_native_bootstrap, "urlopen", return_value=Response()):
                positronic_native_bootstrap.download_archive("https://example.invalid/pkg",
                                                             self.account / "pkg.bin", log, 60)
        text = output.getvalue()
        self.assertIn("Download: Downloading Positronic.", text)
        self.assertLess(text.index("Download:"), text.index("bytes"))
        self.assertIn("131072 bytes (100%).", text)
        self.assertNotIn("\r", text)
        self.assertNotIn("\x1b[", text)

    def test_generated_asset_keeps_both_languages(self):
        import importlib.util
        scripts = Path(__file__).parents[1] / "scripts"
        spec = importlib.util.spec_from_file_location("native_release", scripts / "positronic-native-release.py")
        native_release = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(native_release)
        assets = []
        for target in ("linux-x86_64", "macos-arm64", "windows-x64"):
            assets.append({"target": target, "name": f"{target}.bin", "sha256": "a" * 64,
                           "inventorySha256": "b" * 64})
        with tempfile.TemporaryDirectory() as directory:
            native_release.add_bootstraps(Path(directory), {
                "repository": "p-bean-labs/positronic", "workflow": "native", "ref": "refs/heads/main",
                "tag": "v0.1.1", "version": "0.1.1", "commit": "a" * 40, "assets": assets})
            install = (Path(directory) / "install").read_text(encoding="utf-8")
            powershell = (Path(directory) / "install.ps1").read_text(encoding="utf-8")
        self.assertIn("é necessário", install)
        self.assertIn("Verificando o que seu computador precisa", install)
        self.assertIn("é necessário", powershell)
        encoded = re.search(r"base64\.b64decode\('([^']+)'\)", powershell).group(1)
        decoded = zlib.decompress(base64.b64decode(encoded)).decode()
        self.assertIn("Baixando o Positronic", decoded)
        self.assertIn("Verificando e extraindo o pacote", decoded)
        for name in ("positronic-native-install.py", "positronic-native-portable.py"):
            packaged = (scripts / name).read_text(encoding="utf-8")
            self.assertIn("Verificando se o Positronic está pronto", packaged)
        for shell in ("bash", "zsh"):
            if not shutil.which(shell):
                continue
            completed = subprocess.check_output(
                [shell, "-c", "case pt_BR.UTF-8 in pt*) printf '%s' 'necessário';; esac"], text=True)
            self.assertEqual(completed, "necessário")

    def test_cancel_and_end_of_input_stop_before_download(self):
        target = "linux-x86_64"
        namespace = types.SimpleNamespace(describe=False, verify_only=False, archive=None)
        for answers in ("cancel\n", ""):
            with self.subTest(answers=answers):
                with redirect_stderr(Terminal()), patch.object(sys, "stdin", Terminal(answers)):
                    log = Diagnostics("Install", target, persist=False, compact=True, show_opening=False)
                    with patch.object(positronic_native_bootstrap, "urlopen") as download:
                        with self.assertRaises(KeyboardInterrupt) as refusal:
                            positronic_native_bootstrap.run_bootstrap(
                                namespace, [], "install", self.release, {target: self.package}, target, log)
                self.assertEqual(log.fail(refusal.exception), 130)
                download.assert_not_called()
                self.assertFalse((self.account / ".positronic").exists())
                self.assertFalse((self.account / ".config").exists())

    def test_portable_defaults_keep_the_portable_state_location(self):
        for target in ("macos-arm64", "windows-x64"):
            with self.subTest(target=target):
                args, console = self.preflight(["--port", self.port], target=target)
                self.assertEqual(args["--home"], str(self.account / ".positronic-native/state"))
                self.assertEqual(args["--projects"], str(self.account))
                self.assertIn(f"Projects directory: {self.account / 'Projects'}.", console)


class ConsolePackagedEntry(unittest.TestCase):
    def test_payload_module_status_and_restoration(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "positronic_native_marker.py").write_text("VALUE = 2\n", encoding="utf-8")
            (root / "tool.py").write_text(
                "import sys\nimport positronic_native_marker\n"
                "sys.exit(positronic_native_marker.VALUE)\n",
                encoding="utf-8")
            fake = types.ModuleType("positronic_native_marker")
            fake.VALUE = 9
            sys.modules["positronic_native_marker"] = fake
            diagnostics = sys.modules["positronic_native_diagnostics"]
            try:
                status = positronic_native_bootstrap.run_packaged_console([root / "tool.py"], [])
                self.assertEqual(status, 2)
                self.assertIs(sys.modules["positronic_native_marker"], fake)
                self.assertIs(sys.modules["positronic_native_diagnostics"], diagnostics)
                self.assertIs(DiagnosticError, diagnostics.DiagnosticError)
            finally:
                sys.modules.pop("positronic_native_marker", None)

    def test_success_and_text_exit(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            done = root / "done.py"
            done.write_text("VALUE = 'finished'\n", encoding="utf-8")
            self.assertEqual(positronic_native_bootstrap.run_packaged_console([done], ["uninstall"]), 0)
            message = root / "message.py"
            message.write_text("import sys\nsys.exit('packaged operation failed')\n", encoding="utf-8")
            with redirect_stderr(io.StringIO()) as captured:
                status = positronic_native_bootstrap.run_packaged_console([message], [])
            self.assertEqual(status, 1)
            self.assertIn("packaged operation failed", captured.getvalue())


if __name__ == "__main__":
    unittest.main()
