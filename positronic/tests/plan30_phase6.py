"""Plan 30 phase 6 paths on one disposable authority.

The checkout server is reached through the Plan 29 proxy. Legacy summarize,
manual /compact, a permission that expires, Home, and the V2 output budget
each run against a new session when the previous path would change the
preconditions.
"""

import json
import re
import sqlite3
import threading
import time

from __main__ import chat, viewport_markers, wait_for

ANSI = re.compile(rb"\x1b\[[0-9;?]*[A-Za-z]")


def shown(client, text, offset=0):
    return text.encode() in ANSI.sub(b"", bytes(client.output[offset:]))


def summary(marker):
    """A provider answer that follows the summary template the Core validates."""
    return "\n".join([
        "## Objective",
        f"- Continue the work recorded by {marker}",
        "",
        "## Important Details",
        f"- {marker}",
        "",
        "## Work State",
        "### Completed",
        f"- {marker}",
        "",
        "### Active",
        "- (none)",
        "",
        "### Blocked",
        "- (none)",
        "",
        "## Next Move",
        "1. (none)",
        "",
        "## Relevant Files",
        "- (none)",
    ])


SUMMARY = summary("plan30-boundary-summary")


def stream(name, text):
    scenario = {
        "name": name,
        "kind": "stream",
        "text": text,
        "first": len(text),
        "gate": threading.Event(),
        "gate_timeout": False,
    }
    scenario["gate"].set()
    return scenario


def compactions(database, session):
    with sqlite3.connect(database, timeout=10) as connection:
        rows = connection.execute(
            "select data from session_message where session_id=? and type='compaction'",
            (session,),
        ).fetchall()
    return [json.loads(row[0]) for row in rows]


def provider_bodies(start):
    return [json.dumps(call.get("body")) for call in chat.Llm.calls[start:]]


def qualify(root, project, other_note, request, attach, record, proxy, database, seed_history):
    started = len(chat.Llm.calls)
    mixed = request("/api/session", {"location": {"directory": str(project)}, "model": chat_model()})[0]["data"]["id"]
    seed_projected(database, mixed, ("v1", "v2"), 80)
    prior = compactions(database, mixed)
    refused = request(
        f"/session/{mixed}/summarize",
        {"providerID": "alpha", "modelID": "alpha-model"},
        expected=409,
        timeout=60,
    )[0]
    after = compactions(database, mixed)
    refused_calls = provider_bodies(started)
    assert refused.get("reason") == "v2-window", refused
    assert after == prior, "legacy refusal published a boundary"
    assert not refused_calls, "legacy refusal called the provider"
    record("0049-containment", {"session": mixed, "status": 409, "reason": refused.get("reason"), "providerCalls": 0})

    manual = request("/api/session", {"location": {"directory": str(project)}, "model": chat_model()})[0]["data"]["id"]
    seed_projected(database, manual, ("v1",), 1)
    admit(request, manual, "baseline-v2-001", "older-answer")
    admit(request, manual, "baseline-v2-079", "newer-answer")
    summary_at = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-summary", SUMMARY)
    client = attach(None, manual, "compact", width=120)
    assert client.visible("baseline-v2-079", seconds=20), "mixed tail missing"
    assert client.visible("baseline-v2-001", seconds=5), "older V2 turn missing"
    calls_before = len(proxy.calls)
    client.send(b"\x1b[5~")
    time.sleep(0.4)
    paged = any("cursor=" in call["query"] and call["route"].endswith("/message") for call in proxy.calls[calls_before:])
    client.submit("/compact")
    wait_for(lambda: any(row.get("reason") == "manual" for row in compactions(database, manual)), "manual boundary was not stored", 40)
    stored = [row for row in compactions(database, manual) if row.get("reason") == "manual"]
    assert stored[-1].get("summary") == SUMMARY, stored[-1]
    bodies = provider_bodies(summary_at)
    assert len(bodies) == 1, bodies
    assert "baseline-v2-001" in bodies[0] and "baseline-v1-000" not in bodies[0], "summarizer read the wrong window"
    chat.Llm.next_scenario = stream("after-compact", "plan30-after-compact")
    client.submit("plan30-next-turn")
    wait_for(
        lambda: any("plan30-next-turn" in body for body in provider_bodies(summary_at + 1)),
        "next turn did not reach the provider",
        45,
    )
    window = [body for body in provider_bodies(summary_at + 1) if "plan30-next-turn" in body]
    assert window, "next turn did not reach the provider"
    (root / "next-turn.json").write_text(window[0])
    assert json.dumps(SUMMARY)[1:-1] in window[0] and "conversation-checkpoint" in window[0], "next turn dropped the stored summary"
    assert "newer-answer" in window[0], "next turn dropped the retained tail"
    assert "baseline-v2-001" not in window[0], "next turn kept the summarized head"
    record("0049-manual", {
        "session": manual,
        "providerCalls": len(bodies),
        "reason": "manual",
        "nextTurn": True,
        "summaryInNextRequest": True,
        "olderTurnInNextRequest": False,
        "paged": paged,
    })

    legacy = request("/api/session", {"location": {"directory": str(project)}, "model": chat_model()})[0]["data"]["id"]
    seed_projected(database, legacy, ("v1",), 4)
    chat.Llm.next_scenario = stream("legacy-summary", "plan30-legacy-summary")
    legacy_at = len(chat.Llm.calls)
    request(
        f"/session/{legacy}/summarize",
        {"providerID": "alpha", "modelID": "alpha-model"},
        timeout=90,
    )
    legacy_bodies = provider_bodies(legacy_at)
    assert legacy_bodies and "baseline-v1-000" in legacy_bodies[0], "V1 control did not summarize the legacy marker"
    record("0049-v1-control", {"session": legacy, "providerCalls": len(legacy_bodies)})

    permission(root, project, other_note, request, attach, record, proxy)
    home(project, request, attach, record, proxy)
    budget(project, request, record, database)


