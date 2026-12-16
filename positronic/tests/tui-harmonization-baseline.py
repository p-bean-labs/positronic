#!/usr/bin/env python3
"""Measure Plan 29 on the checkout via disposable loopback serve and attach."""

import argparse
from contextlib import ExitStack, contextmanager
import fcntl
import http.client
import http.server
import importlib.util
import json
import os
from pathlib import Path
import pty
import re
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
from unicodedata import east_asian_width
from urllib.parse import parse_qs, urlencode, urlsplit

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("chat", Path(__file__).with_name("native-tui-chat-fixture.py"))
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)
ROOT = chat.ROOT
APP = ROOT / "packages/opencode"
MODEL = {"providerID": "alpha", "id": "alpha-model"}
TERMINAL_CONTROL = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]P_][^\a]*?(?:\a|\x1b\\)|[@-Z\\-_])|[\r\n\b]")


class ToolLlm(chat.Llm):
    def do_POST(self):
        scenario = chat.Llm.next_scenario
        if not scenario or scenario["kind"] != "tool":
            try:
                return super().do_POST()
            except (BrokenPipeError, ConnectionResetError):
                # Interrupting a held provider response closes its socket.
                return
        self.rfile.read(int(self.headers["Content-Length"]))
        with chat.Llm.lock:
            chat.Llm.next_scenario = scenario["following"]
        calls = scenario.get("calls") or [("call_read_plan29", "read", {"path": str(scenario["file"])})]
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        frames = [({"role": "assistant"}, None)]
        for index, (call_id, name, arguments) in enumerate(calls):
            frames.extend((
                ({"tool_calls": [{"index": index, "id": call_id, "type": "function",
                                  "function": {"name": name, "arguments": ""}}]}, None),
                ({"tool_calls": [{"index": index, "function": {"arguments": json.dumps(arguments)}}]}, None),
            ))
        frames.append(({}, "tool_calls"))
        for delta, finish in frames:
            chunk = {"id": "chatcmpl-fixture", "object": "chat.completion.chunk", "choices": [{"delta": delta}]}
            if finish:
                chunk["choices"][0]["finish_reason"] = finish
            self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()


def wait_for(predicate, label, seconds=15):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        result = predicate()
        if result:
            return result
        time.sleep(.05)
    raise AssertionError(label)


@contextmanager
def listen(handler):
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield server.server_port
        finally:
            server.shutdown()


def rss_kib(pid):
    return int(re.search(r"^VmRSS:\s+(\d+)", Path(f"/proc/{pid}/status").read_text(), re.M)[1])


def viewport_markers(output, width=120, height=32, pattern=r"baseline-v[12]-\d{3}"):
    """Read seeded labels from OpenTUI's absolute cursor writes in the terminal viewport."""
    screen = [[" "] * width for _ in range(height)]
    row = column = offset = 0
    data = output.decode(errors="replace")
    for control in TERMINAL_CONTROL.finditer(data):
        for character in data[offset:control.start()]:
            if 0 <= row < height and 0 <= column < width and character.isprintable():
                screen[row][column] = character
                column += 2 if east_asian_width(character) in ("F", "W") else 1
        code = control[0]
        if (position := re.fullmatch(r"\x1b\[(\d+);(\d+)H", code)):
            row = int(position[1]) - 1
            column = int(position[2]) - 1
        elif code == "\x1b[H":
            row = column = 0
        elif code == "\x1b[2J":
            screen = [[" "] * width for _ in range(height)]
        elif code == "\r":
            column = 0
        elif code == "\n":
            row += 1
        offset = control.end()
    return [{"row": row, "marker": marker} for row, line in enumerate(screen, 1)
            for marker in re.findall(pattern, "".join(line))]


class Attach:
    def __init__(self, command, port, project, environment, session, transcript, app=APP, width=120, worker=False):
        self.output = bytearray()
        self.master, slave = pty.openpty()
        self.transcript = transcript
        try:
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 32, width, 0, 0))
            args = [str(project), "--hostname", "127.0.0.1", "--port", str(port)] if worker else [
                "attach", f"http://127.0.0.1:{port}", "--dir", str(project),
            ]
            if not worker and session:
                args += ["--session", session]
            self.child = subprocess.Popen(
                [*command, *args],
                cwd=app, env=environment, stdin=slave, stdout=slave, stderr=slave,
            )
        finally:
            os.close(slave)
        self.reader = threading.Thread(target=chat.read_pty, args=(self.master, self.output, float("inf")), daemon=True)
        self.reader.start()

    def close(self):
        if self.master is None:
            return
        if self.child.poll() is None:
            self.child.terminate()
            try:
                self.child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.child.kill()
                self.child.wait(timeout=5)
        self.reader.join(timeout=2)
        os.close(self.master)
        self.master = None
        self.transcript.write_bytes(self.output)

    def send(self, keys):
        os.write(self.master, keys)

    def visible(self, text, offset=0, seconds=3):
        try:
            return wait_for(lambda: text.encode() in self.output[offset:], f"{text} missing in PTY", seconds)
        except AssertionError:
            return False

    def redraw(self):
        offset = len(self.output)
        size = fcntl.ioctl(self.master, termios.TIOCGWINSZ, bytes(8))
        rows, columns, _, _ = struct.unpack("HHHH", size)
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, 121 if columns == 120 else 120, 0, 0))
        self.child.send_signal(signal.SIGWINCH)
        return offset

    def submit(self, text):
        offset = len(self.output)
        self.send(text.encode())
        assert self.visible(text, offset), f"typed text missing in PTY: {text}"
        self.send(b"\r")

    def paste(self, text):
        self.send(b"\x1b[200~" + text.encode() + b"\x1b[201~")


