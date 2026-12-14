"""Plan 29 Phase 1 assertions, executed by tui-harmonization-baseline.py --phase1."""

import sqlite3
import threading
import time
from urllib.parse import urlencode

from __main__ import MODEL, chat, seed_history, wait_for


def qualify(stack, root, project, other, request, attach, record, proxies, proxy_port, peer_port, session, database):
    api = f"/api/session/{session}"
    legacy = f"/session/{session}"
    proxy, peer = proxies["attach1"], proxies["attach2"]
    other_session = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
    left = attach(proxy_port, session, "left", tabs=(session, other_session))
    right = attach(peer_port, session, "right")
    durable = chat.Events(database)
    stack.callback(durable.stop.set)

    def active(target=session):
        return request("/api/session/active")[0]["data"].get(target)

    def turn(name, client, message, hold=True):
        scenario = chat.stream_scenario(name, "alpha")
        stack.callback(scenario["gate"].set)
        if not hold:
            scenario["gate"].set()
        offset = len(client.output)
        chat.Llm.next_scenario = scenario
        client.submit(message)
        assert client.visible(chat.MARK[name][0], offset, seconds=20), message
        return scenario

    def escape(client, armed=False):
        offset = len(client.output)
        client.send(b"\x1b")
        if armed:
            assert client.visible("again to interrupt", offset), "Esc did not arm the current operation"
        else:
            time.sleep(.25)

    def call(source, offset, route, status=None):
        return wait_for(lambda: next((row for row in source.calls[offset:] if row["route"] == route
                                     and "status" in row and (status is None or row["status"] == status)), None), route)

    first = turn("alpha-turn", left, "phase1-first")
    old = active()["operationID"]
    escape(left, True)
    first["gate"].set()
    wait_for(lambda: not active(), "first drain did not finish naturally")
    second = turn("alpha-turn", left, "phase1-second")
    new = active()["operationID"]
    assert new != old
    request(api + "/interrupt?" + urlencode({"operationID": old}), {}, expected=204)
    assert active()["operationID"] == new, "a stale operation ID stopped its successor"

    parallel = attach(peer_port, other_session, "parallel")
    parallel_turn = turn("alpha-turn", parallel, "phase1-parallel")
    offset = len(proxy.calls)
    escape(left, True)
    assert not any(row["route"] == api + "/interrupt" for row in proxy.calls[offset:])
    left.send(b"\x13")
    wait_for(lambda: any(row["route"] == f"/session/{other_session}/message" for row in proxy.calls),
             "quick switch did not open the parallel tab")
    escape(left, True)
    assert active(other_session)
    left.send(b"\x0f")
    time.sleep(.4)
    escape(left, True)
    assert active()["operationID"] == new and active(other_session)
    proxy.faults[api + "/interrupt"] = 500
    escape(left)
    call(proxy, offset, api + "/interrupt", 500)
    assert left.visible("Unable to confirm interruption")
    assert active()["operationID"] == new
    escape(left, True)
    escape(left)
    interrupted = call(proxy, offset, api + "/interrupt", 204)
    wait_for(lambda: not active(), "two Esc did not stop the V2 owner")
    assert active(other_session), "Esc stopped a different session"
    second["gate"].set()
    parallel_turn["gate"].set()
    wait_for(lambda: not active(other_session), "parallel turn did not settle")
    assert not any(row["route"] == legacy + "/abort" for row in proxy.calls[offset:])
    record("interrupt-v2", {"previous": old, "current": new, "targetedRequest": interrupted, "otherSessionStayedActive": True, "switchedTabsDisarm": True})

    offset = len(proxy.calls)
    left.send(b"!")
    left.submit("sleep 15; printf phase1-shell-natural")
    shell = wait_for(lambda: request("/session/status")[0].get(session), "legacy runner not active")
    assert shell["operationID"] and not active()
    request(legacy + "/abort?" + urlencode({"operationID": "stale"}), {})
    assert request("/session/status")[0][session]["operationID"] == shell["operationID"]
    escape(left, True)
    escape(left)
    stopped = call(proxy, offset, legacy + "/abort", 200)
    wait_for(lambda: session not in request("/session/status")[0], "legacy runner stayed active")
    call(proxy, offset, legacy + "/shell", 200)
    record("interrupt-legacy", {"owner": shell, "targetedRequest": stopped})

    held = turn("alpha-turn", left, "phase1-undo-visible")
    admitted = []
    for delivery in ("steer", "queue"):
        message_id = f"msg_phase1_{delivery}"
        request(api + "/prompt", {"id": message_id, "prompt": {"text": f"phase1-{delivery}"},
                                  "delivery": delivery, "resume": False})
        admitted.append(message_id)
    visible = next(row["id"] for row in request(api + "/message")[0]["data"]
                   if row.get("text") == "phase1-undo-visible")
    offset = len(proxy.calls)
    proxy.faults[api + "/interrupt"] = 500
    left.submit("/undo")
    call(proxy, offset, api + "/interrupt", 500)
    assert left.visible("Unable to confirm undo")
    assert not request(api)[0]["data"].get("revert")
    assert active()
    offset = len(proxy.calls)
    left.submit("/undo")
    call(proxy, offset, api + "/interrupt", 204)
    call(proxy, offset, api + "/revert/stage", 200)
    held["gate"].set()
    wait_for(lambda: request(api)[0]["data"].get("revert", {}).get("messageID") == visible, "wrong undo boundary")
    assert not active()
    assert left.visible("message reverted", seconds=5)
    left.send(b"\x03")
    left.submit("/redo")
    call(proxy, offset, api + "/revert/clear", 204)
    assert not request(api)[0]["data"].get("revert")
    with sqlite3.connect(database) as db:
        pending = db.execute(
            "SELECT id, delivery, promoted_seq FROM session_input WHERE id IN (?, ?) ORDER BY admitted_seq", admitted
        ).fetchall()
    assert pending == [(admitted[0], "steer", None), (admitted[1], "queue", None)], pending
    record("undo-redo", {"boundary": visible, "pending": pending, "failedInterruptPreservedSession": True})

    historical = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
    historical_api = f"/api/session/{historical}"
    seed_history(database, historical, ("v2",))
    boundary = f"msg_{historical}_050"
    request(historical_api + "/revert/stage", {"messageID": boundary, "files": False})
    reader = attach(proxy_port, historical, "historical-undo")
    offset = len(proxy.calls)
    reader.submit("/undo")
    call(proxy, offset, historical_api + "/revert/stage", 200)
    wait_for(lambda: request(historical_api)[0]["data"].get("revert", {}).get("messageID") == f"msg_{historical}_049",
             "undo did not find the preceding message outside the visible window")
    reader.send(b"\x03")
    reader.submit("/redo")
    wait_for(lambda: request(historical_api)[0]["data"].get("revert", {}).get("messageID") == boundary,
             "redo did not find the next message outside the visible window")
    record("historical-undo-redo", {"boundary": boundary, "previous": f"msg_{historical}_049"})

    session = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
    api = f"/api/session/{session}"
    left = attach(proxy_port, session, "tool-left")
    right = attach(peer_port, session, "tool-right")
    note = root / "phase1-external-note.txt"
    note.write_text("phase1-read-result")
    release = project / "phase1-release"
    following = chat.stream_scenario("beta-restore-turn", "alpha")
    following["gate"].set()
    chat.Llm.next_scenario = {"kind": "tool", "following": following, "calls": [
        ("call_phase1_read", "read", {"path": str(note)}),
        ("call_phase1_bash", "bash", {"command": f"printf '%s-%s\\n' phase1 progress-token; while ! test -f '{release}'; do sleep .2; done; printf '%s-%s\\n' phase1 bash-result",
                                     "description": "Controlled fixture progress", "timeout": 25000}),
    ]}
    left_start, right_start = len(left.output), len(right.output)
    left.submit("phase1-render-tools")
    wait_for(lambda: len(durable.of_type("session.next.tool.called", session)) >= 2, "expected two calls")
    assert right.visible("Permission required", right_start, seconds=12), "observer did not receive permission"
    assert left.visible(note.name, left_start), "original TUI did not draw the running read"
    assert left.visible("phase1-progress-token", left_start), "original TUI did not draw bash progress"
    before = request(api + "/message")[0]["data"]
    tool_message = next(row for row in before if len([part for part in row.get("content", []) if part["type"] == "tool"]) == 2)
    call_ids = [part["id"] for part in tool_message["content"] if part["type"] == "tool"]
    for _ in range(3):
        right.send(b"\r")
        if durable.wait(lambda _: any(row["properties"]["callID"] == "call_phase1_read"
                                      for row in durable.of_type("session.next.tool.success", session)), timeout=4):
            break
    else:
        raise AssertionError("the peer did not resolve the read permission")
    release.touch()
    wait_for(lambda: not active(), "tool turn did not settle")
    assert left.visible("phase1-bash-result", left_start), "live bash result did not render"
    reopened = attach(proxy_port, session, "reopened")
    assert reopened.visible(note.name), "reopened transcript did not render the read"
    assert reopened.visible("phase1-bash-result"), "reopened transcript did not render bash result"
    delivered = [row for row in proxy.events if row.get("callID") in call_ids and row["type"].startswith("session.next.tool.")]
    events = list({row["eventID"]: row for row in delivered}.values())
    assert {"session.next.tool.called", "session.next.tool.progress", "session.next.tool.success"} <= {row["type"] for row in events}
    assert all(row["assistantMessageID"] == tool_message["id"] for row in events)
    assert not any(row["type"] == "message.part.updated" and row.get("callID") in call_ids for row in proxy.events)
    grouped_offset = len(reopened.output)
    reopened.submit("/grouped-history")
    assert reopened.visible("tool", grouped_offset), "grouped history did not render the calls"
    record("tools", {"message": tool_message["id"], "partsAndCalls": call_ids, "sse": events,
                     "hasLiveProgress": True, "permissionFromPeer": True, "reopened": True, "grouped": True})

    paused = root / "phase1-unfocused-note.txt"
    paused.write_text("phase1-unfocused-result")
    chat.Llm.next_scenario = {"kind": "tool", "file": paused, "following": following}
    offset = len(left.output)
    left.submit("phase1-interrupt-unfocused")
    assert left.visible("Permission required", offset, seconds=15)
    offset = len(left.output)
    left.send(b"\x14")
    assert left.visible("again to interrupt", offset, seconds=5), "interrupt could not arm with the composer hidden"
    left.send(b"\x14")
    wait_for(lambda: not active(), "interrupt with composer hidden did not settle")
    failure = wait_for(lambda: next((event for event in durable.of_type("session.next.tool.failed", session)
                                    if event["properties"]["callID"] == "call_read_plan29"), None), "interrupted tool did not settle")
    assert "interrupt" in failure["properties"]["error"]["message"].lower()
    record("interrupt-unfocused", {"composerHiddenByPermission": True, "toolFailure": failure["properties"]["error"]})

    for status, suffix, line, notice in (
        (409, "shell", "printf phase1-shell-rejected", "rejected (HTTP 409)"),
        (500, "command", "/baseline phase1-command-error", "outcome uncertain (HTTP 500)"),
        ("drop", "shell", "printf phase1-shell-drop", "outcome uncertain"),
    ):
        isolated = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
        target = f"/session/{isolated}/{suffix}"
        client = attach(peer_port, isolated, f"send-{status}")
        offset = len(peer.calls)
        peer.faults[target] = status
        if suffix == "shell":
            client.send(b"!")
        client.submit(line)
        observed = call(peer, offset, target)
        outcome_at = len(client.output)
        assert client.visible(notice, seconds=10), notice
        client.send(b"Z")
        assert client.visible("Z", outcome_at)
        assert client.visible(line + "Z", client.redraw()), "draft or cursor did not survive failure"
        matching = [row for row in peer.calls[offset:] if row["route"] == target]
        assert len(matching) == 1, matching
        transcript = request(f"/session/{isolated}/message")[0]
        assert bool(transcript) == (status == "drop")
        record(f"send-{status}", {"call": observed, "attempts": len(matching), "visibleDraft": line + "Z",
                                  "serverMessages": [row["info"]["id"] for row in transcript]})

    isolated = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
    delayed_route = f"/session/{isolated}/shell"
    delayed = {"captured": threading.Event(), "release": threading.Event()}
    stack.callback(delayed["release"].set)
    peer.faults[delayed_route] = delayed
    client = attach(peer_port, isolated, "send-success")
    client.send(b"!")
    client.submit("printf phase1-shell-confirmed")
    assert delayed["captured"].wait(12), "successful shell response did not reach proxy"
    offset = len(client.output)
    client.send(b"Z")
    assert client.visible("Z", offset)
    assert client.visible("phase1-shell-confirmedZ", client.redraw())
    delayed["release"].set()
    confirmed = call(peer, 0, delayed_route, 200)
    time.sleep(.3)
    offset = len(client.output)
    client.send(b"Y")
    assert client.visible("Y", offset)
    assert client.visible("phase1-shell-confirmedZY", client.redraw()), "a successful reply cleared a draft edited during submit"
    record("send-200", {"call": confirmed, "editedDraftPreserved": True})

    switched = request("/api/session", {"location": {"directory": str(other)}, "model": MODEL})[0]["data"]["id"]
    initial = request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]
    delayed_route = f"/session/{initial}/shell"
    delayed = {"captured": threading.Event(), "release": threading.Event()}
    stack.callback(delayed["release"].set)
    peer.faults[delayed_route] = delayed
    client = attach(peer_port, initial, "send-switch", tabs=(initial, switched))
    client.send(b"!")
    client.submit("pwd; printf phase1-shell-old-destination")
    assert delayed["captured"].wait(12), "original Location did not execute the shell"
    before = len(peer.calls)
    client.send(b"\x13")
    wait_for(lambda: any(row["route"] == f"/session/{switched}/message" for row in peer.calls[before:]),
             "destination switch during send did not reach a different session")
    draft = "phase1 draft in the second destination"
    client.send(draft.encode())
    assert client.visible(draft)
    delayed["release"].set()
    confirmed = call(peer, 0, delayed_route, 200)
    time.sleep(.4)
    assert client.visible(draft, client.redraw()), "response from the old Location cleared the new draft"
    original_history = request(f"/session/{initial}/message", directory=project)[0]
    assert len([row for row in original_history if row["info"]["role"] == "user"]) == 1
    assert request(f"/session/{switched}/message", directory=other)[0] == []
    assert f"directory={urlencode({'directory': str(project)}).split('=', 1)[1]}" in confirmed["query"]
    record("send-switch", {"call": confirmed, "originalMessages": len(original_history), "newDraftPreserved": True})
