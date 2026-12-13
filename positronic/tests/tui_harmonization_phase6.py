"""Drive an integrated session and optionally reopen candidate state with an older release."""

import http.client
import json
import sqlite3
import subprocess
import threading
import time

from __main__ import Attach, MODEL, chat, viewport_markers, wait_for


def switch(client, session, tail):
    offset = len(client.output)
    client.send(b"\x18")
    time.sleep(.1)
    client.send(b"l")
    assert client.visible("Sessions", offset)
    time.sleep(.2)
    client.paste(session)
    time.sleep(.5)
    client.send(b"\r")
    assert client.visible(tail, offset, seconds=10), tail


def qualify(stack, root, project, other, request, attach, record, proxy, peer, port, peer_port,
            session, worker, previous, env, stop_authority):
    api = f"/api/session/{session}"
    legacy = f"/session/{session}"
    left = worker or attach(port, session, "integrated", shared=True)
    right = attach(peer_port, session, "peer")
    if worker:
        assert left.visible("Alpha", seconds=30)
        switch(left, session, "baseline-v2-127")
    assert left.visible("baseline-v2-127")
    assert right.visible("baseline-v2-127")

    def active(target=session):
        return request("/api/session/active")[0]["data"].get(target)

    def held_turn(name):
        scenario = chat.stream_scenario(name, "alpha")
        stack.callback(scenario["gate"].set)
        return scenario

    note = root / "phase6-external-note.txt"
    note.write_text("phase6-tool-result")
    following = held_turn("beta-restore-turn")
    chat.Llm.next_scenario = {"kind": "tool", "file": note, "following": following}
    left.submit("phase6-integrated-prompt")
    assert left.visible(note.name, seconds=20)
    assert right.visible("Permission required", seconds=15)
    running = [part for message in request(api + "/message")[0]["data"]
               for part in message.get("content", []) if part["type"] == "tool"]
    assert running[0]["state"]["status"] == "running", running
    if worker:
        # The optional HTTP listener and the embedded RPC handler have separate
        # Location graphs. Keep the worker interaction on the embedded route.
        assert left.visible("Permission required")
    for _ in range(3):
        (left if worker else right).send(b"\r")
        if left.visible(chat.MARK["beta-restore-turn"][0], seconds=3):
            break
    else:
        raise AssertionError("peer permission did not resume the provider")

    parallel = request("/api/session", {"location": {"directory": str(other)}, "model": MODEL})[0]["data"]["id"]
    request(f"/session/{parallel}", {"title": "Phase6 other project"}, directory=other, method="PATCH")
    second = attach(port, parallel, "parallel", directory=other)
    concurrent = held_turn("alpha-turn")
    chat.Llm.next_scenario = concurrent
    second.submit("phase6-parallel-prompt")
    assert second.visible(chat.MARK["alpha-turn"][0], seconds=20)
    assert active(parallel)
    if not worker:
        assert active()
    durable = chat.Events(root / "fixture.db")
    stack.callback(durable.stop.set)
    offset = len(left.output)
    left.send(b"\x1b")
    assert left.visible("again to interrupt", offset)
    left.send(b"\x1b")
    if worker:
        wait_for(lambda: any("interrupt" in json.dumps(event["properties"]).lower()
                             for event in durable.of_type("session.next.step.failed", session)),
                 "embedded worker did not durably interrupt the provider")
    else:
        wait_for(lambda: not active(), "original drain remained active")
    assert active(parallel), "interrupt also stopped the parallel session"
    following["gate"].set()
    concurrent["gate"].set()
    wait_for(lambda: not active(parallel), "parallel session did not settle")
    record("integrated-execution", {"liveTool": note.name, "permissionClient": "worker" if worker else "peer",
                                   "interruptedOnlyOriginal": True, "parallelLocation": str(other)})

    # The remote peer observes an EOF while the same authority keeps accepting work.
    wait_for(lambda: peer.stream is not None, "peer SSE missing")
    old_stream = peer.stream
    peer.disconnect()
    right_offset = len(right.output)
    recovered = held_turn("beta-restore-turn")
    recovered["gate"].set()
    chat.Llm.next_scenario = recovered
    left.submit("phase6-reconnect-prompt")
    assert right.visible(chat.MARK["beta-restore-turn"][1], right_offset, seconds=20)
    assert peer.stream is not old_stream
    messages = request(api + "/message")[0]["data"]
    assert sum(row.get("text") == "phase6-reconnect-prompt" for row in messages) == 1

    left.send(b"\x07")
    assert left.visible("Older history", seconds=10)
    tail_at = len(left.output)
    left.send(b"\x11")
    assert left.visible(chat.MARK["beta-restore-turn"][1], tail_at, seconds=10)
    draft = "phase6-returning-draft"
    left.send(draft.encode())
    assert left.visible(draft)
    switch(left, parallel, "Phase6 other project")
    switch(left, session, draft)
    left.send(b"\x03")
    wait_for(lambda: not viewport_markers(bytes(left.output), pattern=draft), "restored draft did not clear")

    shell_at = len(left.output)
    left.send(b"!")
    assert left.visible("Shell", shell_at), "shell mode did not activate"
    left.submit("printf phase6-legacy-shell")
    wait_for(lambda: any(row["row"] >= 27 for row in viewport_markers(bytes(left.output), pattern=r"\bBuild\b")),
             "shell response did not restore normal prompt mode")
    wait_for(lambda: any("phase6-legacy-shell" in json.dumps(row.get("parts"))
                         and row["info"]["role"] == "assistant" for row in request(legacy + "/message")[0]),
             "legacy shell output was not persisted")
    wait_for(lambda: session not in request("/session/status")[0], "legacy shell did not settle")
    # A local slash changes the view preference without posting a server command.
    prefs = root / "state/opencode/kv.json"
    left.submit("/grouped-history")
    wait_for(lambda: prefs.exists() and json.loads(prefs.read_text()).get("grouped_history") is True,
             "local slash did not enable grouped history")
    if not worker:
        assert not any(call["route"] == legacy + "/command" for call in proxy.calls)
    offset = len(left.output)
    remote = held_turn("alpha-turn")
    remote["gate"].set()
    chat.Llm.next_scenario = remote
    left.submit("/baseline phase6-server-slash")
    if worker:
        worker_outcome = wait_for(lambda: next((marker for marker in (
            chat.MARK["alpha-turn"][1], "Server command outcome uncertain (HTTP 500)"
        ) if marker.encode() in left.output[offset:]), None), "worker did not report the server slash outcome", 25)
        if worker_outcome != chat.MARK["alpha-turn"][1]:
            retained = r"/baseline phase6-server-slash"
            wait_for(lambda: viewport_markers(bytes(left.output), pattern=retained), "uncertain worker slash lost the draft")
            left.send(b"\x03")
            wait_for(lambda: not viewport_markers(bytes(left.output), pattern=retained), "worker slash draft did not clear")
    else:
        assert left.visible(chat.MARK["alpha-turn"][1], offset, seconds=20)
        worker_outcome = None
    wait_for(lambda: any("baseline command" in json.dumps(row.get("parts"))
                         for row in request(legacy + "/message")[0]), "server command template missing")
    record("integrated-navigation", {"eofRecovered": True, "pageAndReturnToTail": True, "draftRestored": True,
                                    "shell": True, "localSlash": True,
                                    "serverSlash": worker_outcome or "completed"})

    left.send(b"phase6-stash-recovery")
    assert left.visible("phase6-stash-recovery")
    left.send(b"\x0f")
    state = root / "state/opencode"
    stash = state / "prompt-stash.jsonl"
    history = state / "prompt-history.jsonl"
    wait_for(lambda: stash.exists() and "phase6-stash-recovery" in stash.read_text(), "stash missing on disk")
    wait_for(lambda: history.exists() and "phase6-reconnect-prompt" in history.read_text(), "history missing on disk")
    gate = {"captured": threading.Event(), "release": threading.Event()}
    stack.callback(gate["release"].set)
    peer.page = {"route": api + "/message", **gate}
    right.send(b"\x07")
    assert gate["captured"].wait(10), "peer history sync was not held"
    right.send(b"\x04")
    wait_for(lambda: right.child.poll() is not None, "peer did not exit while history was held")
    assert right.child.returncode == 0
    gate["release"].set()
    second.send(b"\x04")
    wait_for(lambda: second.child.poll() is not None, "parallel client did not exit")
    assert second.child.returncode == 0
    left.send(b"\x04")
    wait_for(lambda: left.child.poll() is not None, "primary client did not exit")
    assert left.child.returncode == 0
    record("integrated-exit", {"peerExitedDuringHeldHistory": True, "exitCodes": [0, 0, 0]})

    if previous:
        stop_authority()
        database = root / "fixture.db"
        with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True) as connection:
            assert connection.execute("PRAGMA quick_check").fetchone() == ("ok",)
        version = json.loads((previous / "build.json").read_text())["version"]
        binary = previous / "opencode"
        rollback_port = chat.free_port()
        log = stack.enter_context((root / "rollback.log").open("w"))
        rollback_env = {**env, "POSITRONIC_SKILL_ASSETS_DIR": str(previous / "share/templates/global-skills")}
        assert subprocess.check_output([binary, "--version"], env=rollback_env, text=True).strip() == version
        server = subprocess.Popen([binary, "serve", "--hostname", "127.0.0.1", "--port", str(rollback_port)],
                                  cwd=project, env=rollback_env, stdout=log, stderr=subprocess.STDOUT)

        def stop():
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=10)

        def healthy():
            assert server.poll() is None, "old authority exited; see rollback.log"
            connection = http.client.HTTPConnection("127.0.0.1", rollback_port, timeout=2)
            try:
                connection.request("GET", "/global/health", headers=chat.auth_headers(env["OPENCODE_SERVER_PASSWORD"]))
                response = connection.getresponse()
                return response.status == 200 and json.loads(response.read())["version"] == version
            except (OSError, http.client.HTTPException):
                return False
            finally:
                connection.close()

        stack.callback(stop)
        wait_for(healthy, "old authority did not report its packaged version", 30)
        rollback = Attach([str(binary)], rollback_port, project, rollback_env, session, root / "rollback.ansi", app=project)
        stack.callback(rollback.close)
        assert rollback.visible(chat.MARK["alpha-turn"][1], seconds=20), "old release did not render candidate session"
        offset = len(rollback.output)
        rollback.send(b"\x1b[A")
        assert rollback.visible("/baseline phase6-server-slash", offset), "old release could not recall history"
        rollback.send(b"\x03")
        wait_for(lambda: not viewport_markers(bytes(rollback.output), pattern=r"/baseline phase6-server-slash"),
                 "old release did not clear recalled prompt")
        rollback.send(b"\x04")
        wait_for(lambda: rollback.child.poll() is not None, "old release did not exit after recalling history")
        assert rollback.child.returncode == 0
        restored = Attach([str(binary)], rollback_port, project, rollback_env, session, root / "rollback-stash.ansi", app=project)
        stack.callback(restored.close)
        assert restored.visible("Alpha", seconds=20)
        assert restored.visible(chat.MARK["alpha-turn"][1], seconds=20)
        offset = len(restored.output)
        restored.send(b"\x05")
        assert restored.visible("phase6-stash-recovery", offset), "old release could not pop candidate stash"
        restored.send(b"\x03")
        wait_for(lambda: not viewport_markers(bytes(restored.output), pattern="phase6-stash-recovery"),
                 "old release did not clear restored stash input")
        restored.send(b"\x04")
        wait_for(lambda: restored.child.poll() is not None, "old release did not exit after restoring stash")
        assert restored.child.returncode == 0
        record("rollback", {"version": version, "session": session, "database": str(database.relative_to(root)),
                            "history": str(history.relative_to(root)), "stash": str(stash.relative_to(root)),
                            "reopened": True, "historyRecalled": True, "stashRestored": True})
