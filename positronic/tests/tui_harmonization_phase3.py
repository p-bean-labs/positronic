"""Exercise paging, full export, and draft restoration through opencode attach."""

import base64
import fcntl
import re
import signal
import struct
import termios
import time


def qualify(project, other, request, attach, record, proxy, port, sessions, wait_for, markers, rss_kib, chat, model):
    def viewport(client):
        return markers(bytes(client.output))

    def history_calls(start, session):
        return [call for call in proxy.calls[start:] if call["route"].endswith(f"/{session}/message")]

    def menu(client, query, confirmation):
        offset = len(client.output)
        client.send(b"\x10")
        assert client.visible("Search", offset), f"command palette failed for {query}"
        client.send(query.encode())
        assert client.visible(confirmation, offset)
        run_at = len(client.output)
        client.send(b"\r")
        return run_at

    for kind, session in sessions.items():
        tail = f"baseline-{'v1' if kind == 'legacy' else 'v2'}-127"
        for grouped in (False, True):
            name = f"phase3-{kind}-{'grouped' if grouped else 'detailed'}"
            client = attach(port, session, name, settings={"grouped_history": grouped})
            wait_for(lambda: any(item["marker"] == tail for item in viewport(client)), f"{name}: missing tail")
            baseline = viewport(client)
            pages = []
            for _ in range(3):
                before = viewport(client)
                start = len(proxy.calls)
                client.send(b"\x07")
                after = wait_for(lambda: (screen := viewport(client)) and screen != before and screen,
                                 f"{name}: page did not move")
                reads = history_calls(start, session)
                pages.append({"markers": after, "requests": len(reads),
                              "bytes": sum(call.get("bytes", 0) for call in reads)})
                assert all(item not in before for item in after)
            if kind == "mixed":
                anchor = pages[1]["markers"][0]
                for _ in range(12):
                    client.send(b"\x06")
                    time.sleep(.15)
                    if anchor in viewport(client):
                        break
                assert anchor in viewport(client), "forward navigation did not restore the prior reading position"
            start = len(proxy.calls)
            client.send(b"\x11")
            wait_for(lambda: any(item["marker"] == tail for item in viewport(client)), f"{name}: last missed tail")
            latest = history_calls(start, session)
            assert len(latest) == 2 and all("cursor=" not in call["query"] and "before=" not in call["query"] for call in latest)
            record(name, {"pages": pages, "tailFirst": baseline[0], "tailAfterLast": viewport(client)[-1],
                          "lastRequests": len(latest), "rssKiB": rss_kib(client.child.pid)})
            client.close()

    session = sessions["mixed"]
    client = attach(port, session, "phase3-export")
    assert client.visible("baseline-v2-127")
    client.send(b"\x07")
    assert client.visible("Older history")
    before_resize = viewport(client)[0]
    output_at = len(client.output)
    started = time.monotonic()
    fcntl.ioctl(client.master, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 90, 0, 0))
    client.child.send_signal(signal.SIGWINCH)
    wait_for(lambda: len(client.output) > output_at and
             (screen := markers(bytes(client.output), width=90)) and screen[0] == before_resize,
             "resize moved first visible history marker")
    resize_ms = round((time.monotonic() - started) * 1000, 1)
    menu(client, "Export session transcript", "Export session transcript")
    assert client.visible("Filename:")
    start = len(proxy.calls)
    output = project / "fixture-transcript.md"
    client.send(b"\x15" + output.name.encode() + b"\r")
    wait_for(output.exists, "transcript was not exported")
    text = output.read_text()
    indexes = [int(index) for index in re.findall(r"baseline-v[12]-(\d+)", text)]
    assert indexes == list(range(128)), indexes
    export_requests = len(history_calls(start, session))

    def clipboard_since(offset):
        payloads = re.findall(rb"\x1b\]52;c;([A-Za-z0-9+/=]+)\x07", client.output[offset:])
        return base64.b64decode(payloads[-1]).decode() if payloads else None

    start = len(client.output)
    menu(client, "Copy session transcript", "Copy session transcript")
    copied = wait_for(lambda: clipboard_since(start), "full transcript was not copied")
    assert [int(index) for index in re.findall(r"baseline-v[12]-(\d+)", copied)] == indexes
    wait_for(lambda: (screen := markers(bytes(client.output), width=90)) and screen[0] == before_resize,
             "copy dialog did not return to the selected page")
    row = before_resize["row"]
    start = len(client.output)
    client.send(f"\x1b[<0;8;{row}M".encode())
    time.sleep(.12)
    client.send(f"\x1b[<0;8;{row}m".encode())
    assert client.visible("Message Actions", start)
    client.send(b"Copy")
    time.sleep(.15)
    client.send(b"\r")
    assert wait_for(lambda: clipboard_since(start), "selected message was not copied") == before_resize["marker"]
    record("phase3-export", {"messages": len(indexes), "requests": export_requests,
                             "clipboardMessages": len(indexes), "resizeMs": resize_ms, "anchor": before_resize,
                             "selectedMessage": before_resize["marker"]})

    old_view = markers(bytes(client.output), width=90)
    assert old_view[0] == before_resize
    route = f"/api/session/{session}/message"
    proxy.read_faults[route] = 503
    start = len(proxy.calls)
    client.send(b"\x11")
    wait_for(lambda: any(call.get("status") == 503 for call in history_calls(start, session)),
             "last message did not attempt the failed history read")
    time.sleep(.35)
    assert markers(bytes(client.output), width=90)[0] == before_resize

    turn = chat.stream_scenario("alpha-turn", "alpha")
    chat.Llm.next_scenario = turn
    request(f"/api/session/{session}/prompt",
            {"id": "msg_phase3_live", "prompt": {"text": "phase3-live-prompt"}, "resume": True}, directory=other)
    wait_for(lambda: any(event["type"] == "session.next.text.delta" and event.get("sessionID") == session
                         for event in proxy.events), "live parts did not reach the attach")
    assert markers(bytes(client.output), width=90)[0] == before_resize
    turn["gate"].set()
    wait_for(lambda: session not in request("/api/session/active")[0]["data"], "provider did not finish")
    start = len(client.output)
    client.send(b"\x11")
    assert client.visible(chat.MARK["alpha-turn"][1], start, seconds=10)
    record("phase3-stream", {"anchor": before_resize, "failedReadPreservedPage": True, "lastReachedNewAssistant": True})
    client.close()

    ids = list(sessions.values())
    for index in range(3):
        target = other if index % 2 else project
        ids.append(request("/api/session", {"location": {"directory": str(target)}, "model": model},
                           directory=target)[0]["data"]["id"])
    for index, session_id in enumerate(ids):
        request(f"/session/{session_id}", {"title": f"Draft fixture {index}"}, method="PATCH")
    client = attach(port, ids[0], "phase3-drafts", settings={"session_tabs_enabled": True})

    def switch(index):
        opened = menu(client, "Switch session", "Switch session")
        assert client.visible("Sessions", opened)
        # The replacement dialog mounts and focuses its input on the next frame.
        time.sleep(.2)
        start = len(proxy.calls)
        client.paste(ids[index])
        wait_for(lambda: any(call["route"] == f"/session/{ids[index]}" and call.get("status") == 200
                             for call in proxy.calls[start:]), "selector did not confirm the target")
        time.sleep(.2)
        client.send(b"\r")
        wait_for(lambda: len([call for call in proxy.calls[start:] if call["route"] == f"/session/{ids[index]}"]) >= 2,
                 "target session did not open")

    for index in range(6):
        if index:
            switch(index)
        start = len(client.output)
        client.send((f"!draft-{index}-shell" if index == 0 else f"draft-{index}-normal").encode())
        assert client.visible(f"draft-{index}-", start)
        if index == 0:
            for _ in range(5):
                client.send(b"\x1b[D")
    switch(0)
    client.send(b"X")
    wait_for(lambda: markers(bytes(client.output), pattern=r"draft-0-Xshell"), "evicted draft cursor was not restored")
    menu(client, "Toggle session tabs", "Toggle session tabs")
    switch(1)
    switch(0)
    wait_for(lambda: len(markers(bytes(client.output), pattern=r"draft-0-Xshell|exit shell mode")) == 2,
             "draft or shell mode did not survive disabling tabs")
    record("phase3-drafts", {"sessions": len(ids), "restoredAfterEviction": True,
                             "restoredWithTabsDisabled": True, "positionAndShellMode": True})
    client.close()
