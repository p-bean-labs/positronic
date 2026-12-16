#!/usr/bin/env python3
"""Qualify native TUI chat end to end against a disposable fake LLM.

Covers, in one disposable authority/HOME/project:
  1. a streamed turn with the default (Alpha) provider, proving the partial
     chunk renders in the PTY before the endpoint releases the remainder;
  2. a durable switch to Beta and a second streamed turn after reopening the
     session with ``--session`` in the same directory and Location;
  3. a durable selection that lost eligibility (no step, no request, no
     fallback, actionable guidance) and the operator choosing another model;
  4. a transport failure without an HTTP response (category preserved); and
  5. a controlled HTTP 401 without automatic retry (category and status).

The installed release is used only as the artifact under test. The proxy
forwards ``/global/event`` incrementally so the TUI receives live events over
the real attach path, while a direct authority subscription records events for
per-input correlation. Any missing criterion fails the run.
"""
import argparse
import fcntl
import hashlib
import http.server
import importlib.util
import json
import os
from pathlib import Path
import pty
import select
import shutil
import signal
import socket
import sqlite3
import struct
import subprocess
import sys
import tempfile
import termios
import threading
import time

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "positronic/scripts"))
sys.dont_write_bytecode = True

PARTIAL_TIMEOUT = 30
RUN = os.urandom(8).hex()

PROMPT_ALPHA = "fixture prompt: alpha streamed turn one"
PROMPT_BETA = "fixture prompt: beta streamed turn two"
PROMPT_GHOST = "fixture prompt: turn with a selection that lost eligibility"
PROMPT_RESTORE = "fixture prompt: restore beta through the selector"
PROMPT_TRANSPORT = "fixture prompt: transport failure without response"
PROMPT_401 = "fixture prompt: controlled http 401"

MARK = {
    "alpha-turn": (f"alpha-chunk-{RUN}", f"alpha-final-{RUN}"),
    "beta-turn": (f"beta-chunk-{RUN}", f"beta-final-{RUN}"),
    "beta-restore-turn": (f"beta-restore-chunk-{RUN}", f"beta-restore-final-{RUN}"),
}
SCENARIO_TAGS = {"transport": "[fixture-transport]", "http-401": "[fixture-http-401]"}


class Llm(http.server.BaseHTTPRequestHandler):
    calls = []
    lock = threading.Lock()
    next_scenario = None
    # Scenarios served in order, before the single next scenario. Two calls
    # that run at the same time cannot share the single slot, so a scenario
    # that runs in parallel with another one takes its own place here.
    queue = []

    def log_message(self, *_):
        pass

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        record = {"path": self.path, "body": json.loads(body), "headers": dict(self.headers), "scenario": None}
        with Llm.lock:
            if Llm.queue:
                # The queue is served before the single pending answer, and the
                # pending answer stays for the call that follows it.
                scenario = Llm.queue.pop(0)
            else:
                scenario = Llm.next_scenario
                Llm.next_scenario = None
            Llm.calls.append(record)
        if self.path not in ["/alpha/v1/chat/completions", "/beta/v1/chat/completions"]:
            self.send_error(404)
            return
        if scenario is None:
            # The runner must not call the provider without an admitted
            # scenario. Answer 409 so the run fails instead of hanging.
            self.send_error(409)
            return
        record["scenario"] = scenario["name"]
        if scenario["kind"] == "transport":
            # Close without any response line: the client sees a transport
            # failure with no HTTP status.
            self.close_connection = True
            return
        if scenario["kind"] == "http-401":
            payload = json.dumps({"error": {"message": "invalid fixture credentials"}}).encode()
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.send_header("X-Request-Id", f"req_fixture_{RUN}")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        text = scenario["text"]
        first = scenario["first"]
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()

        def write_event(delta, finish=None):
            chunk = {"id": "chatcmpl-fixture", "object": "chat.completion.chunk", "choices": [{"delta": delta}]}
            if finish:
                chunk["choices"][0]["finish_reason"] = finish
            self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
            self.wfile.flush()

        write_event({"role": "assistant"})
        write_event({"content": text[:first]})
        # Do not release the remainder until the partial marker is confirmed
        # in the PTY; a timeout here fails the scenario below.
        if not scenario["gate"].wait(timeout=PARTIAL_TIMEOUT):
            scenario["gate_timeout"] = True
        write_event({"content": text[first:]}, finish=scenario.get("finish", "stop"))
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()