def admit(request, session, text, answer):
    chat.Llm.next_scenario = stream(text, answer)
    started = len(chat.Llm.calls)
    request(f"/api/session/{session}/prompt", {"prompt": {"text": text}}, timeout=60)
    wait_for(lambda: any(text in body for body in provider_bodies(started)), f"{text} did not reach the provider", 40)


def seed_projected(database, session, sources, count):
    """Positive sequences. The V2 reader starts after -1, so the Plan 29 negative seeds stay outside a manual window."""
    now = int(time.time() * 1000)
    with sqlite3.connect(database, timeout=10) as connection:
        for index in range(count):
            source = sources[index % len(sources)]
            timestamp = now + index
            message = f"msg_{session}_{index:03}"
            label = f"baseline-{source}-{index:03}"
            # The publisher allocates its own low sequence numbers. Seed above that range.
            seq = 1000 + index
            if source == "v2":
                connection.execute(
                    "insert into session_message (id,session_id,type,seq,time_created,time_updated,data) values (?,?,?,?,?,?,?)",
                    (message, session, "user", seq, timestamp, timestamp, json.dumps({
                        "id": message, "type": "user", "text": label, "time": {"created": timestamp},
                    })),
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
                (f"prt_{session}_{index:03}", message, session, timestamp, timestamp, json.dumps({"type": "text", "text": label})),
            )


def chat_model():
    return {"providerID": "alpha", "id": "alpha-model"}