class Proxy:
    def __init__(self, authority):
        self.authority = authority
        self.calls = []
        self.events = []
        self.held = threading.Event()
        self.hold_next_stream = False
        self.hold_after_handshake = False
        self.held_stream = None
        self.stream = None
        self.suppressed = 0
        self.page = None
        self.faults = {}
        self.read_faults = {}
        self.catalog_gate = None
        self.drop_types = set()
        self.defer_types = set()
        self.flush_types = set()
        self.deferred = {}
        self.overrides = {}
        # Fixture responses for one route, consumed in order by the reads whose
        # query contains the match. They let a scenario control what a client
        # observes on a specific read without touching the real authority.
        self.responses = {}
        self.max_readers = 0
        self.readers = set()
        self.lock = threading.Lock()

    def take(self, faults, path):
        """Takes the fault of one route. A key that ends with * matches a prefix."""
        for key in list(faults):
            if key.endswith("*") and path.startswith(key[:-1]):
                return faults.pop(key)
            if key == path:
                return faults.pop(key)
        return None

    def fixture(self, path):
        """The fixture response of one route. A key that ends with * matches a prefix."""
        for key, fixture in self.responses.items():
            if key.endswith("*") and path.startswith(key[:-1]):
                return fixture
            if key == path:
                return fixture
        return None

    def deliver(self, method, path, body, headers):
        """Send one request to the authority and read its response.

        The client of a detached request never sees the response, so the
        request is delivered in the background and the answer is discarded.
        """
        connection = http.client.HTTPConnection("127.0.0.1", self.authority, timeout=300)
        try:
            connection.request(method, path, body=body or None, headers={
                k: v for k, v in headers.items() if k.lower() not in ("host", "connection")
            })
            connection.getresponse().read()
        except (OSError, http.client.HTTPException):
            pass
        finally:
            connection.close()

    def disconnect(self):
        assert self.stream is not None, "fixture did not establish SSE"
        self.stream.shutdown(socket.SHUT_WR)

    def handler(self):
        proxy = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def forward(self):
                path = urlsplit(self.path)
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                record = {"method": self.command, "route": path.path, "query": path.query, "time": time.monotonic()}
                proxy.calls.append(record)
                fault = proxy.take(proxy.faults, path.path) if self.command == "POST" else None
                if self.command == "GET":
                    fault = proxy.take(proxy.read_faults, path.path)
                    gate = proxy.catalog_gate
                    if gate and path.path == "/api/model" and parse_qs(path.query).get("location[directory]") == [gate["directory"]]:
                        fault = gate
                if self.command == "GET" and path.path in proxy.overrides:
                    payload = json.dumps(proxy.overrides[path.path]).encode()
                    record.update(status=200, fixtureOverride=True)
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)
                    return
                if self.command == "GET":
                    fixture = proxy.fixture(path.path)
                    if fixture and fixture["match"] in path.query and fixture["payloads"]:
                        entry = fixture["payloads"].pop(0)
                        status = entry.get("status", 200) if isinstance(entry, dict) else 200
                        body = entry.get("body", entry) if isinstance(entry, dict) else entry
                        payload = json.dumps(body).encode()
                        record.update(status=status, fixtureOverride=True)
                        self.send_response(status)
                        self.send_header("Content-Type", "application/json")
                        self.send_header("Content-Length", str(len(payload)))
                        self.end_headers()
                        self.wfile.write(payload)
                        return
                if isinstance(fault, int):
                    self.send_error(fault)
                    record["status"] = fault
                    return
                if fault == "drop-before":
                    # The transport fails before the authority sees the request.
                    record["status"] = "dropped-before-authority"
                    self.close_connection = True
                    return
                if fault == "detach" or (isinstance(fault, dict) and fault.get("mode") == "detach"):
                    # The authority keeps the request and the client loses the
                    # response, so the outcome of the request stays unknown to
                    # the client while the authority goes on with it.
                    record["status"] = "detached"
                    threading.Thread(
                        target=proxy.deliver,
                        args=(self.command, self.path, body, dict(self.headers)),
                        daemon=True,
                    ).start()
                    if isinstance(fault, dict):
                        # The client waits until the authority owns the
                        # request, so the loss happens after the admission.
                        fault["release"].wait(30)
                    self.close_connection = True
                    return
                connection = http.client.HTTPConnection("127.0.0.1", proxy.authority, timeout=30)
                started = time.monotonic()
                try:
                    connection.request(self.command, self.path, body=body or None, headers={
                        k: v for k, v in self.headers.items() if k.lower() not in ("host", "connection")
                    })
                    response = connection.getresponse()
                    payload = None if path.path == "/global/event" else response.read()
                    if payload is not None:
                        record.update(bytes=len(payload), ms=round((time.monotonic() - started) * 1000, 1))
                        if fault == "drop":
                            record["status"] = "dropped-after-authority-response"
                            record["authorityStatus"] = response.status
                            return
                        if isinstance(fault, dict):
                            fault["captured"].set()
                            fault["release"].wait(25)
                        page = proxy.page
                        if page and path.path == page["route"] and "cursor=" in path.query:
                            page["captured"].set()
                            page["release"].wait(25)
                    record["status"] = response.status
                    if payload is not None and response.status >= 400:
                        record["body"] = payload[:400].decode(errors="replace")
                    self.send_response(response.status)
                    for key, value in response.getheaders():
                        if key.lower() not in ("transfer-encoding", "content-length", "connection", "server", "date"):
                            self.send_header(key, value)
                    self.send_header("Connection", "close")
                    if payload is not None:
                        self.send_header("Content-Length", str(len(payload)))
                    self.end_headers()
                    if payload is not None:
                        self.wfile.write(payload)
                        return
                    proxy.stream = self.connection
                    with proxy.lock:
                        if proxy.hold_next_stream:
                            proxy.hold_next_stream = False
                            proxy.held_stream = self.connection
                        proxy.readers.add(self.connection)
                        proxy.max_readers = max(proxy.max_readers, sum(
                            not self.peer_closed(reader) for reader in proxy.readers))
                    block = []
                    while line := response.readline():
                        if self.peer_closed(self.connection):
                            break
                        block.append(line)
                        if line not in (b"\n", b"\r\n"):
                            continue
                        # One event is the data lines it carries and the blank
                        # line that ends it. The block keeps that framing, so a
                        # deferred event can be written later without merging
                        # with the event that follows it.
                        events = []
                        for item in block:
                            if not item.startswith(b"data:"):
                                continue
                            try:
                                events.append(json.loads(item[5:]))
                            except json.JSONDecodeError:
                                continue
                        types = [event.get("payload", {}).get("type") for event in events]
                        complete = block
                        block = []
                        if any(item in proxy.drop_types for item in types):
                            proxy.suppressed += len(events)
                            continue
                        if any(item in proxy.defer_types for item in types):
                            proxy.deferred.setdefault(self.connection, []).append(complete)
                            continue
                        if proxy.held.is_set() or proxy.held_stream is self.connection:
                            proxy.suppressed += len(events)
                            continue
                        for event in events:
                            event_payload = event.get("payload", {})
                            properties = event_payload.get("properties", {})
                            identifiers = {**properties.get("part", {}), **properties}
                            proxy.events.append({
                                "type": event_payload.get("type"),
                                "eventID": event_payload.get("id"),
                                "location": event.get("directory"),
                                **{k: identifiers[k] for k in
                                   ("sessionID", "messageID", "assistantMessageID", "callID") if k in identifiers},
                            })
                        for item in complete:
                            self.wfile.write(item)
                            self.wfile.flush()
                        if any(item in proxy.flush_types for item in types):
                            # The deferred events follow the event that ended
                            # the run, so the client reads them out of order.
                            for deferred in proxy.deferred.pop(self.connection, []):
                                for item in deferred:
                                    self.wfile.write(item)
                                    self.wfile.flush()
                            continue
                        if proxy.hold_after_handshake and proxy.events and proxy.events[-1]["type"] == "server.connected":
                            proxy.hold_after_handshake = False
                            proxy.held_stream = self.connection
                    # A stream that ends without its last blank line still
                    # carries the event it wrote.
                    for item in block:
                        self.wfile.write(item)
                        self.wfile.flush()
                except (OSError, http.client.HTTPException) as error:
                    record["error"] = type(error).__name__
                finally:
                    with proxy.lock:
                        proxy.readers.discard(self.connection)
                    connection.close()

            @staticmethod
            def peer_closed(connection):
                try:
                    return bool(select.select([connection], [], [], 0)[0]) and not connection.recv(1, socket.MSG_PEEK)
                except OSError:
                    return True

            do_GET = do_POST = do_PATCH = do_PUT = do_DELETE = forward

        return Handler