def stream_scenario(name, provider):
    partial, final = MARK[name]
    text = f"begin {partial} tail {final}"
    return {
        "name": name,
        "kind": "stream",
        "text": text,
        "first": text.index(partial) + len(partial),
        "gate": threading.Event(),
        "gate_timeout": False,
    }


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def read_pty(master, transcript, deadline, marker=None):
    while time.monotonic() < deadline:
        if marker and marker.encode() in transcript:
            return True
        if select.select([master], [], [], .1)[0]:
            try:
                transcript.extend(os.read(master, 65536))
            except OSError:
                return False
    return bool(marker and marker.encode() in transcript)


def stop_tui(child, master):
    if child.poll() is None:
        child.terminate()
        child.wait(timeout=10)
    os.close(master)


def model_config(name, model_id, base_url):
    return {"name": name, "id": name.lower(), "env": [f"FIXTURE_{name.upper()}_KEY"], "npm": "@ai-sdk/openai-compatible",
      "models": {model_id: {"id": model_id, "name": f"{name} Model", "attachment": False,
        "reasoning": False, "temperature": False, "tool_call": True, "release_date": "2025-01-01",
        "limit": {"context": 100000, "output": 10000}, "cost": {"input": 0, "output": 0}, "options": {}}},
      "options": {"baseURL": base_url}}


class Events:
    """Observe durable session events from the isolated authority database."""

    def __init__(self, database):
        self.database = database
        self.items = []
        self.lock = threading.Lock()
        self.stop = threading.Event()
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        last_row = 0
        while not self.stop.is_set():
            try:
                if self.database.is_file():
                    with sqlite3.connect(f"file:{self.database}?mode=ro", uri=True, timeout=1) as connection:
                        rows = connection.execute(
                            "select rowid, type, data from event where rowid > ? order by rowid", [last_row]).fetchall()
                    if rows:
                        with self.lock:
                            for row_id, type_, data in rows:
                                last_row = row_id
                                name = type_.rsplit(".", 1)
                                event_type = name[0] if len(name) == 2 and name[1].isdigit() else type_
                                self.items.append({"type": event_type, "properties": json.loads(data)})
            except Exception:
                pass
            time.sleep(.05)

    def all(self):
        with self.lock:
            return list(self.items)

    def of_type(self, type_, session_id):
        return [e for e in self.all()
                if e["type"] == type_ and e.get("properties", {}).get("sessionID") == session_id]

    def wait(self, predicate, timeout=30, interval=.1):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            match = predicate(self.all())
            if match:
                return match
            time.sleep(interval)
        return None


