"""Exercise attach transport and reconciliation through the Phase 0 proxy."""

import threading
import time


def qualify(stack, root, project, other, request, attach, record, proxies, peer_port, session,
            proxy_type, listen, chat, wait_for, viewport_markers):
    healthy = proxies["attach1"]
    peer = proxies["attach2"]
    silent = proxy_type(healthy.authority)
    proxies["silent-before-handshake"] = silent
    silent.hold_next_stream = True
    healthy.hold_after_handshake = True
    silent_port = stack.enter_context(listen(silent.handler()))

    def handshakes(proxy):
        return sum(event["type"] == "server.connected" for event in proxy.events)

    def connections(proxy):
        return [call for call in proxy.calls if call["route"] == "/global/event"]

    before = attach(silent_port, session, "silent-before-handshake")
    after = attach(stack.enter_context(listen(healthy.handler())), session, "silent-after-handshake")
    wait_for(lambda: handshakes(healthy) == 1, "healthy handshake missing")
    wait_for(lambda: healthy.stream is not None, "healthy stream missing")
    silent.read_faults["/global/event"] = 503
    for proxy in (silent, healthy):
        wait_for(lambda: len(connections(proxy)) >= 2, "silent stream did not retry", 52)
    wait_for(lambda: handshakes(silent) == 1 and handshakes(healthy) >= 2, "connections did not recover", 52)
    assert before.visible("Reconnecting…", seconds=1)
    assert after.visible("Reconnecting…", seconds=1)
    assert [call["status"] for call in connections(silent)[:3]] == [200, 503, 200]
    first_retry = connections(silent)[1]["time"] - connections(silent)[0]["time"]
    next_retry = connections(silent)[2]["time"] - connections(silent)[1]["time"]
    healthy_retry = connections(healthy)[1]["time"] - connections(healthy)[0]["time"]
    assert 44 <= first_retry <= 49 and 1.8 <= next_retry <= 3.5 and 44 <= healthy_retry <= 49, (first_retry, next_retry, healthy_retry)
    wait_for(lambda: any(event["type"] == "server.heartbeat" for event in silent.events),
             "recovered transport did not receive heartbeat", 15)
    last = len(connections(silent))
    cut_at = time.monotonic()
    silent.disconnect()
    wait_for(lambda: len(connections(silent)) == last + 1, "EOF did not reconnect", 6)
    reset = connections(silent)[-1]["time"] - cut_at
    assert .85 <= reset <= 1.8, reset

    wait_for(lambda: handshakes(silent) >= 2, "EOF recovery did not handshake")
    last = len(connections(silent))
    silent.disconnect()
    time.sleep(.15)
    assert len(connections(silent)) == last
    before.send(b"\x04")
    wait_for(lambda: before.child.poll() is not None, "TUI did not exit during backoff", 5)
    time.sleep(2.2)
    assert len(connections(silent)) == last
    assert silent.max_readers == healthy.max_readers == 1
    assert not any(call["method"] == "POST" for proxy in (silent, healthy) for call in proxy.calls)
    record("transport", {"beforeHandshakeRetrySeconds": round(first_retry, 3),
                         "afterHandshakeRetrySeconds": round(healthy_retry, 3),
                         "http503BackoffSeconds": round(next_retry, 3),
                         "eofAfterHeartbeatSeconds": round(reset, 3), "maxReadersPerClient": 1,
                         "exitDuringBackoff": True, "mutationRequests": 0})

    assert after.visible("baseline-v2-127")
    route = f"/api/session/{session}/message"
    page = {"route": route, "captured": threading.Event(), "release": threading.Event()}
    healthy.page = page
    stack.callback(page["release"].set)
    after.send(b"\x07")
    assert page["captured"].wait(8), "previous page was not captured"
    following = chat.stream_scenario("beta-restore-turn", "alpha")
    following["gate"].set()
    note = root / "phase2-outside-project.txt"
    note.write_text("phase2-confirmed-tool-result")
    chat.Llm.next_scenario = {"kind": "tool", "following": following, "calls": [
        ("call_phase2_read", "read", {"path": str(note)}),
    ]}
    observer = attach(peer_port, session, "phase2-peer")
    admitted = "msg_plan29_phase2"
    request(f"/api/session/{session}/prompt",
            {"id": admitted, "prompt": {"text": "phase2-reconnect-turn"}, "resume": True}, directory=other)
    assert after.visible("Permission required", seconds=15)
    assert observer.visible("Permission required", seconds=15)
    healthy.held_stream = healthy.stream
    healthy.read_faults[route] = 503
    healthy.read_faults["/global/event"] = 503
    cut_at = time.monotonic()
    healthy.disconnect()
    for _ in range(3):
        observer.send(b"\r")
        if wait_for_optional(lambda: not request(f"/api/session/{session}/permission")[0]["data"], 2):
            break
    else:
        raise AssertionError("observer did not resolve pending permission")
    wait_for(lambda: session not in request("/api/session/active")[0]["data"], "tool run did not settle")
    assert after.visible("Session may be out of date", seconds=18), "failure did not signal stale history"
    final = chat.MARK["beta-restore-turn"][1]
    assert after.visible(final, seconds=15), "post-tool assistant response missing after recovery"
    after_tail = len(after.output)
    page["release"].set()
    time.sleep(.4)
    tail = request(route + "?limit=15")[0]["data"]
    assert sum(row["id"] == admitted for row in tail) == 1
    calls = [part for row in tail for part in row.get("content", []) if part.get("type") == "tool"]
    assert [part["id"] for part in calls].count("call_phase2_read") == 1
    assert not any(item["marker"].endswith("068") for item in viewport_markers(bytes(after.output)))
    assert not after.visible("Permission required", after_tail, seconds=.5)
    assert not any(call["method"] == "POST" for call in healthy.calls)
    record("reconciliation", {"seconds": round(time.monotonic() - cut_at, 3), "stalePageReleased": True,
                              "temporaryV2HistoryFailure": True, "permissionResolvedByPeer": True,
                              "messageID": admitted, "toolID": "call_phase2_read"})


    # This session belongs exclusively to the fixture. Miss its deletion while holding a page.
    page["captured"].clear()
    page["release"].clear()
    after.send(b"\x07")
    assert page["captured"].wait(8), "tail cursor did not remain usable after stale page"
    healthy.held_stream = healthy.stream
    request(f"/session/{session}", method="DELETE")
    request(f"/session/{session}", expected=404)
    offset = len(healthy.calls)
    healthy.disconnect()
    wait_for(lambda: any(call["route"] == f"/session/{session}" and call.get("status") == 404
                         for call in healthy.calls[offset:]), "deleted session was not checked on reconnect")
    page["release"].set()
    if wait_for_optional(lambda: not viewport_markers(bytes(after.output)), 4):
        assert not after.visible(note.name, after.redraw(), seconds=.5)
    else:
        raise AssertionError("deleted session returned to the viewport")
    record("deleted-session", {"detectedViaHttp404": True, "oldPageReleased": True})


def wait_for_optional(predicate, seconds):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(.1)
    return False