def seed_history(database, session, sources):
    """Seed projected user messages only, after creating the session through HTTP."""
    now = int(time.time() * 1000) - 1000
    with sqlite3.connect(database, timeout=10) as connection:
        for index in range(128):
            source = sources[index % len(sources)]
            timestamp = now + index
            message = f"msg_{session}_{index:03}"
            label = f"baseline-{source}-{index:03}"
            if source == "v2":
                connection.execute(
                    "insert into session_message (id,session_id,type,seq,time_created,time_updated,data)"
                    " values (?,?,'user',?,?,?,?)",
                    # Real events start at positive sequence numbers and must land at the tail.
                    (message, session, index - 128, timestamp, timestamp,
                     json.dumps({"time": {"created": timestamp}, "text": label})),
                )
                continue
            connection.execute(
                "insert into message (id,session_id,time_created,time_updated,data) values (?,?,?,?,?)",
                (message, session, timestamp, timestamp, json.dumps({
                    "role": "user", "time": {"created": timestamp}, "agent": "build",
                    "model": {"providerID": "alpha", "modelID": "alpha-model"},
                })),
            )
            connection.execute(
                "insert into part (id,message_id,session_id,time_created,time_updated,data) values (?,?,?,?,?,?)",
                (f"prt_{session}_{index:03}", message, session, timestamp, timestamp,
                 json.dumps({"type": "text", "text": label})),
            )