def permission(root, project, other_note, request, attach, record, proxy):
    other_note.write_text("plan30-external-note")
    session = request("/api/session", {"location": {"directory": str(project)}, "model": chat_model()})[0]["data"]["id"]
    client = attach(None, session, "permission")
    asked = expire_permission(client, proxy, other_note, hold=False)
    chat.Llm.next_scenario = stream("after-timeout", "plan30-second-prompt")
    offset = len(client.output)
    client.submit("plan30-second-prompt")
    assert client.visible("plan30-second-prompt", offset, seconds=45), "second prompt did not run after the timeout"
    record("0050-timeout", {"session": session, "asked": asked, "secondPrompt": True})

    session = request("/api/session", {"location": {"directory": str(project)}, "model": chat_model()})[0]["data"]["id"]
    client = attach(None, session, "permission-omitted")
    calls = len(proxy.calls)
    expire_permission(client, proxy, other_note, hold=True)
    client.send(b"\r")
    def late_reply():
        return next(
            (
                call
                for call in proxy.calls[calls:]
                if call["method"] == "POST" and "/permission/" in call["route"] and call.get("status") == 404
            ),
            None,
        )
    wait_for(lambda: late_reply() is not None, "late confirmation did not observe permission 404", 20)
    proxy.drop_types.clear()
    chat.Llm.next_scenario = stream("after-404", "plan30-reconciled-prompt")
    client.submit("plan30-reconciled-prompt")
    assert client.visible("plan30-reconciled-prompt", seconds=45)
    record("0050-omitted-event", {"session": session, "lateReply": 404, "secondPrompt": True})

    # One session keeps a second request that the settlement timeout does not own.
    # After the tool request is canceled, reconnecting must restore only the
    # request that is still on the authoritative list.
    session = request("/api/session", {"location": {"directory": str(project)}, "model": chat_model()})[0]["data"]["id"]
    client = attach(None, session, "permission-reconnect")
    asked = expire_permission(client, proxy, other_note, hold="pending")
    kept = request(
        f"/api/session/{session}/permission",
        {
            "id": "per_plan30keep",
            "action": "external_directory",
            "resources": [str(other_note) + "-keep"],
            "metadata": {"parentDir": "plan30-still-valid"},
        },
    )[0]["data"]
    assert kept["effect"] == "ask" and kept["id"] == "per_plan30keep", kept
    def pending_ids():
        return [item["id"] for item in request(f"/api/session/{session}/permission")[0]["data"]]
    both = pending_ids()
    assert "per_plan30keep" in both and len(both) == 2, both
    assert client.visible("Tool execution timed out", seconds=25), "permission wait did not expire beside the other request"
    listed = pending_ids()
    assert listed == ["per_plan30keep"], listed
    connections = sum(call["route"] == "/global/event" for call in proxy.calls)
    proxy.disconnect()
    wait_for(
        lambda: sum(call["route"] == "/global/event" for call in proxy.calls) > connections,
        "reconnect did not open a new event stream",
        20,
    )
    painted = client.redraw()
    assert client.visible("plan30-still-valid", painted, seconds=15), "reconnect dropped the still-valid permission"
    listed = request(f"/api/session/{session}/permission")[0]["data"]
    assert [item["id"] for item in listed] == ["per_plan30keep"], listed
    client.send(b"\r")
    wait_for(
        lambda: request(f"/api/session/{session}/permission")[0]["data"] == [],
        "the still-valid permission was not answered",
        15,
    )
    chat.Llm.next_scenario = stream("after-reconnect", "plan30-after-reconnect")
    client.submit("plan30-after-reconnect")
    assert client.visible("plan30-after-reconnect", seconds=45), "prompt after the last permission did not run"
    record("0050-reconnect", {
        "session": session,
        "asked": asked,
        "kept": "per_plan30keep",
        "reconnected": True,
        "secondPrompt": True,
    })


def expire_permission(client, proxy, other_note, hold):
    chat.Llm.next_scenario = {
        "name": "external-read",
        "kind": "tool",
        "file": other_note,
        "following": stream("unused-after-permission", "plan30-should-not-appear"),
        "gate": threading.Event(),
        "gate_timeout": False,
    }
    offset = len(client.output)
    client.submit("plan30-read-outside")
    assert client.visible("Permission required", offset, seconds=30), "permission dialog missing"
    if hold == "pending":
        return True
    if hold:
        # Keep the stream moving and omit only the terminal permission event,
        # so the dialog stays while the server settles the wait.
        proxy.drop_types.add("permission.v2.canceled")
        time.sleep(8)
        return True
    assert client.visible("Tool execution timed out", offset, seconds=25), "permission wait did not expire"
    return True


