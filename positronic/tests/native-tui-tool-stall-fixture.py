#!/usr/bin/env python3
"""One native TUI turn whose local tool never returns, then a permission answered on screen.

Two phases in one disposable HOME with a fake LLM:

  1. A `bash` call that never returns inside the settlement ceiling. The next
     prompt is admitted as a steer while the tool is running. The ceiling
     settles the tool durably and the pending input is promoted at the next
     provider-turn boundary.
  2. A `read` of a path outside the session directory. The V2 permission
     screen appears and the operator confirms "Allow once"; the read
     concludes, the next prompt is admitted, and the reopened session shows
     the tool part.

The settlement ceiling is the fixture-only override of the production
two-minute ceiling. The fake LLM and the disposable HOME bound the limits of
this qualification.
"""
import importlib.util
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("chat", ROOT / "positronic/tests/native-tui-chat-fixture.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)

PROMPT_STALL = "fixture prompt: run the command that never ends"
PROMPT_AFTER_STALL = "fixture prompt: status after the stalled command"
PROMPT_PERMISSION = "fixture prompt: read the external note"
PROMPT_AFTER_PERMISSION = "fixture prompt: status after the granted read"
EXTERNAL_NOTE = "external-note.md"
SETTLEMENT_MS = os.environ.get("FIXTURE_SETTLEMENT_MS", "15000")
SKIP_STALL = os.environ.get("FIXTURE_SKIP_STALL") == "1"
USAGE = {"prompt_tokens": 40, "completion_tokens": 7, "total_tokens": 47}
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def plain(data):
    return ANSI.sub("", data.decode("utf-8", "replace"))


def tool_scenario(name, tool, arguments, following):
    return {
        "name": name,
        "kind": "tool",
        "tool": tool,
        "arguments": arguments,
        "following": following,
        "gate": chat.threading.Event(),
        "gate_timeout": False,
    }


def text_scenario(name):
    text = f"idle-{name}-{chat.RUN}"
    scenario = {
        "name": name,
        "kind": "stream",
        "text": text,
        "first": len(text),
        "gate": chat.threading.Event(),
        "gate_timeout": False,
    }
    # The base fixture holds the remainder of the stream until the gate opens;
    # this fixture does not exercise a partial stream, so it opens at once.
    scenario["gate"].set()
    return scenario


def main():
    parser = chat.argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", type=Path, required=True)
    args = parser.parse_args()
    release = args.release.resolve(strict=True)
    root = Path(tempfile.mkdtemp(prefix="positronic-native-tui-stall-"))
    print(f"Fixture evidence: {root}", file=sys.stderr, flush=True)
    home, project = root / "home", root / "project"
    home.mkdir(mode=0o700)
    project.mkdir()
    # Outside the session directory, so the read asks for external_directory.
    (root / EXTERNAL_NOTE).write_text("external note body\n")
    port, proxy_port, llm_port = chat.free_port(), chat.free_port(), chat.free_port()
    password = os.urandom(24).hex()
    (root / "password").write_text(password)
    (root / "password").chmod(0o600)
    config_file = root / "opencode.json"
    config_file.write_text(json.dumps({
        "formatter": False,
        "lsp": False,
        "model": "alpha/alpha-model",
        "permission": {"read": "allow", "edit": "allow", "bash": "allow", "external_directory": "ask"},
        "provider": {
            "alpha": chat.model_config("Alpha", "alpha-model", f"http://127.0.0.1:{llm_port}/alpha/v1"),
        },
    }))
    config_directory = home / "runtime/config/opencode"
    config_directory.mkdir(parents=True)
    (config_directory / "opencode.json").write_text(config_file.read_text())
    binary = release / "opencode"
    build = json.loads((release / "build.json").read_text())
    config = root / "native.json"
    config.write_text(json.dumps({
        "profile": "standalone",
        "home": str(home),
        "projects": str(root),
        "binary": str(binary),
        "release": str(release),
        "sha256": chat.hashlib.sha256(binary.read_bytes()).hexdigest(),
        "passwordFile": str(root / "password"),
        "opencodeConfig": str(config_file),
        "cli": str(binary),
        "port": port,
        "version": build.get("version", "0.1.0"),
    }))
    config.chmod(0o600)
    tui_config = root / "tui-native.json"
    tui_config.write_text(json.dumps({**json.loads(config.read_text()), "port": proxy_port}))
    tui_config.chmod(0o600)
    installer_spec = importlib.util.spec_from_file_location(
        "installer", ROOT / "positronic/scripts/positronic-native-install.py"
    )
    installer = importlib.util.module_from_spec(installer_spec)
    installer_spec.loader.exec_module(installer)
    launcher = root / "positronic"
    launcher.write_text(installer.render_launcher(f"{sys.executable} {release / 'positronic-serve-native.py'} {tui_config}"))
    launcher.chmod(0o700)
    environment = {key: os.environ[key] for key in ["PATH", "LANG"] if key in os.environ}
    environment.update(
        HOME=str(root),
        POSITRONIC_HOME=str(home),
        POSITRONIC_PROJECTS=str(root),
        OPENCODE_CONFIG=str(config_file),
        OPENCODE_DISABLE_MODELS_FETCH="true",
        OPENCODE_DISABLE_AUTOUPDATE="true",
        TERM="xterm-256color",
        EXPERIMENTAL_POSITRONIC="true",
        # The fixture owns the settlement ceiling so the stalled tool fails
        # durably in seconds. Production keeps the two-minute ceiling.
        POSITRONIC_FIXTURE_TOOL_SETTLEMENT_TIMEOUT_MS=SETTLEMENT_MS,
        FIXTURE_ALPHA_KEY="test-alpha-key",
    )

    class ToolLlm(chat.Llm):
        def do_POST(self):
            if self.path != "/alpha/v1/chat/completions":
                return super().do_POST()
            body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
            record = {"path": self.path, "body": json.loads(body), "scenario": None}
            with chat.Llm.lock:
                scenario = chat.Llm.next_scenario
                chat.Llm.next_scenario = None
                chat.Llm.calls.append(record)
            if scenario is None:
                self.send_error(409)
                return
            record["scenario"] = scenario["name"]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()

            def write_event(delta, finish=None, usage=None):
                chunk = {"id": "chatcmpl-fixture", "object": "chat.completion.chunk", "choices": [{"delta": delta}]}
                if finish:
                    chunk["choices"][0]["finish_reason"] = finish
                if usage:
                    chunk["usage"] = usage
                self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
                self.wfile.flush()

            if scenario["kind"] == "tool":
                # The continuation of a settled tool call asks the provider again.
                with chat.Llm.lock:
                    chat.Llm.next_scenario = scenario["following"]
                write_event({"role": "assistant"})
                write_event({"role": "assistant", "tool_calls": [{
                    "index": 0,
                    "id": f"call_{scenario['tool']}_fixture",
                    "type": "function",
                    "function": {"name": scenario["tool"], "arguments": ""},
                }]})
                write_event({"tool_calls": [{"index": 0, "function": {"arguments": scenario["arguments"]}}]})
                write_event({}, "tool-calls")
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
                return
            text = scenario["text"]
            write_event({"role": "assistant"})
            write_event({"content": text}, "stop", USAGE)
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()

    server = chat.http.server.ThreadingHTTPServer(("127.0.0.1", llm_port), ToolLlm)
    chat.threading.Thread(target=server.serve_forever, daemon=True).start()

    class Proxy(chat.http.server.BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            self.forward()

        def do_POST(self):
            self.forward()

        def forward(self):
            import http.client
            body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
            connection.request(
                self.command,
                self.path,
                body=body,
                headers={key: value for key, value in self.headers.items() if key.lower() not in ["host", "connection"]},
            )
            response = connection.getresponse()
            self.send_response(response.status)
            for key, value in response.getheaders():
                if key.lower() not in ["transfer-encoding", "connection"]:
                    self.send_header(key, value)
            self.end_headers()
            self.close_connection = True
            try:
                while True:
                    # read1 returns whatever arrived instead of waiting for a
                    # full buffer, so a small server-sent frame is forwarded at once.
                    chunk = response.read1(4096)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    self.wfile.flush()
            except (ConnectionResetError, BrokenPipeError):
                pass
            connection.close()

    proxy = chat.http.server.ThreadingHTTPServer(("127.0.0.1", proxy_port), Proxy)
    chat.threading.Thread(target=proxy.serve_forever, daemon=True).start()
    authority_log = (root / "authority.log").open("w")
    authority = subprocess.Popen(
        [sys.executable, str(release / "positronic-serve-native.py"), str(config), "serve"],
        cwd=project,
        env=environment,
        stdout=authority_log,
        stderr=subprocess.STDOUT,
    )
    database = home / "runtime/data/opencode/opencode-positronic-oci.db"
    events = chat.Events(database)
    failures = []
    transcript = bytearray()
    reopened = bytearray()
    session_id = None
    child = None
    master = None
    sse_events = []

    def probe_event_stream():
        """Record when the server hands the permission event to a subscriber."""
        try:
            request = urllib.request.Request(
                f"http://127.0.0.1:{port}/global/event?directory={project}",
                headers=chat.auth_headers(password),
            )
            with urllib.request.urlopen(request, timeout=600) as response:
                for raw in response:
                    line = raw.decode("utf-8", "replace").strip()
                    if not line.startswith("data:"):
                        continue
                    payload = json.loads(line[len("data:"):].strip())
                    event = payload.get("payload", payload)
                    sse_events.append((round(time.monotonic(), 2), event.get("type")))
        except Exception as error:
            sse_events.append((round(time.monotonic(), 2), f"probe-error: {error}"))

    def check(condition, label):
        if not condition:
            failures.append(label)
            print(f"CHECK FAILED: {label}", file=sys.stderr, flush=True)

    def inputs_for(session):
        with sqlite3.connect(database) as connection:
            rows = connection.execute(
                "select delivery, prompt from session_input where session_id = ? order by admitted_seq",
                [session],
            ).fetchall()
        return [(row[0], json.loads(row[1]).get("text", "")) for row in rows]

    def assistant_messages(session):
        with sqlite3.connect(database) as connection:
            rows = connection.execute(
                "select data from session_message where session_id = ? and type = 'assistant'",
                [session],
            ).fetchall()
        return [json.loads(row[0]) for row in rows]

    def admitted_for(text):
        return events.wait(
            lambda items: next(
                (
                    event["properties"]
                    for event in items
                    if event["type"] == "session.next.prompt.admitted"
                    and event["properties"]["prompt"]["text"] == text
                ),
                None,
            ),
            timeout=30,
        )

    def healthy():
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            if authority.poll() is not None:
                raise AssertionError(f"authority exited {authority.returncode}")
            try:
                request = urllib.request.Request(
                    f"http://127.0.0.1:{port}/global/health",
                    headers=chat.auth_headers(password),
                )
                with urllib.request.urlopen(request, timeout=1) as response:
                    if response.status == 200:
                        return
            except OSError:
                time.sleep(0.2)
        raise AssertionError("authority did not become healthy")

    try:
        healthy()
        chat.threading.Thread(target=probe_event_stream, daemon=True).start()
        master, slave = chat.pty.openpty()
        chat.fcntl.ioctl(slave, chat.termios.TIOCSWINSZ, chat.struct.pack("HHHH", 40, 120, 0, 0))
        child = subprocess.Popen([str(launcher)], cwd=project, env=environment, stdin=slave, stdout=slave, stderr=slave)
        os.close(slave)
        if not chat.read_pty(master, transcript, time.monotonic() + 45, "Ask anything"):
            raise AssertionError(f"TUI did not render: {transcript[-2000:]!r}")
        if not chat.read_pty(master, transcript, time.monotonic() + 30, "Alpha"):
            raise AssertionError(f"Alpha model did not become available: {transcript[-2000:]!r}")

        after_stall_text = text_scenario("after-stall")
        after_permission_text = text_scenario("after-permission")
        after_granted_text = text_scenario("after-granted")

        # The drain can admit a steer while the tool is running, then promotes
        # it at the provider-turn boundary after the tool settles.
        with chat.Llm.lock:
            chat.Llm.next_scenario = tool_scenario(
                "stall",
                "bash",
                json.dumps({"command": "sleep 60", "timeout": 60000}),
                after_stall_text,
            )
        os.write(master, PROMPT_STALL.encode())
        chat.read_pty(master, transcript, time.monotonic() + 0.5)
        os.write(master, b"\r")
        called = events.wait(
            lambda items: next((event for event in items if event["type"] == "session.next.tool.called"), None),
            timeout=40,
        )
        check(called is not None, "the stalled tool was never called")
        admission = admitted_for(PROMPT_STALL)
        check(admission is not None, "the stall prompt was not admitted")
        if admission:
            session_id = admission["sessionID"]
        started_at = time.monotonic()
        os.write(master, PROMPT_AFTER_STALL.encode())
        chat.read_pty(master, transcript, time.monotonic() + 0.5)
        os.write(master, b"\r")
        chat.read_pty(master, transcript, time.monotonic() + 1)
        drawn_while_stalled = PROMPT_AFTER_STALL in plain(transcript)
        after_stall = admitted_for(PROMPT_AFTER_STALL)
        check(after_stall is not None, "the prompt after the stalled tool was never admitted")
        with sqlite3.connect(database) as connection:
            pending = connection.execute(
                "select delivery, promoted_seq from session_input where id = ? and session_id = ?",
                [after_stall["messageID"] if after_stall else None, session_id],
            ).fetchone()
        check(pending == ("steer", None), "the steer was not admitted and pending while the tool ran")
        failed = events.wait(
            lambda items: next((event for event in items if event["type"] == "session.next.tool.failed"), None),
            timeout=int(SETTLEMENT_MS) // 1000 + 30,
        )
        check(failed is not None, "the stalled tool did not fail durably")
        elapsed = round(time.monotonic() - started_at, 2)
        if failed:
            check(
                failed["properties"].get("error", {}).get("message") == "Tool execution timed out",
                "the stalled tool did not fail with the settlement ceiling message",
            )
        check(elapsed < 30, f"the settlement ceiling took {elapsed}s instead of the fixture ceiling")
        stalled_inputs = inputs_for(session_id)
        check(
            any(text == PROMPT_AFTER_STALL and delivery == "steer" for delivery, text in stalled_inputs),
            "no steer session_input row for the prompt after the stalled tool",
        )
        messages = assistant_messages(session_id)
        check(
            any(
                part.get("state", {}).get("error", {}).get("message") == "Tool execution timed out"
                for message in messages
                for part in message.get("content", [])
                if part.get("type") == "tool" and part.get("name") == "bash"
            ),
            "no durable tool timeout in the assistant message",
        )
        # The turn has to end before the next prompt, or the composer keeps the
        # text of the previous one and the next submit carries both.
        check(
            chat.read_pty(master, transcript, time.monotonic() + 40, after_stall_text["text"]),
            "the turn after the stalled tool did not finish",
        )

        with sqlite3.connect(database) as connection:
            promoted = connection.execute(
                "select promoted_seq from session_input where id = ?",
                [after_stall["messageID"] if after_stall else None],
            ).fetchone()
        check(promoted is not None and promoted[0] is not None, "the steer did not promote after settlement")

        # Phase 2: the V2 permission appears on screen and the operator
        # answers it, so the read concludes instead of timing out.
        with chat.Llm.lock:
            chat.Llm.next_scenario = tool_scenario(
                "permission",
                "read",
                json.dumps({"path": str(root / EXTERNAL_NOTE)}),
                after_permission_text,
            )
        permission_prompt_at = time.monotonic()
        os.write(master, PROMPT_PERMISSION.encode())
        chat.read_pty(master, transcript, time.monotonic() + 0.5)
        os.write(master, b"\r")
        screen = chat.read_pty(master, transcript, time.monotonic() + 30, "Permission required")
        check(screen, "the permission screen did not appear")
        check("Allow once" in plain(transcript), "the permission screen did not offer Allow once")
        screen_delay = round(time.monotonic() - permission_prompt_at, 2)
        permission_event_at = next((stamp for stamp, kind in sse_events if kind == "permission.v2.asked"), None)
        check(
            permission_event_at is not None,
            "the server never handed the permission event to a subscriber",
        )
        if permission_event_at is not None:
            event_delay = round(permission_event_at - permission_prompt_at, 2)
            check(
                event_delay < 10,
                f"the server handed the permission event over after {event_delay}s",
            )
            print(f"PERMISSION_EVENT_DELAY={event_delay}", file=sys.stderr, flush=True)
        # A read outside the Location can ask more than once; each answer
        # confirms one screen.
        granted = None
        confirmations = 0
        for _ in range(4):
            os.write(master, b"\r")
            confirmations += 1
            granted = events.wait(
                lambda items: next((event for event in items if event["type"] == "session.next.tool.success"), None),
                timeout=8,
            )
            if granted is not None:
                break
            chat.read_pty(master, transcript, time.monotonic() + 5, "Permission required")
        check(granted is not None, "the read did not succeed after the permission was granted")
        read_parts = [
            part
            for message in assistant_messages(session_id)
            for part in message.get("content", [])
            if part.get("type") == "tool" and part.get("name") == "read"
        ]
        check(
            any(part.get("state", {}).get("status") == "completed" for part in read_parts),
            "the granted read did not complete",
        )
        check(
            not any(
                part.get("state", {}).get("error", {}).get("message") == "Tool execution timed out"
                for part in read_parts
            ),
            "the granted read ended with the settlement ceiling message",
        )
        check(
            chat.read_pty(master, transcript, time.monotonic() + 40, after_permission_text["text"]),
            "the turn after the granted read did not finish",
        )
        check(admitted_for(PROMPT_PERMISSION) is not None, "the permission prompt was not admitted")

        # Phase 3: the composer is free, so the next prompt carries its own text.
        with chat.Llm.lock:
            chat.Llm.next_scenario = after_granted_text
        os.write(master, PROMPT_AFTER_PERMISSION.encode())
        chat.read_pty(master, transcript, time.monotonic() + 0.5)
        os.write(master, b"\r")
        after_permission = admitted_for(PROMPT_AFTER_PERMISSION)
        check(after_permission is not None, "the prompt after the granted read was never admitted")
        final_inputs = inputs_for(session_id)
        check(
            any(text == PROMPT_AFTER_PERMISSION for _, text in final_inputs),
            "the last prompt carried the text of an earlier prompt",
        )

        if child.poll() is None:
            child.terminate()
            child.wait(timeout=10)
        os.close(master)
        master = None
        child = None
        (root / "tui.ansi").write_bytes(transcript)
        if session_id is None:
            raise AssertionError(f"no session to reopen; failures={failures}")
        master, slave = chat.pty.openpty()
        chat.fcntl.ioctl(slave, chat.termios.TIOCSWINSZ, chat.struct.pack("HHHH", 40, 120, 0, 0))
        child = subprocess.Popen(
            [str(launcher), "--session", session_id],
            cwd=project,
            env=environment,
            stdin=slave,
            stdout=slave,
            stderr=slave,
        )
        os.close(slave)
        saw_note = chat.read_pty(master, reopened, time.monotonic() + 30, EXTERNAL_NOTE)
        (root / "reopen.ansi").write_bytes(reopened)
        check(saw_note, f"{EXTERNAL_NOTE} was not visible after reopen")
        result = {
            "result": "observed-failure" if failures else "qualified",
            "failures": failures,
            "fixture": str(root),
            "release": str(release),
            "version": build.get("version"),
            "sessionID": session_id,
            "settlementCeilingMs": SETTLEMENT_MS,
            "stalledToolFailureSeconds": elapsed,
            "permissionScreenDelaySeconds": screen_delay,
            "permissionConfirmations": confirmations,
            "sseEventTimeline": sse_events[-40:],
            "promptDrawnWhileStalled": drawn_while_stalled,
            "steerPendingBeforeSettlement": pending == ("steer", None),
            "steerPromotedAfterSettlement": promoted is not None and promoted[0] is not None,
            "inputs": [f"{delivery}:{text}" for delivery, text in inputs_for(session_id)],
            "authorityLog": str(root / "authority.log"),
        }
        (root / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result, indent=2))
        if failures:
            raise AssertionError(f"fixture criteria failed: {failures}")
    finally:
        if child is not None and child.poll() is None:
            child.terminate()
            child.wait(timeout=10)
        if master is not None:
            os.close(master)
        if authority.poll() is None:
            authority.send_signal(chat.signal.SIGTERM)
            authority.wait(timeout=15)
        authority_log.close()
        server.shutdown()
        proxy.shutdown()


if __name__ == "__main__":
    main()