def run(bun, root, phase1=False, phase2=False, phase3=False, phase4=False, phase5_clients=None, phase5_focus=False, ime_capture=None, phase6=False, plan30=False, plan32=False, worker=False, binary=None, previous=None):
    project, other = root / "project", root / "other"
    database = root / "fixture.db"
    state = root / "state"
    config = root / "config" / "opencode"
    for directory in (project, other, config, state, root / "tmp", root / "home"):
        directory.mkdir(parents=True)
    for directory in (project, other):
        subprocess.run(["git", "init", "-q", str(directory)], check=True)
    env = {k: os.environ[k] for k in ("PATH", "LANG") if k in os.environ}
    env.update(HOME=str(root), XDG_DATA_HOME=str(root / "data"), XDG_CACHE_HOME=str(root / "cache"),
               XDG_CONFIG_HOME=str(config.parent), XDG_STATE_HOME=str(state), TMPDIR=str(root / "tmp"),
               POSITRONIC_HOME=str(root / "home"), POSITRONIC_PROJECTS=str(root), EXPERIMENTAL_POSITRONIC="true",
               OPENCODE_DB=str(database), OPENCODE_DISABLE_MODELS_FETCH="true", OPENCODE_DISABLE_AUTOUPDATE="true",
               OPENCODE_DISABLE_DEFAULT_PLUGINS="true", npm_config_offline="true",
               OPENCODE_SERVER_PASSWORD=os.urandom(24).hex(), FIXTURE_ALPHA_KEY="test-alpha-key",
               **({"POSITRONIC_FIXTURE_TOOL_SETTLEMENT_TIMEOUT_MS": "5000"} if plan30 else {}),
               FIXTURE_BETA_KEY="test-beta-key", TERM="xterm-256color")
    command = [str(binary)] if binary else [bun, "run", "src/index.ts"]
    if binary:
        env["POSITRONIC_SKILL_ASSETS_DIR"] = str(binary.parent / "share/templates/global-skills")
    auth = chat.auth_headers(env["OPENCODE_SERVER_PASSWORD"])
    result = {}
    evidence = root / "result.json"

    def record(label, data):
        result[label] = data
        evidence.write_text(json.dumps(result, indent=2) + "\n")
        print(label, json.dumps(data, ensure_ascii=False), flush=True)

    with ExitStack() as stack:
        llm = stack.enter_context(listen(ToolLlm))
        settings = {
            "formatter": False, "lsp": False, "model": "alpha/alpha-model",
            "provider": {
                "alpha": chat.model_config("Alpha", "alpha-model", f"http://127.0.0.1:{llm}/alpha/v1"),
                "beta": chat.model_config("Beta", "beta-model", f"http://127.0.0.1:{llm}/beta/v1"),
            },
            "command": {"baseline": {"template": "baseline command"}},
            **({"permission": {"read": "allow", "edit": "allow", "bash": "allow", "external_directory": "ask"}} if plan30 else {}),
        }
        if plan30:
            for provider in settings["provider"].values():
                for model in provider["models"].values():
                    model["limit"] = {"context": 500000, "output": 500000}
        if phase4:
            settings["provider"]["beta"]["models"]["beta-model"]["variants"] = {"careful": {"fixture_variant_tag": "careful"}}
            settings["provider"]["beta"]["models"]["obsolete"] = {
                **settings["provider"]["beta"]["models"]["beta-model"], "id": "obsolete",
                "name": "Obsolete Model", "status": "deprecated",
            }
            settings["agent"] = {
                "phasefour": {"mode": "primary", "prompt": "Phase four fixture agent marker",
                              "description": "Phase four fixture agent"},
            }
        (config / "opencode.json").write_text(json.dumps(settings))
        (config / "tui.json").write_text(json.dumps({
            **({"plugin": [Path(__file__).resolve().with_name("tui-mounted-rows.ts").as_uri()]} if phase5_focus else {}),
            "keybinds": {"prompt_stash": "ctrl+o", "prompt_stash_pop": "ctrl+e", "messages_last": "ctrl+q",
                         **({"session_quick_switch_1": "ctrl+o", "session_quick_switch_2": "ctrl+s",
                             "session_interrupt": "escape,ctrl+t", "variant_cycle": "none", "prompt_stash": "none"} if phase1 else {}),
                         **({"command_list": "ctrl+p", "messages_page_down": "ctrl+f",
                             "messages_page_up": "pageup,ctrl+b" if plan30 or plan32 else "ctrl+b"} if phase3 or phase4 or phase5_clients or phase6 or plan30 or plan32 else {})},
        }))
        if plan30:
            home_config = root / ".config" / "opencode"
            home_config.mkdir(parents=True, exist_ok=True)
            (home_config / "tui.json").write_text((config / "tui.json").read_text())
        port = chat.free_port()
        log = stack.enter_context((root / "authority.log").open("w"))
        worker_tui = None
        if worker:
            worker_tui = Attach(command, port, project, env, None, root / "worker.ansi", worker=True)
            authority = worker_tui.child
            stack.callback(worker_tui.close)
        else:
            authority = subprocess.Popen(
                [*command, "serve", "--hostname", "127.0.0.1", "--port", str(port)],
                cwd=APP, env=env, stdout=log, stderr=subprocess.STDOUT,
            )

        def stop_authority():
            if authority.poll() is None:
                authority.terminate()
                try:
                    authority.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    authority.kill()
                    authority.wait(timeout=5)

        stack.callback(stop_authority)
        proxy = Proxy(port)
        proxy_port = stack.enter_context(listen(proxy.handler()))
        peer = Proxy(port)
        peer_port = stack.enter_context(listen(peer.handler()))
        proxies = {"attach1": proxy, "attach2": peer}
        stack.callback(lambda: (root / "traffic.json").write_text(json.dumps({
            name: {"http": item.calls, "sse": item.events} for name, item in proxies.items()
        }, indent=2) + "\n"))

        def request(path, payload=None, directory=project, expected=200, method=None, timeout=15):
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
            started = time.monotonic()
            try:
                connection.request(method or ("GET" if payload is None else "POST"), path,
                                   json.dumps(payload) if payload is not None else None,
                                   {**auth, "x-opencode-directory": str(directory), "Content-Type": "application/json"})
                response = connection.getresponse()
                data = response.read()
                assert response.status == expected, (path, response.status, data[:800])
                return (json.loads(data) if data else None, response.getheader("x-next-cursor"),
                        len(data), round((time.monotonic() - started) * 1000, 1))
            finally:
                connection.close()

        def healthy():
            if authority.poll() is not None:
                raise AssertionError(f"authority exited {authority.returncode}; see authority.log")
            try:
                return request("/global/health")[0]
            except OSError:
                return None

        record("authority", wait_for(healthy, "authority failed startup", 45))

        restarted = []

        def restart_authority():
            """Stop the authority and start another one on the same port.

            The database, the projects and the configuration stay the same, so
            the records the previous authority left behind survive the restart.
            """
            nonlocal authority
            # The authority disappears without a chance to close the records it
            # owns, so the record of a running attempt stays behind as an orphan.
            if authority.poll() is None:
                authority.kill()
                authority.wait(timeout=10)
            log = stack.enter_context((root / f"authority-restart-{len(restarted)}.log").open("w"))
            restarted.append(log)
            authority = subprocess.Popen(
                [*command, "serve", "--hostname", "127.0.0.1", "--port", str(port)],
                cwd=APP, env=env, stdout=log, stderr=subprocess.STDOUT,
            )
            wait_for(healthy, "the restarted authority failed startup", 60)
            return authority
        sessions = {}
        for label, sources in (() if phase1 or phase4 or phase6 or plan30 else (("legacy", ("v1",)), ("v2", ("v2",)), ("mixed", ("v1", "v2")))):
            session = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
            sessions[label] = session
            seed_history(database, session, sources)
            reads = {}
            for source, route, cursor_key in (
                ("v1", f"/session/{session}/message", "before"),
                ("v2", f"/api/session/{session}/message", "cursor"),
            ):
                cursor = None
                ids = []
                pages = []
                for _ in range(4):
                    params = {"limit": 15}
                    if cursor:
                        params[cursor_key] = cursor
                    payload, cursor, count, elapsed = request(route + "?" + urlencode(params))
                    page = payload if source == "v1" else payload["data"]
                    if source == "v2":
                        cursor = payload["cursor"].get("next")
                    page_ids = [row["info"]["id"] if source == "v1" else row["id"] for row in page]
                    ids.extend(reversed(page_ids) if source == "v1" else page_ids)
                    pages.append({"rows": len(page), "first": next(iter(page_ids), None),
                                  "last": page_ids[-1] if page_ids else None, "bytes": count,
                                  "ms": elapsed, "nextCursor": bool(cursor)})
                    if not cursor:
                        break
                expected_ids = [f"msg_{session}_{index:03}" for index in range(127, -1, -1)
                                if sources[index % len(sources)] == source][:60]
                assert ids == expected_ids, (label, source, ids)
                reads[source] = pages
            record(f"history-{label}", {"session": session, "http": 200, "pages": reads})

        def attach(proxy_port, session, name, shared=False, directory=project, tabs=(), settings=None, app=APP, width=120, ready="Alpha"):
            client_env = env.copy()
            if not shared:
                client_env["XDG_STATE_HOME"] = str(root / ("state-" + name))
            if tabs or settings:
                preferences = Path(client_env["XDG_STATE_HOME"]) / "opencode"
                preferences.mkdir(parents=True, exist_ok=True)
                (preferences / "session.json").write_text(json.dumps({"pinned": tabs}))
                (preferences / "kv.json").write_text(json.dumps({"session_tabs_enabled": bool(tabs), **(settings or {})}))
            if phase5_focus:
                client_env["FIXTURE_MOUNTED_ROWS"] = str(root / (name + "-rows.json"))
            client = Attach(command, proxy_port, directory, client_env, session, root / (name + ".ansi"), app=app, width=width)
            stack.callback(client.close)
            if ready:
                assert client.visible(ready, seconds=45), f"{name}: fixture model did not render (exit {client.child.poll()})"
            return client

        session = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
        session_api = f"/api/session/{session}"
        legacy_api = f"/session/{session}"
        found = request(session_api, directory=other)[0]["data"]
        assert found["location"]["directory"] == str(project)
        def has_fixture_models():
            catalog = request("/api/model?" + urlencode({"location[directory]": str(project)}))[0]
            return {"alpha", "beta"} <= {item["providerID"] for item in catalog["data"]}

        wait_for(has_fixture_models, "fixture model catalog did not populate", 45)
        if plan30:
            from plan30_phase6 import qualify
            note = root / "plan30-external-note.txt"
            qualify(root, project, note, request, lambda _port, session, name, **kwargs: attach(proxy_port, session, name, **kwargs), record, proxy, database, seed_history)
            return

        if plan32:
            from plan32_phase0 import qualify
            qualify(root, project, other, request, lambda _port, session, name, **kwargs: attach(proxy_port, session, name, **kwargs), record, proxy, database, bun, restart=restart_authority)
            return

        if phase6:
            from tui_harmonization_phase6 import qualify
            seed_history(database, session, ("v1", "v2"))
            if binary:
                commands = {row["name"]: row["template"] for row in request("/command")[0]}
                assets = Path(env["POSITRONIC_SKILL_ASSETS_DIR"])
                for command_name, skill_name in (("project-create", "project-bootstrap"), ("skill-create", "skill-creator")):
                    content = (assets / skill_name / "SKILL.md").read_text()
                    assert content.strip() and commands[command_name].endswith(content), skill_name
                record("packaged-assets", {"commandTemplates": ["project-create", "skill-create"]})
            qualify(stack, root, project, other, request, attach, record, proxy, peer, proxy_port,
                    peer_port, session, worker_tui, previous, env, stop_authority)
            return

        if phase1:
            from tui_harmonization_phase1 import qualify
            qualify(stack, root, project, other, request, attach, record, proxies, proxy_port, peer_port, session, database)
            return

        if phase2:
            from tui_harmonization_phase2 import qualify
            qualify(stack, root, project, other, request, attach, record, proxies, peer_port, sessions["mixed"],
                    Proxy, listen, chat, wait_for, viewport_markers)
            return

        if phase3:
            from tui_harmonization_phase3 import qualify
            qualify(project, other, request, attach, record, proxy, proxy_port, sessions, wait_for, viewport_markers, rss_kib, chat, MODEL)
            return

        if phase4:
            from tui_harmonization_phase4 import qualify
            qualify(root, project, request, attach, record, proxies, proxy_port, peer_port, session,
                    chat, wait_for, viewport_markers)
            return

        if phase5_focus:
            for label, app in phase5_clients:
                name = f"phase5-focus-{label}"
                client = attach(proxy_port, sessions["mixed"], name, app=app)
                rows_file = root / (name + "-rows.json")

                def rows(width):
                    def sample():
                        try:
                            row = json.loads(rows_file.read_text())
                        except (FileNotFoundError, json.JSONDecodeError):
                            return None
                        return row if width - 20 < row.get("width", 0) <= width else None

                    measured = wait_for(sample, f"{label}: no transcript layout sample at width {width}")
                    assert measured["mountedRows"] > measured["viewportRows"], measured
                    return measured

                assert client.visible("baseline-v2-127")
                wide_rows = rows(120)
                offset = len(client.output)
                fcntl.ioctl(client.master, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 90, 0, 0))
                client.child.send_signal(signal.SIGWINCH)
                assert client.visible("baseline-v2-127", offset)
                narrow_rows = rows(90)
                stash = root / ("state-" + name) / "opencode/prompt-stash.jsonl"
                client.send(b"/base")
                assert client.visible("/baseline")
                offset = len(client.output)
                client.send(b"\t")
                assert client.visible("line ", offset), label
                client.send(b"\x1b")
                time.sleep(.1)
                client.send(b"\x0f")
                wait_for(lambda: stash.exists() and json.loads(stash.read_text().splitlines()[-1])["input"].startswith("/baseline"),
                         f"{label}: autocomplete was not accepted")

                pasted = "first line\n界 second line\nthird line"
                offset = len(client.output)
                client.paste(pasted)
                assert client.visible("Pasted ~3 lines", offset)
                client.send(b"\x01prefix \x0f")

                def pasted_part():
                    entry = json.loads(stash.read_text().splitlines()[-1])
                    return next((part for part in entry["parts"] if part.get("text") == pasted), None)

                part = wait_for(pasted_part, f"{label}: summarized paste lost its extmark")
                assert part["source"]["text"]["start"] == len("prefix "), part

                for command_title, title, close in (
                    ("Journal Navigator", "Journal Navigator", b"\x1b"),
                    ("Agent Harness", "Agent Harness", b"\x1b"),
                    ("Projects Navigator", "Projects Navigator", b"\x1b"),
                    ("MCP Navigator", "MCP ›", b"q"),
                ):
                    offset = len(client.output)
                    client.send(b"\x10")
                    assert client.visible("Commands", offset), (label, title)
                    offset = len(client.output)
                    client.send(f"Open {command_title}".encode())
                    assert client.visible(f"Open {command_title}", offset), (label, title)
                    offset = len(client.output)
                    client.send(b"\r")
                    assert client.visible(title, offset, seconds=10), (label, title)
                    offset = len(client.output)
                    client.send(close)
                    assert client.visible("Alpha", offset, seconds=10), (label, title)
                    offset = len(client.output)
                    client.send(b"phasefive-focus")
                    assert client.visible("phasefive-focus", offset), (label, title)
                    client.send(b"\x15")
                if ime_capture:
                    ime_bytes = ime_capture.read_bytes()
                    assert ime_bytes.endswith(b"\r") and ime_bytes[:-1].decode() == "你好"
                    target = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
                    ime_client = attach(proxy_port, target, f"phase5-ime-{label}", app=app)
                    ime_client.send(ime_bytes)
                    def composed_user_message():
                        history = request(f"/api/session/{target}/message")[0]["data"]
                        return any(message["type"] == "user" and message["text"] == "你好" for message in history)

                    wait_for(composed_user_message, f"{label}: composed text did not reach durable history")
                    ime_client.close()
                record(name, {"mounted": [wide_rows, narrow_rows], "imeReplay": bool(ime_capture), "autocomplete": "/baseline", "extmark": part["source"]["text"],
                              "focusReturned": ["Journal", "Agent Harness", "Projects", "MCP"]})
                client.close()
            return

        if phase5_clients:
            from statistics import median

            for label, app in phase5_clients:
                for width in (120, 90):
                    timings = []
                    for attempt in range(6):
                        name = f"phase5-{label}-{width}-{attempt}"
                        client = attach(proxy_port, sessions["mixed"], name, app=app, width=width)
                        assert client.visible("baseline-v2-127")
                        offset = len(client.output)
                        started = time.monotonic()
                        client.paste("phasefive-paste\n界 phasefive-wide")
                        assert all(client.visible(marker, offset) for marker in
                                   ("phasefive-paste", "界", "phasefive-wide")), name
                        timings.append(round((time.monotonic() - started) * 1000, 1))
                        client.send(b"\x0f")
                        stash = root / ("state-" + name) / "opencode/prompt-stash.jsonl"
                        wait_for(lambda: stash.exists() and "界 phasefive-wide" in stash.read_text(),
                                 f"{name}: remapped stash failed")
                        offset = len(client.output)
                        client.send(b"\x05")
                        assert client.visible("phasefive-wide", offset), name
                        client.close()
                    record(f"phase5-{label}-{width}", {"pasteMs": timings[1:],
                           "medianPasteMs": median(timings[1:]), "stashRestored": True})
                client = attach(proxy_port, sessions["mixed"], f"phase5-{label}-resize", app=app)
                assert client.visible("baseline-v2-127")
                client.send(b"\x07")
                assert client.visible("Older history")
                anchor = viewport_markers(bytes(client.output))[0]
                offset = len(client.output)
                started = time.monotonic()
                fcntl.ioctl(client.master, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 90, 0, 0))
                client.child.send_signal(signal.SIGWINCH)
                screen = wait_for(lambda: len(client.output) > offset and
                                  (markers := viewport_markers(bytes(client.output), width=90)) and
                                  markers[0] == anchor and markers, f"{label}: resize changed reading anchor")
                resize_ms = round((time.monotonic() - started) * 1000, 1)
                client.send(b"\x1b[<65;40;14M" * 4)
                scrolled = wait_for(lambda: (markers := viewport_markers(bytes(client.output), width=90)) and
                                    markers != screen and markers, f"{label}: mouse wheel did not scroll")
                record(f"phase5-{label}-resize", {"anchor": anchor, "resizeMs": resize_ms,
                       "visibleMarkers": len(screen), "afterWheel": scrolled[0]})
                client.close()
            return

        left = attach(proxy_port, session, "left", shared=True)
        left.send(b"baseline-stash-original")
        assert left.visible("baseline-stash-original")
        left.send(b"\x0f")
        stash_path = state / "opencode/prompt-stash.jsonl"

        def stashed():
            return [json.loads(line)["input"] for line in stash_path.read_text().splitlines()] if stash_path.exists() else []

        wait_for(lambda: stashed() == ["baseline-stash-original"], "initial stash did not persist")
        right = attach(peer_port, session, "right", shared=True)
        wait_for(lambda: any(c["route"] == legacy_api + "/message" and c.get("status") == 200 for c in peer.calls),
                 "second TUI did not load session")
        left.send(b"baseline-stash-appended")
        assert left.visible("baseline-stash-appended")
        left.send(b"\x0f")
        wait_for(lambda: stashed() == ["baseline-stash-original", "baseline-stash-appended"],
                 "second stash did not append")
        right.send(b"\x05")
        restored_stash = right.visible("baseline-stash-original", seconds=5)
        time.sleep(.3)
        record("shared-stash", {"restoredOriginalInSecondClient": restored_stash,
                                "diskAfterSecondClientPop": stashed()})
        right.send(b"\x03")
        assert right.child.poll() is None, "clear command unexpectedly closed observer"
        wait_for(lambda: any(e["type"] == "server.connected" for e in proxy.events), "initial SSE handshake")
        record("scope", {"session": session, "location": found["location"],
                         "fromOtherDirectory": 200, "processRssKiB": {
                             "authority": rss_kib(authority.pid), "attach1": rss_kib(left.child.pid),
                             "attach2": rss_kib(right.child.pid),
                         }})

        scenario = chat.stream_scenario("alpha-turn", "alpha")
        stack.callback(scenario["gate"].set)
        chat.Llm.next_scenario = scenario
        left.submit("baseline-v2-interrupt")
        assert left.visible(chat.MARK["alpha-turn"][0], seconds=20), "V2 streamed chunk missing"
        active = wait_for(lambda: request("/api/session/active")[0]["data"].get(session), "V2 ownership missing")
        left.send(b"\x1b")
        time.sleep(.35)
        left.send(b"\x1b")
        abort = wait_for(lambda: next((c for c in proxy.calls if c["route"] == legacy_api + "/abort"
                                      and "status" in c), None), "two Esc did not call abort")
        still_active = session in request("/api/session/active")[0]["data"]
        request(session_api + "/interrupt", {}, expected=204)
        wait_for(lambda: session not in request("/api/session/active")[0]["data"], "V2 interrupt did not release owner")
        scenario["gate"].set()
        messages = request(session_api + "/message")[0]["data"]
        admitted = next((e for e in proxy.events if e["type"] == "session.next.prompt.admitted"
                         and e.get("sessionID") == session), None)
        record("interrupt-v2", {"session": session, "admission": next(
            (c for c in proxy.calls if c["route"] == session_api + "/prompt"), None),
            "activeOwner": active, "esc": abort, "activeAfterEsc": still_active, "v2Interrupt": 204,
            "messageIDs": [message["id"] for message in messages], "admittedEvent": admitted,
            "eventOrder": [e["type"] for e in proxy.events if e.get("sessionID") == session]})

        offset = len(proxy.calls)
        left.send(b"!")
        left.submit("sleep 15; printf baseline-legacy-completed")
        shell_route = legacy_api + "/shell"
        wait_for(lambda: any(c["route"] == shell_route for c in proxy.calls[offset:]), "legacy shell not dispatched")
        legacy_busy = wait_for(lambda: request("/session/status")[0].get(session), "legacy ownership missing")
        assert legacy_busy["type"] == "busy"
        assert session not in request("/api/session/active")[0]["data"]
        left.send(b"\x1b")
        time.sleep(.35)
        left.send(b"\x1b")
        legacy_abort = wait_for(lambda: next((c for c in proxy.calls[offset:] if c["route"] == legacy_api + "/abort"
                                             and "status" in c), None), "legacy Esc did not call abort")
        wait_for(lambda: request("/session/status")[0].get(session, {}).get("type", "idle") == "idle",
                 "legacy executor stayed busy after abort")
        legacy_messages = request(legacy_api + "/message")[0]
        record("interrupt-legacy", {"session": session, "legacyOwner": legacy_busy, "activeV2": False,
                                    "esc": legacy_abort, "messageIDs": [row["info"]["id"] for row in legacy_messages]})

        durable = chat.Events(database)
        stack.callback(durable.stop.set)
        note = root / "plan29-external-note.txt"
        note.write_text("baseline-tool-content")
        following = chat.stream_scenario("beta-restore-turn", "alpha")
        following["gate"].set()
        chat.Llm.next_scenario = {"kind": "tool", "file": note, "following": following}
        left_start, right_start = len(left.output), len(right.output)
        left.submit("baseline-v2-tool")
        call = wait_for(lambda: next(iter(durable.of_type("session.next.tool.called", session)), None),
                        "tool call not durably projected", 20)["properties"]
        tool_started = time.monotonic()
        assert right.visible("Permission required", right_start, seconds=12), "peer permission screen missing"
        active_messages = request(session_api + "/message")[0]["data"]
        active_parts = [part.get("state", {}).get("status") for message in active_messages
                        for part in message.get("content", []) if part["type"] == "tool"]
        before = left.visible(note.name, left_start, seconds=.5)
        for _ in range(3):
            right.send(b"\r")
            if durable.wait(lambda _: durable.of_type("session.next.tool.success", session), timeout=4):
                break
        else:
            raise AssertionError("permission reply from peer did not settle the tool")
        elapsed = round(time.monotonic() - tool_started, 2)
        wait_for(lambda: session not in request("/api/session/active")[0]["data"], "tool turn did not settle")
        reopened = attach(peer_port, session, "reopened")
        record("tool-v2", {"session": session, "call": {k: call.get(k) for k in
                             ("assistantMessageID", "callID", "tool")}, "secondsCalledToSuccess": elapsed,
                             "httpToolStatesWhileActive": active_parts, "noteVisibleBeforeSettlement": before,
                             "noteVisibleInOriginalAttach": left.visible(note.name, left_start),
                             "noteVisibleAfterReopen": reopened.visible(note.name),
                             "delivered": [event["type"] for event in proxy.events if
                                           event["type"] and ".tool." in event["type"] and
                                           event.get("sessionID") == session]})

        offsets = len(left.output), len(right.output)
        request(session_api + "/model", {"model": {"providerID": "beta", "id": "beta-model"}}, expected=204)
        model_labels = [client.visible("Beta", offset) for client, offset in zip((left, right), offsets)]
        beta = chat.stream_scenario("beta-turn", "beta")
        beta["gate"].set()
        before_provider = len(chat.Llm.calls)
        chat.Llm.next_scenario = beta
        right.submit("baseline-second-client-model")
        wait_for(lambda: len(chat.Llm.calls) > before_provider, "model selection did not reach provider")
        provider = chat.Llm.calls[before_provider]
        assert right.visible(chat.MARK["beta-turn"][1], seconds=20), "model selection turn did not finish"
        record("model-selection", {"session": session, "renderedBeta": model_labels,
                                   "stored": request(session_api)[0]["data"]["model"],
                                   "providerPath": provider["path"], "providerModel": provider["body"]["model"]})

        proxy.held.set()
        silence_start = time.monotonic()
        connections = sum(c["route"] == "/global/event" for c in proxy.calls)
        request(session_api + "/model", {"model": MODEL}, expected=204)

        for status, suffix, line in ((409, "shell", "!printf baseline-shell-error"),
                                     (500, "command", "/baseline baseline-argument"),
                                     ("drop", "shell", "!printf baseline-shell-drop")):
            route = legacy_api + "/" + suffix
            offset = len(peer.calls)
            peer.faults[route] = status
            if suffix == "shell":
                right.send(b"!")
                right.submit(line[1:])
            else:
                right.submit(line)
            observation = wait_for(lambda: next((c for c in peer.calls[offset:] if c["route"] == route
                                                and "status" in c), None), f"missing {suffix} with {status}")
            time.sleep(.4)
            followup = len(right.output)
            right.send(b"\x1b[A")
            recalled = right.visible(line.removeprefix("!"), followup, seconds=1)
            if recalled:
                right.send(b"\x03")
                if suffix == "shell":
                    right.send(b"\x1b")
                    time.sleep(.15)
            record(f"send-{status}", {"call": observation, "routedRequests": sum(
                c["route"] == route for c in peer.calls[offset:]), "session": session,
                "recallFromHistory": recalled})

        mixed = attach(peer_port, sessions["mixed"], "mixed")
        assert mixed.visible("baseline-v2-127"), "true tail marker missing from initial viewport"
        pages = []
        for page in range(3):
            offset = len(peer.calls)
            mixed.send(b"\x07")
            wait_for(lambda: any("cursor=" in c["query"] and "ms" in c for c in peer.calls[offset:]),
                     f"previous page {page + 1} not served")
            time.sleep(.25)
            pages.append({"viewport": viewport_markers(bytes(mixed.output)),
                          "requests": [c for c in peer.calls[offset:] if "message" in c["route"]]})
        offset = len(peer.calls)
        mixed.send(b"\x11")
        time.sleep(.4)
        record("pagination-pty", {"session": sessions["mixed"], "steps": 3,
                                 "pages": pages,
                                 "afterLast": viewport_markers(bytes(mixed.output)),
                                 "historyRequestsAfterLast": [c for c in peer.calls[offset:] if "/message" in c["route"]]})

        offset = len(reopened.output)
        reopened.paste("baseline-colagem\n界 baseline-linha")
        pasted = [reopened.visible(marker, offset) for marker in ("baseline-colagem", "界", "baseline-linha")]
        offset = len(reopened.output)
        started = time.monotonic()
        fcntl.ioctl(reopened.master, termios.TIOCSWINSZ, struct.pack("HHHH", 28, 90, 0, 0))
        reopened.child.send_signal(signal.SIGWINCH)
        try:
            wait_for(lambda: len(reopened.output) > offset and b"\x1b[28;" in reopened.output[offset:],
                     "no row 28 emitted after resize", 3)
            resize_ms = round((time.monotonic() - started) * 1000, 1)
        except AssertionError:
            resize_ms = None
        record("renderer-pty", {"pasteMarkers": pasted, "resizeRow28Ms": resize_ms, "dimensions": [[120, 32], [90, 28]]})

        minimum = silence_start + 47
        while time.monotonic() < minimum:
            time.sleep(.1)
        during = sum(c["route"] == "/global/event" for c in proxy.calls)
        cut_at = time.monotonic()
        connected = sum(e["type"] == "server.connected" for e in proxy.events)
        proxy.held.clear()
        proxy.disconnect()
        wait_for(lambda: sum(e["type"] == "server.connected" for e in proxy.events) > connected,
                 "no new SSE handshake after explicit EOF", 20)
        record("silent-sse", {"secondsUntilEof": round(cut_at - silence_start, 2),
                             "newHandshakeMs": round((time.monotonic() - cut_at) * 1000, 1),
                             "connectionsBefore": connections, "connectionsWhileSilent": during,
                             "connectionsAfterEof": sum(c["route"] == "/global/event" for c in proxy.calls),
                             "suppressedEventFrames": proxy.suppressed})

        race_proxy = Proxy(port)
        proxies["delayed-page"] = race_proxy
        race_port = stack.enter_context(listen(race_proxy.handler()))
        race_session = sessions["mixed"]
        race_route = f"/api/session/{race_session}/message"
        racer = attach(race_port, race_session, "delayed-page")
        assert racer.visible("baseline-v2-127"), "delayed-page initial window did not render"
        page = {"route": race_route, "captured": threading.Event(), "release": threading.Event()}
        race_proxy.page = page
        stack.callback(page["release"].set)
        racer.send(b"\x07")
        assert page["captured"].wait(12), "previous page was not captured before response"
        race_turn = chat.stream_scenario("alpha-turn", "alpha")
        race_turn["gate"].set()
        chat.Llm.next_scenario = race_turn
        admitted_id = "msg_plan29_delayed_page"
        request(f"/api/session/{race_session}/prompt",
                {"id": admitted_id, "prompt": {"text": "baseline-delayed-page-turn"}, "resume": True}, directory=other)
        final = chat.MARK["alpha-turn"][1]
        assert racer.visible(final, seconds=20), "live state did not reach attach while previous page was held"
        wait_for(lambda: race_session not in request("/api/session/active")[0]["data"], "race turn did not settle")
        offset = len(race_proxy.calls)
        cut_at = time.monotonic()
        race_proxy.disconnect()
        wait_for(lambda: any(c["route"] == race_route and "cursor=" not in c["query"] and c.get("status") == 200
                             for c in race_proxy.calls[offset:]), "reconnect did not rehydrate the newest page", 20)
        restored_ms = round((time.monotonic() - cut_at) * 1000, 1)
        time.sleep(.3)
        viewport_before_release = viewport_markers(bytes(racer.output))
        page["release"].set()
        time.sleep(.5)
        viewport_after_release = viewport_markers(bytes(racer.output))
        server_tail = request(race_route + "?limit=15")[0]["data"]
        assert any(row["id"] == admitted_id for row in server_tail), "race message missing from server tail"
        record("delayed-page", {"session": race_session, "message": admitted_id, "pageCaptured": True,
                                "liveResultBeforeReconnect": True, "rehydratedAfterEofMs": restored_ms,
                                "viewportBeforeRelease": viewport_before_release,
                                "viewportAfterRelease": viewport_after_release,
                                "serverStillHasAdmittedMessage": True})
        for name, client in (("attach1", left), ("attach2", right), ("mixed", mixed)):
            record(name, {"rssKiB": rss_kib(client.child.pid), "ptyBytes": len(client.output)})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", default=shutil.which("bun"))
    phase = parser.add_mutually_exclusive_group()
    phase.add_argument("--phase1", action="store_true")
    phase.add_argument("--phase2", action="store_true")
    phase.add_argument("--phase3", action="store_true")
    phase.add_argument("--phase4", action="store_true")
    phase.add_argument("--phase5", action="store_true")
    phase.add_argument("--phase5-focus", action="store_true")
    phase.add_argument("--phase6", action="store_true")
    phase.add_argument("--plan30", action="store_true")
    phase.add_argument("--plan32", action="store_true")
    parser.add_argument("--worker", action="store_true", help="use the local worker as the Phase 6 authority")
    parser.add_argument("--release", type=Path, help="native candidate release directory for Phase 6")
    parser.add_argument("--previous-release", type=Path, help="native rollback release directory for Phase 6")
    parser.add_argument("--candidate", type=Path, help="candidate checkout root for Phase 5")
    parser.add_argument("--ime-capture", type=Path, help="raw terminal bytes from the isolated IME run")
    args = parser.parse_args()
    if (args.worker or args.release or args.previous_release) and not args.phase6:
        parser.error("--worker, --release and --previous-release require --phase6")
    if args.previous_release and (not args.release or args.worker):
        parser.error("--previous-release requires a candidate release and standalone authority")
    if args.ime_capture and not args.phase5_focus:
        parser.error("--ime-capture requires --phase5-focus")
    if args.candidate and not (args.phase5 or args.phase5_focus):
        parser.error("--candidate requires --phase5 or --phase5-focus")
    clients = [("baseline", APP)] if args.phase5 or args.phase5_focus else None
    if clients is not None and args.candidate:
        clients.append(("candidate", args.candidate.resolve(strict=True) / "packages/opencode"))
    assert args.bun and subprocess.check_output([args.bun, "--version"], text=True).strip() == "1.4.2"
    root = Path(tempfile.mkdtemp(prefix="positronic-plan29-"))
    print(f"Fixture evidence: {root}", flush=True)
    run(str(Path(args.bun).resolve()), root, phase1=args.phase1, phase2=args.phase2, phase3=args.phase3, phase4=args.phase4,
        phase5_clients=clients, phase5_focus=args.phase5_focus, ime_capture=args.ime_capture, phase6=args.phase6,
        plan30=args.plan30, plan32=args.plan32,
        worker=args.worker, binary=(args.release / "opencode").resolve(strict=True) if args.release else None,
        previous=args.previous_release.resolve(strict=True) if args.previous_release else None)


if __name__ == "__main__":
    main()