def auth_headers(password):
    return {"Authorization": "Basic " + __import__("base64").b64encode(f"opencode:{password}".encode()).decode()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", type=Path, required=True)
    args = parser.parse_args()
    release = args.release.resolve(strict=True)
    root = Path(tempfile.mkdtemp(prefix="positronic-native-tui-chat-"))
    print(f"Fixture evidence: {root}", file=sys.stderr, flush=True)
    home, project = root / "home", root / "project"
    home.mkdir(mode=0o700)
    project.mkdir()
    port, proxy_port, llm_port = free_port(), free_port(), free_port()
    password = os.urandom(24).hex()
    (root / "password").write_text(password)
    (root / "password").chmod(0o600)
    config_file = root / "opencode.json"
    config_file.write_text(json.dumps({
        "formatter": False, "lsp": False, "model": "alpha/alpha-model",
        "provider": {
          "alpha": model_config("Alpha", "alpha-model", f"http://127.0.0.1:{llm_port}/alpha/v1"),
          "beta": model_config("Beta", "beta-model", f"http://127.0.0.1:{llm_port}/beta/v1"),
        }
    }))
    # The authority uses its isolated XDG config for the Location catalog.
    config_directory = home / "runtime/config/opencode"
    config_directory.mkdir(parents=True)
    (config_directory / "opencode.json").write_text(config_file.read_text())
    binary = release / "opencode"
    config = root / "native.json"
    config.write_text(json.dumps({"profile": "standalone", "home": str(home), "projects": str(root),
      "binary": str(binary), "release": str(release), "sha256": hashlib.sha256(binary.read_bytes()).hexdigest(),
      "passwordFile": str(root / "password"), "opencodeConfig": str(config_file), "cli": str(binary),
      "port": port, "version": json.loads((release / "build.json").read_text()).get("version", "0.1.0")
    }))
    config.chmod(0o600)
    tui_config = root / "tui-native.json"
    tui_config.write_text(json.dumps({**json.loads(config.read_text()), "port": proxy_port}))
    tui_config.chmod(0o600)
    build = json.loads((release / "build.json").read_text())
    if "version" not in build:
        installed = json.loads(Path("/home/bill/.config/positronic/native.json").read_text())
        config_data = json.loads(config.read_text())
        config_data["version"] = installed["version"]
        config.write_text(json.dumps(config_data))
        config.chmod(0o600)
    spec = importlib.util.spec_from_file_location("installer", ROOT / "positronic/scripts/positronic-native-install.py")
    installer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(installer)
    launcher = root / "positronic"
    launcher.write_text(installer.render_launcher(f"{sys.executable} {release / 'positronic-serve-native.py'} {tui_config}"))
    launcher.chmod(0o700)
    environment = {key: os.environ[key] for key in ["PATH", "LANG"] if key in os.environ}
    environment.update(HOME=str(root), POSITRONIC_HOME=str(home), POSITRONIC_PROJECTS=str(root),
      OPENCODE_CONFIG=str(config_file), OPENCODE_DISABLE_MODELS_FETCH="true", OPENCODE_DISABLE_AUTOUPDATE="true",
      TERM="xterm-256color", EXPERIMENTAL_POSITRONIC="true",
      FIXTURE_ALPHA_KEY="test-alpha-key", FIXTURE_BETA_KEY="test-beta-key")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", llm_port), Llm)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    api_calls = []

    class Proxy(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def connect(self, timeout):
            import http.client
            body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
            record = {"method": self.command, "path": self.path,
                      "body": json.loads(body) if body else None}
            api_calls.append(record)
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
            connection.request(self.command, self.path, body=body,
                               headers={key: value for key, value in self.headers.items()
                                        if key.lower() not in ["host", "connection"]})
            connection.fixture_record = record
            return connection

        def forward_events(self):
            # The TUI attaches to /global/event through the proxy: stream the
            # SSE lines incrementally so live events reach the renderer.
            connection = self.connect(60)
            response = connection.getresponse()
            connection.fixture_record["status"] = response.status
            self.send_response(response.status)
            for key, value in response.getheaders():
                if key.lower() not in ["transfer-encoding", "connection"]:
                    self.send_header(key, value)
            self.end_headers()
            self.close_connection = True
            try:
                while True:
                    line = response.readline()
                    if not line:
                        break
                    self.wfile.write(line)
                    self.wfile.flush()
            except (ConnectionResetError, BrokenPipeError):
                pass
            connection.close()

        def forward(self):
            connection = self.connect(30)
            response = connection.getresponse()
            connection.fixture_record["status"] = response.status
            self.send_response(response.status)
            for key, value in response.getheaders():
                if key.lower() not in ["transfer-encoding", "connection"]:
                    self.send_header(key, value)
            self.end_headers()
            try:
                payload = response.read()
                if self.command == "GET" and self.path.split("?", 1)[0].count("/") == 3 \
                        and self.path.split("?", 1)[0].startswith("/api/session/"):
                    try:
                        data = json.loads(payload)
                        connection.fixture_record["sessionModel"] = data.get("data", {}).get("model")
                    except (ValueError, AttributeError):
                        pass
                self.wfile.write(payload)
            except ConnectionResetError:
                pass
            connection.close()

        def do_GET(self):
            if self.path.split("?", 1)[0] == "/global/event":
                return self.forward_events()
            return self.forward()

        do_POST = forward

    proxy = http.server.ThreadingHTTPServer(("127.0.0.1", proxy_port), Proxy)
    threading.Thread(target=proxy.serve_forever, daemon=True).start()
    authority_log = (root / "authority.log").open("w")
    authority = subprocess.Popen([sys.executable, str(release / "positronic-serve-native.py"), str(config), "serve"],
      cwd=project, env=environment, stdout=authority_log, stderr=subprocess.STDOUT)
    database = home / "runtime/data/opencode/opencode-positronic-oci.db"
    events = Events(database)
    child = None
    master = None
    transcript = bytearray()
    turns = []
    failures = []
    state = {"sessionID": None}

    def check(condition, label):
        if not condition:
            failures.append(label)
            print(f"CHECK FAILED: {label}", file=sys.stderr, flush=True)

    def submit_prompt(text):
        nonlocal master
        os.write(master, text.encode())
        read_pty(master, transcript, time.monotonic() + .5)
        os.write(master, b"\r")

    def admitted(prompt_text):
        found = events.wait(
            lambda items: next(
                (e["properties"] for e in items
                 if e["type"] == "session.next.prompt.admitted"
                 and e["properties"]["prompt"]["text"] == prompt_text),
                None),
            timeout=20)
        if found:
            state["sessionID"] = found["sessionID"]
        return found

    try:
        import urllib.request
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            if authority.poll() is not None:
                raise AssertionError(f"authority exited {authority.returncode}")
            try:
                request = urllib.request.Request(f"http://127.0.0.1:{port}/global/health",
                                                 headers=auth_headers(password))
                with urllib.request.urlopen(request, timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(.2)
        else:
            raise AssertionError("authority did not become healthy")
        import urllib.parse
        catalog_query = urllib.parse.urlencode({"location[directory]": str(home)})
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            request = urllib.request.Request(f"http://127.0.0.1:{port}/api/model?{catalog_query}",
                                             headers=auth_headers(password))
            with urllib.request.urlopen(request, timeout=10) as response:
                available = {item["providerID"] for item in json.load(response)["data"]}
            if {"alpha", "beta"}.issubset(available):
                break
            time.sleep(.2)
        else:
            raise AssertionError("fixture models did not become available")

        print("authority healthy; starting default launcher PTY", file=sys.stderr, flush=True)
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 120, 0, 0))
        child = subprocess.Popen([str(launcher)], cwd=project, env=environment, stdin=slave, stdout=slave, stderr=slave)
        os.close(slave)
        if not read_pty(master, transcript, time.monotonic() + 45, "Ask anything"):
            raise AssertionError(f"TUI did not render: {transcript[-2000:]!r}")
        if not read_pty(master, transcript, time.monotonic() + 30, "Alpha"):
            raise AssertionError(f"Alpha model did not become available: {transcript[-2000:]!r}")
        def projection():
            if state["sessionID"] is None:
                return {}
            request = urllib.request.Request(f"http://127.0.0.1:{port}/api/session/{state['sessionID']}",
                                             headers=auth_headers(password))
            with urllib.request.urlopen(request, timeout=10) as response:
                return json.load(response)["data"]

        def active_sessions():
            request = urllib.request.Request(f"http://127.0.0.1:{port}/api/session/active",
                                             headers=auth_headers(password))
            with urllib.request.urlopen(request, timeout=10) as response:
                return json.load(response)["data"]

        for markers in MARK.values():
            for marker in markers:
                check(marker.encode() not in bytes(transcript), f"marker {marker} present before any turn")

        call_count = lambda: len(Llm.calls)

        def run_stream_turn(prompt_text, provider, label):
            before_calls = call_count()
            scenario = stream_scenario(label, provider)
            Llm.next_scenario = scenario
            marker_partial, marker_final = MARK[label]
            start = len(transcript)
            event_start = len(events.all())
            submit_prompt(prompt_text)
            admission = admitted(prompt_text)
            input_id = admission["messageID"] if admission else None
            session_id = state["sessionID"]
            check(input_id is not None, f"{label}: input was not admitted")
            admission_index = next((index for index, event in enumerate(events.all()[event_start:], event_start)
                                    if event["type"] == "session.next.prompt.admitted"
                                    and event["properties"]["sessionID"] == session_id
                                    and event["properties"]["messageID"] == input_id), event_start)
            step_started = None
            partial_seen = False
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline and (step_started is None or not partial_seen):
                step_started = events.wait(
                    lambda items: next(
                        (e for e in items[admission_index + 1:]
                         if e["type"] == "session.next.step.started"
                         and e["properties"]["sessionID"] == session_id
                         and e["properties"]["model"]["providerID"] == provider),
                        None),
                    timeout=.1)
                partial_seen = read_pty(master, transcript, time.monotonic() + .1, marker_partial)
            check(step_started is not None, f"{label}: step.started with {provider} model did not arrive")
            check(partial_seen,
                  f"{label}: partial marker {marker_partial} did not render in the PTY")
            scenario["gate"].set()
            check(read_pty(master, transcript, time.monotonic() + 20, marker_final),
                  f"{label}: final marker {marker_final} did not render in the PTY")
            step_ended = events.wait(
                lambda items: next(
                    (e for e in items[admission_index + 1:]
                     if e["type"] == "session.next.step.ended"
                     and e["properties"]["sessionID"] == session_id
                     and e["properties"]["assistantMessageID"] == step_started["properties"]["assistantMessageID"]),
                    None),
                timeout=30)
            check(step_ended is not None, f"{label}: durable step.ended did not arrive")
            text_ended = events.wait(
                lambda items: next(
                    (e for e in items[admission_index + 1:]
                     if e["type"] == "session.next.text.ended"
                     and e["properties"]["sessionID"] == session_id
                     and e["properties"]["assistantMessageID"] == step_started["properties"]["assistantMessageID"]),
                    None),
                timeout=10)
            check(text_ended is not None and text_ended["properties"].get("text") == scenario["text"],
                  f"{label}: complete text was not durable")
            check(b" tail " in bytes(transcript[start:]),
                  f"{label}: text between the streamed markers did not render in the PTY")
            idle = False
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline:
                if session_id not in active_sessions():
                    idle = True
                    break
                time.sleep(.1)
            check(idle, f"{label}: session remained active after step.ended")
            check(not scenario["gate_timeout"], f"{label}: endpoint released the remainder before the PTY confirmed the partial")
            window = bytes(transcript[start:])
            new_calls = Llm.calls[before_calls:]
            check(len(new_calls) == 1 and new_calls[0]["path"] == f"/{provider}/v1/chat/completions",
                  f"{label}: expected exactly one {provider} endpoint call, got {[c['path'] for c in new_calls]}")
            if new_calls:
                check(new_calls[0]["body"].get("model") == f"{provider}-model",
                      f"{label}: endpoint saw model {new_calls[0]['body'].get('model')}")
            with sqlite3.connect(database) as connection:
                row = connection.execute(
                    "select admitted_seq, promoted_seq from session_input where id = ?", [input_id]).fetchone()
            check(row is not None and row[0] is not None and row[1] is not None,
                  f"{label}: input {input_id} lacks durable admission/promotion")
            return {"label": label, "inputID": input_id, "provider": provider,
                    "window": window.decode("utf-8", "replace"),
                    "markers": [marker_partial, marker_final],
                    "stepStarted": step_started["properties"] if step_started else None,
                    "stepEnded": step_ended["properties"] if step_ended else None,
                    "completeText": text_ended["properties"].get("text") if text_ended else None,
                    "idleConfirmed": idle,
                    "endpointCall": new_calls[0] if new_calls else None,
                    "inputRow": row}

        # Turn 1: streamed Alpha turn in the new session.
        print("turn 1: streamed Alpha turn", file=sys.stderr, flush=True)
        turns.append(run_stream_turn(PROMPT_ALPHA, "alpha", "alpha-turn"))

        # Durable switch to Beta through the model dialog.
        print("switching provider through the model dialog", file=sys.stderr, flush=True)
        session_id = state["sessionID"]
        if session_id is None:
            raise AssertionError("turn 1 produced no session ID; aborting before model switch")
        os.write(master, b"\x18m")
        read_pty(master, transcript, time.monotonic() + 2)
        os.write(master, b"Beta")
        read_pty(master, transcript, time.monotonic() + .2)
        os.write(master, b"\r")
        check(events.wait(lambda items: next(
            (e for e in items
             if e["type"] == "session.next.model.switched"
             and e["properties"]["sessionID"] == session_id
             and e["properties"]["model"]["providerID"] == "beta"), None), timeout=20) is not None,
            "beta switch was not persisted durably")
        switched = None
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            model = projection().get("model")
            if model and model.get("providerID") == "beta":
                switched = model
                break
            time.sleep(.2)
        check(switched is not None, "beta switch did not appear in the projection")
        model_switch_call_count = sum(call["method"] == "POST" and call["path"].split("?", 1)[0].endswith("/model")
                                      for call in api_calls)

        stop_tui(child, master)
        child, master = None, None

        # Reopen the same session in the same directory and Location.
        if state["sessionID"] is None:
            raise AssertionError("turn 1 produced no session ID; aborting before reopen")
        print("reopening the same session with --session", file=sys.stderr, flush=True)
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 120, 0, 0))
        child = subprocess.Popen([str(launcher), "--session", state["sessionID"]], cwd=project, env=environment,
                                 stdin=slave, stdout=slave, stderr=slave)
        os.close(slave)
        reopened = bytearray()
        read_pty(master, reopened, time.monotonic() + 20, "Beta Model")
        before_second_prompt = bytes(reopened)
        reopened_projection = projection()
        check(b"Beta Model" in before_second_prompt,
              "reopened prompt did not show Beta before the second input")
        check(reopened_projection.get("model") == {"providerID": "beta", "id": "beta-model", "variant": "default"},
              f"unexpected reopened session model: {reopened_projection.get('model')}")
        check(reopened_projection.get("location") == {"directory": str(home)},
              f"unexpected reopened session Location: {reopened_projection.get('location')}")
        transcript.extend(reopened)
        os.write(master, b"\x18m")
        selector = bytearray()
        read_pty(master, selector, time.monotonic() + 10, "Beta Model")
        os.write(master, b"\x1b")
        read_pty(master, selector, time.monotonic() + 1)
        check(b"Beta Model" in selector, "reopened selector did not show Beta")
        model_switch_calls = [call["body"] for call in api_calls
                              if call["method"] == "POST" and call["path"].split("?", 1)[0].endswith("/model")]
        check(len(model_switch_calls) == model_switch_call_count,
              "reopening the selector re-applied a model switch")

        # Turn 2: streamed Beta turn in the reopened session.
        print("turn 2: streamed Beta turn", file=sys.stderr, flush=True)
        turns.append(run_stream_turn(PROMPT_BETA, "beta", "beta-turn"))

        # Scenario: durable selection that lost eligibility.
        print("scenario: selection that lost eligibility", file=sys.stderr, flush=True)
        before_calls = call_count()
        before_steps = len(events.of_type("session.next.step.started", state["sessionID"]))
        switch = urllib.request.Request(f"http://127.0.0.1:{port}/api/session/{state['sessionID']}/model",
                                        data=json.dumps({"model": {"providerID": "alpha", "id": "ghost-model"}}).encode(),
                                        headers={**auth_headers(password), "content-type": "application/json"},
                                        method="POST")
        with urllib.request.urlopen(switch, timeout=10) as response:
            check(response.status in (200, 204), f"ghost model switch rejected with {response.status}")
        submit_prompt(PROMPT_GHOST)
        ghost_admission = admitted(PROMPT_GHOST)
        ghost_input = ghost_admission["messageID"] if ghost_admission else None
        session_id = state["sessionID"]
        check(ghost_input is not None, "ghost: input was not admitted")
        preparation_failed = events.wait(
            lambda items: next(
                (e for e in items
                 if e["type"] == "session.next.preparation.failed"
                 and e["properties"]["sessionID"] == session_id
                 and ghost_input in e["properties"]["inputIDs"]),
                None),
            timeout=20)
        check(preparation_failed is not None, "ghost: session.next.preparation.failed did not arrive")
        if preparation_failed:
            check(preparation_failed["properties"]["code"] == "model-unavailable",
                  f"ghost: unexpected code {preparation_failed['properties']['code']}")
            # The toast wraps across cursor-positioned rows in the native renderer.
            guidance = preparation_failed["properties"]["message"]
            sentences = guidance.split(". ", 1)
            if len(sentences) == 2:
                first, rest = sentences
                check(read_pty(master, transcript, time.monotonic() + 10, first + ".")
                      and read_pty(master, transcript, time.monotonic() + 2, rest.split(" ", 2)[-1]),
                      "ghost: actionable guidance did not render in the PTY")
            else:
                check(False, f"ghost: the guidance carries no sentence break: {guidance}")
        ghost_steps = events.of_type("session.next.step.started", state["sessionID"])[before_steps:]
        check(not ghost_steps, "ghost: a provider step started for an ineligible selection")
        check(call_count() == before_calls, "ghost: the provider was called for an ineligible selection")
        ghost_model = projection().get("model")
        check(ghost_model == {"providerID": "alpha", "id": "ghost-model", "variant": "default"},
              f"ghost: selection did not persist: {ghost_model}")
        with sqlite3.connect(database) as connection:
            ghost_row = connection.execute(
                "select admitted_seq, promoted_seq from session_input where id = ?", [ghost_input]).fetchone()
        check(ghost_row is not None and ghost_row[0] is not None and ghost_row[1] is not None,
              "ghost: input lacks durable admission/promotion")
        turns.append({"label": "ineligible-selection", "inputID": ghost_input, "provider": "alpha/ghost-model",
                      "preparationFailed": preparation_failed["properties"] if preparation_failed else None,
                      "persistedModel": ghost_model, "inputRow": ghost_row})

        # The operator chooses another model after the failure.
        print("restoring Beta through the selector", file=sys.stderr, flush=True)
        os.write(master, b"\x18m")
        read_pty(master, transcript, time.monotonic() + 2)
        os.write(master, b"Beta")
        read_pty(master, transcript, time.monotonic() + .2)
        os.write(master, b"\r")
        check(events.wait(lambda items: next(
            (e for e in items
             if e["type"] == "session.next.model.switched"
             and e["properties"]["sessionID"] == session_id
             and e["properties"]["model"]["providerID"] == "beta"), None), timeout=20) is not None,
            "restore: beta switch was not persisted")
        deadline = time.monotonic() + 10
        restored = None
        while time.monotonic() < deadline:
            model = projection().get("model")
            if model and model.get("providerID") == "beta" and model.get("id") == "beta-model":
                restored = model
                break
            time.sleep(.2)
        check(restored is not None, "restore: beta did not become the persisted selection")

        # Turn 3: streamed Beta turn proving the session recovered.
        print("turn 3: streamed Beta turn after restore", file=sys.stderr, flush=True)
        turns.append(run_stream_turn(PROMPT_RESTORE, "beta", "beta-restore-turn"))

        # Scenario: transport failure without an HTTP response.
        print("scenario: transport failure without response", file=sys.stderr, flush=True)
        before_calls = call_count()
        Llm.next_scenario = {"name": "transport-failure", "kind": "transport"}
        start = len(transcript)
        submit_prompt(PROMPT_TRANSPORT)
        transport_admission = admitted(PROMPT_TRANSPORT)
        transport_input = transport_admission["messageID"] if transport_admission else None
        session_id = state["sessionID"]
        check(transport_input is not None, "transport: input was not admitted")
        transport_failed = events.wait(
            lambda items: next(
                (e for e in items
                 if e["type"] == "session.next.step.failed"
                 and e["properties"]["sessionID"] == session_id
                 and e["properties"]["error"]["type"] == "transport"),
                None),
            timeout=30)
        check(transport_failed is not None, "transport: classified step.failed did not arrive")
        new_calls = Llm.calls[before_calls:]
        check(len(new_calls) == 1 and new_calls[0]["path"] == "/beta/v1/chat/completions",
              f"transport: expected exactly one beta call, got {[c['path'] for c in new_calls]}")
        if transport_failed:
            text = transport_failed["properties"]["error"]["message"]
            check(read_pty(master, transcript, time.monotonic() + 10, text),
                  "transport: failure message did not render in the PTY")
            turns.append({"label": "transport-failure", "inputID": transport_input, "provider": "beta",
                          "window": bytes(transcript[start:]).decode("utf-8", "replace"),
                          "stepFailed": transport_failed["properties"], "endpointCalls": new_calls})
        read_pty(master, transcript, time.monotonic() + 2)

        # Scenario: controlled HTTP 401 without automatic retry.
        print("scenario: controlled http 401", file=sys.stderr, flush=True)
        before_calls = call_count()
        Llm.next_scenario = {"name": "http-401", "kind": "http-401"}
        start = len(transcript)
        submit_prompt(PROMPT_401)
        unauthorized_admission = admitted(PROMPT_401)
        unauthorized_input = unauthorized_admission["messageID"] if unauthorized_admission else None
        session_id = state["sessionID"]
        check(unauthorized_input is not None, "http-401: input was not admitted")
        unauthorized_failed = events.wait(
            lambda items: next(
                (e for e in items
                 if e["type"] == "session.next.step.failed"
                 and e["properties"]["sessionID"] == session_id
                 and e["properties"]["error"]["type"] == "authentication"),
                None),
            timeout=30)
        check(unauthorized_failed is not None, "http-401: classified step.failed did not arrive")
        new_calls = Llm.calls[before_calls:]
        check(len(new_calls) == 1 and new_calls[0]["path"] == "/beta/v1/chat/completions",
              f"http-401: expected exactly one beta call without retry, got {[c['path'] for c in new_calls]}")
        if unauthorized_failed:
            error = unauthorized_failed["properties"]["error"]
            check(error.get("status") == 401, f"http-401: status not preserved: {error}")
            check(error.get("requestId") == f"req_fixture_{RUN}",
                  f"http-401: correlation id not preserved: {error}")
            check(read_pty(master, transcript, time.monotonic() + 10, "HTTP 401"),
                  "http-401: failure did not render in the PTY")
            turns.append({"label": "http-401", "inputID": unauthorized_input, "provider": "beta",
                          "window": bytes(transcript[start:]).decode("utf-8", "replace"),
                          "stepFailed": unauthorized_failed["properties"], "endpointCalls": new_calls})
        read_pty(master, transcript, time.monotonic() + 2)

        # Durable evidence sweep: steps and failures are persisted per input.
        with sqlite3.connect(database) as connection:
            durable_steps = connection.execute(
                "select type, data from event where aggregate_id = ? and type like 'session.next.step.%' order by seq",
                [state["sessionID"]]).fetchall()
            durable_preparation = connection.execute(
                "select data from event where aggregate_id = ? and type = 'session.next.preparation.failed.1' order by seq",
                [state["sessionID"]]).fetchall()
            inputs = connection.execute(
                "select id, delivery, admitted_seq, promoted_seq from session_input where session_id = ? order by admitted_seq",
                [state["sessionID"]]).fetchall()
        (root / "tui.ansi").write_bytes(transcript)
        result = {"result": "observed-failure" if failures else "qualified", "failures": failures,
          "fixture": str(root), "release": str(release), "sessionID": state["sessionID"],
          "launchDirectory": str(project), "locationDirectory": str(home),
          "prompts": [PROMPT_ALPHA, PROMPT_BETA, PROMPT_GHOST, PROMPT_RESTORE, PROMPT_TRANSPORT, PROMPT_401],
          "turns": [{key: value for key, value in turn.items() if key != "window"} for turn in turns],
          "reopenedPromptBetaVisible": b"Beta Model" in before_second_prompt,
          "reopenedPromptNoProviderVisible": b"No provider selected" in before_second_prompt,
          "windows": {turn["label"]: turn["window"] for turn in turns if "window" in turn},
          "markers": {label: list(values) for label, values in MARK.items()},
          "resolvedModels": [turn["stepStarted"]["model"] for turn in turns if turn.get("stepStarted")],
          "durableSteps": [{"type": row[0], "data": json.loads(row[1])} for row in durable_steps],
          "durablePreparationFailures": [json.loads(row[0]) for row in durable_preparation],
          "inputs": [{"id": row[0], "delivery": row[1], "admittedSeq": row[2], "promotedSeq": row[3]} for row in inputs],
          "endpointCalls": [{"path": call["path"], "model": call["body"].get("model"), "scenario": call["scenario"]}
                            for call in Llm.calls],
          "modelSwitchCalls": model_switch_calls,
          "sessionReadCalls": [{"method": call["method"], "path": call["path"], "status": call.get("status"),
                                "model": call.get("sessionModel")}
                               for call in api_calls
                               if call["method"] == "GET" and call["path"].split("?", 1)[0].startswith("/api/session/")],
          "eventCount": len(events.all()),
          "authorityLog": str(root / "authority.log"),
          "transcript": str(root / "tui.ansi")}
        (root / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result, indent=2))
        if failures:
            raise AssertionError(f"fixture criteria failed: {failures}")
    finally:
        if not (root / "result.json").exists():
            (root / "result.json").write_text(json.dumps(
              {"result": "crash", "failures": failures, "fixture": str(root),
               "sessionID": state["sessionID"], "eventCount": len(events.all()),
               "transcript": str(root / "tui.ansi")}, indent=2) + "\n")
        events.stop.set()
        (root / "tui.ansi").write_bytes(transcript)
        if child and child.poll() is None:
            child.terminate()
            child.wait(timeout=10)
        if master is not None:
            os.close(master)
        if authority.poll() is None:
            authority.send_signal(signal.SIGTERM)
            authority.wait(timeout=15)
        authority_log.close()
        server.shutdown()
        proxy.shutdown()


if __name__ == "__main__":
    main()