def home(project, request, attach, record, proxy):
    gate = {"directory": str(project), "captured": threading.Event(), "release": threading.Event()}
    proxy.catalog_gate = gate
    client = attach(None, None, "home", ready=None)
    draft = "plan30-home-draft"
    client.send(draft.encode())
    assert client.visible(draft, seconds=10)
    assert b"Connect a provider" not in client.output, "loading catalog opened connect"
    assert gate["captured"].wait(20), "home did not request the catalog"
    gate["release"].set()
    proxy.catalog_gate = None
    assert client.visible("Alpha", seconds=30), "eligible catalog did not arrive"
    painted = client.redraw()
    kept = draft.encode() in client.output[painted:]
    offset = len(client.output)
    client.submit("/connect")
    assert client.visible("Providers", offset, seconds=10), "/connect did not open"
    # Two escapes in one write are parsed as one sequence and leave the dialog open.
    client.send(b"\x1b")
    time.sleep(0.4)
    client.send(b"\x1b")
    time.sleep(0.4)
    painted = client.redraw()
    if b"Providers" in client.output[painted:] or b"API key" in client.output[painted:]:
        client.send(b"\x1b")
        time.sleep(0.4)
    chat.Llm.next_scenario = stream("home-prompt", "plan30-home-answer")
    client.submit("plan30-home-send")
    assert client.visible("plan30-home-answer", seconds=45), "prompt after eligibility did not complete"
    record("0051-home", {"draftPreserved": kept, "explicitConnect": True, "promptAfterEligible": True})


def budget(project, request, record, database):
    del database
    session = request("/api/session", {"location": {"directory": str(project)}, "model": chat_model()})[0]["data"]["id"]
    # ~55k estimated tokens: above the 50k sample and under the 468k threshold.
    below_text = "plan30-below " + ("x" * 220_000)
    below = capture_turn(request, session, below_text, follow=None)
    assert len(below) == 1, [len(body) for body in below]
    assert "plan30-below" in below[0] and "<conversation>" not in below[0], "history under the threshold was summarized"
    assert output_limit(below[0]) == 32000, "effective output missing from the captured body"
    # The new turn plus the retained history crosses the threshold. The product
    # writes both, so the published boundary sits after them.
    over_text = "plan30-over " + ("y" * 1_760_000)
    over = capture_turn(request, session, over_text, follow=stream("reconstructed", "plan30-over-answer"))
    assert len(over) >= 2, [len(body) for body in over]
    assert "<conversation>" in over[0] or "Objective" in over[0], "crossing the threshold did not summarize"
    assert "plan30-summary-over" in over[-1], "reconstructed turn lost the summary"
    assert "plan30-over " not in over[-1], "reconstructed turn kept the summarized head"
    assert "plan30-below" not in over[-1], "reconstructed turn kept the earlier history"
    record("0052-budget", {"session": session, "belowCalls": 1, "overCalls": len(over), "maxOutputTokens": 32000})


def capture_turn(request, session, prompt, follow):
    chat.Llm.next_scenario = stream("summary-over", summary("plan30-summary-over")) if follow is not None else stream(prompt[:24], "plan30-under-answer")
    start = len(chat.Llm.calls)
    request(f"/api/session/{session}/prompt", {"prompt": {"text": prompt}}, timeout=180)
    wait_for(lambda: len(chat.Llm.calls) > start, "provider was not called", 90)
    if follow is not None:
        chat.Llm.next_scenario = follow
        wait_for(lambda: len(chat.Llm.calls) > start + 1, "reconstructed turn was not called", 120)
    return provider_bodies(start)


def output_limit(body):
    payload = json.loads(body)
    return payload.get("max_tokens") or payload.get("max_output_tokens")
