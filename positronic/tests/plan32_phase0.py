"""Plan 32 phase 0 on one disposable authority.

The Plan 30 fixture provides the checkout server, the checkout TUI, a
disposable database and a controlled provider. Every scenario marks the
history with synthetic markers, so the window the summarizer read, the
boundary it published and the window the next turn consumed stay apart.

The V2 history is built with real prompts, because the projected message
sequence is the sequence of the durable event that produced it. A boundary
published by the runner therefore lands above the turns it summarizes, and
the next turn consumes the summary and the retained tail instead of the
summarized head.

The scenarios are the phase 0 evidence of the plan. The defects are
reproduced by the mechanism the plan describes, and the controls record the
guarantees that already hold.
"""

import json
import os
import re
import sqlite3
import subprocess
import threading
import time
import uuid
from unicodedata import east_asian_width

from __main__ import chat, wait_for

MODEL = {"providerID": "alpha", "id": "alpha-model"}

HEAD = "plan32-head"
TAIL = "plan32-tail"
SYSTEM = "plan32-system"
V1 = "plan32-v1"
SUMMARY = "plan32-summary"
SUMMARY_PREVIOUS = "plan32-previous-summary"
DRAFT = "plan32-draft-marker"
NEW_TURN = "plan32-new-turn"
# The length observed in the historical records of the plan.
SHORT = "## Work State\n- (none)"

WIDTH = 120
HEIGHT = 32
TERMINAL_CONTROL = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]P_][^\a]*?(?:\a|\x1b\\)|[@-Z\\-_])|[\r\n\b]")


def screen(output, offset=0):
    """Read the terminal viewport the client painted.

    The byte stream of a redrawn frame drops the characters that a later
    write overwrites, so the viewport is rebuilt from the cursor writes
    before the screen is read.
    """
    buffer = [[" "] * WIDTH for _ in range(HEIGHT)]
    row = column = position = 0
    data = bytes(output)[offset:].decode(errors="replace")
    for control in TERMINAL_CONTROL.finditer(data):
        for character in data[position:control.start()]:
            if 0 <= row < HEIGHT and 0 <= column < WIDTH and character.isprintable():
                buffer[row][column] = character
                column += 2 if east_asian_width(character) in ("F", "W") else 1
        code = control[0]
        if (place := re.fullmatch(r"\x1b\[(\d+);(\d+)H", code)):
            row = int(place[1]) - 1
            column = int(place[2]) - 1
        elif code == "\x1b[H":
            row = column = 0
        elif code == "\x1b[2J":
            buffer = [[" "] * WIDTH for _ in range(HEIGHT)]
        elif code == "\r":
            column = 0
        elif code == "\n":
            row += 1
        position = control.end()
    return "\n".join("".join(line) for line in buffer)


def stream(name, text):
    """A provider answer that completes on its own."""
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


def held(name, text):
    """A provider answer that stays open until the scenario releases it."""
    return {
        "name": name,
        "kind": "stream",
        "text": text,
        "first": len(text),
        "gate": threading.Event(),
        "gate_timeout": False,
    }


def summary(marker):
    """A provider answer that follows the summary template the Core validates.

    The marker identifies the boundary in the transcript, in the window the
    next turn reads and in the provider request that carries it.
    """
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


def provider_bodies(start):
    return [json.dumps(call.get("body")) for call in chat.Llm.calls[start:]]


def compactions(database, session):
    with sqlite3.connect(database, timeout=10) as connection:
        rows = connection.execute(
            "select data from session_message where session_id=? and type='compaction' order by seq",
            (session,),
        ).fetchall()
    return [json.loads(row[0]) for row in rows]


def durable_events(database, prefix):
    with sqlite3.connect(database, timeout=10) as connection:
        rows = connection.execute(
            "select type, data from event where type like ? order by rowid",
            (prefix + "%",),
        ).fetchall()
    return [{"type": row[0], "properties": json.loads(row[1])} for row in rows]


def seed_system(database, session):
    """Seed one system context update of the projected history.

    The update takes a sequence above the range the publisher allocates, so it
    stays inside the epoch and above every turn the compaction summarizes. It
    therefore reaches the retained window and the next turn.
    """
    now = int(time.time() * 1000)
    with sqlite3.connect(database, timeout=10) as connection:
        connection.execute(
            "insert into session_message (id,session_id,type,seq,time_created,time_updated,data)"
            " values (?,?,?,?,?,?,?)",
            (f"msg_{session}_system", session, "system", 1000, now, now,
             json.dumps({"text": SYSTEM, "time": {"created": now}})),
        )


def seed_v1(database, session, count=2):
    """Seed the legacy history of one session, readable only by the V1 route."""
    now = int(time.time() * 1000)
    with sqlite3.connect(database, timeout=10) as connection:
        for index in range(count):
            message = f"msg_{session}_v1_{index:03}"
            connection.execute(
                "insert into message (id,session_id,time_created,time_updated,data) values (?,?,?,?,?)",
                (message, session, now, now, json.dumps({
                    "role": "user", "time": {"created": now}, "agent": "build",
                    "model": {"providerID": "alpha", "modelID": "alpha-model"},
                })),
            )
            connection.execute(
                "insert into part (id,message_id,session_id,time_created,time_updated,data) values (?,?,?,?,?,?)",
                (f"prt_{session}_v1_{index:03}", message, session, now, now,
                 json.dumps({"type": "text", "text": f"{V1} legacy turn {index}"})),
            )


def new_session(request, project):
    return request("/api/session", {"location": {"directory": str(project)}, "model": MODEL})[0]["data"]["id"]


def wait_idle(request, session, seconds=60):
    """Wait until the session has no owner, so a compaction is admitted."""
    wait_for(
        lambda: not request("/api/session/active")[0]["data"].get(session),
        f"the session {session} stayed busy",
        seconds,
    )


def admit(request, session, text, answer):
    """Send one prompt and wait until the turn settled."""
    chat.Llm.next_scenario = stream(text[:24], answer)
    started = len(chat.Llm.calls)
    request(f"/api/session/{session}/prompt", {"prompt": {"text": text}}, timeout=120)
    wait_for(
        lambda: any(text[:24] in body for body in provider_bodies(started)),
        f"{text[:24]} did not reach the provider",
        60,
    )
    wait_idle(request, session)


def admit_history(request, session, count):
    """Send enough prompts to push a published boundary out of the first page."""
    for index in range(count):
        admit(request, session, f"plan32-turn-{index:03}", f"plan32-answer-{index:03}")


def compact_calls(proxy, session):
    """Every compaction request the client sent to the authority."""
    return [
        call for call in proxy.calls
        if call["method"] == "POST" and call["route"] == f"/api/session/{session}/compact"
    ]


def compact_call(proxy, session):
    calls = compact_calls(proxy, session)
    return calls[-1] if calls else None


def published_compaction(request, session):
    """The compaction rows the authority exposes through the V2 message list."""
    listed = request(f"/api/session/{session}/message?order=asc")[0]["data"]
    return [row for row in listed if row.get("type") == "compaction"]


def wait_screen(client, needle, seconds=20):
    """Watch the painted viewport until the needle shows up."""
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if needle in screen(client.output):
            return True
        time.sleep(.1)
    return False


def baseline(root, record, bun):
    """The checkout that served the screen and the version it reported."""
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=chat.ROOT, text=True).strip()
    record("baseline", {
        "sha": sha,
        "bun": subprocess.check_output([bun, "--version"], text=True).strip(),
        "authority": "checkout",
        "evidence": str(root),
    })


def control_window(project, other, request, attach, record, proxy, database, restart):
    """The window the manual compaction reads and the one the next turn consumes."""
    session = new_session(request, project)
    seed_system(database, session)
    seed_v1(database, session)
    client = attach(None, session, "plan32-window")
    assert client.visible("Alpha", seconds=30), "the fixture model did not render"

    admit(request, session, f"{HEAD} verified checkpoint {SUMMARY}. " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    started = len(chat.Llm.calls)
    prose = f"Continue the migration using the verified {SUMMARY} checkpoint."
    chat.Llm.next_scenario = stream("manual-summary", prose)
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the manual boundary was not published",
        40,
    )
    call = compact_call(proxy, session)
    assert call and call.get("status") == 204, call

    bodies = provider_bodies(started)
    assert len(bodies) == 1, bodies
    assert HEAD in bodies[0] and SUMMARY in bodies[0], "the summarizer did not read the seeded checkpoint"
    assert TAIL not in bodies[0], "the summarizer read the retained tail"
    assert SYSTEM not in bodies[0], "the summarizer read the retained system update"
    assert V1 not in bodies[0], "the summarizer read the legacy history"
    assert "<prior-summary>" not in bodies[0], "the first compaction had a previous summary"

    boundary = [row for row in compactions(database, session) if row.get("reason") == "manual"][-1]
    assert boundary.get("summary") == prose, boundary
    assert TAIL in boundary.get("recent", ""), boundary
    assert SYSTEM in boundary.get("recent", ""), boundary

    kinds = [event["type"] for event in durable_events(database, "session.next.compaction")]
    assert any(kind.startswith("session.next.compaction.started") for kind in kinds), kinds
    assert any(kind.startswith("session.next.compaction.ended") for kind in kinds), kinds

    chat.Llm.next_scenario = stream("next-turn", "plan32-next-answer")
    client.submit("plan32-next-prompt")
    wait_for(
        lambda: any("plan32-next-prompt" in body for body in provider_bodies(started + 1)),
        "the next turn did not reach the provider",
        45,
    )
    window = [body for body in provider_bodies(started + 1) if "plan32-next-prompt" in body][0]
    assert prose in window, "the next turn dropped the stored summary"
    assert TAIL in window, "the next turn dropped the retained tail"
    assert SYSTEM in window, "the next turn dropped the system context update"
    assert HEAD not in window, "the next turn kept the summarized head"
    record("control-window", {
        "session": session,
        "http": call.get("status"),
        "providerCalls": len(bodies),
        "events": kinds,
        "boundary": {"reason": boundary.get("reason"), "summary": boundary.get("summary")},
        "nextTurn": {"summary": True, "tail": True, "system": True, "head": False},
    })


def control_previous_summary(project, other, request, attach, record, proxy, database, restart):
    """A second compaction reads the summary and the tail of the first one."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-previous")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)
    chat.Llm.next_scenario = stream("first-summary", summary(SUMMARY_PREVIOUS))
    request(f"/api/session/{session}/compact", method="POST", expected=204, timeout=120)
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the first boundary was not published",
        40,
    )
    admit(request, session, NEW_TURN, "plan32-new-answer")

    wait_idle(request, session)
    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("second-summary", summary(SUMMARY))
    client.submit("/compact")
    wait_for(
        lambda: len([row for row in compactions(database, session) if row.get("reason") == "manual"]) >= 2,
        "the second boundary was not published",
        40,
    )
    bodies = provider_bodies(started)
    assert len(bodies) == 1, bodies
    assert SUMMARY_PREVIOUS in bodies[0], "the summarizer did not read the previous summary"
    assert "<prior-summary>" in bodies[0], "the summarizer had no previous summary section"
    assert TAIL in bodies[0], "the summarizer did not read the previous tail"
    assert NEW_TURN in bodies[0], "the summarizer did not read the new turn"
    record("control-previous-summary", {
        "session": session,
        "previousSummary": True,
        "previousTail": True,
        "providerCalls": len(bodies),
    })


def control_invalid_summary(project, other, request, attach, record, proxy, database, restart):
    """A summary without useful content is refused and the boundary is preserved."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-short")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    # A boundary published before the attempt, so the refusal can be shown to
    # leave the previous one alone.
    wait_idle(request, session)
    chat.Llm.next_scenario = stream("first-summary", summary(SUMMARY))
    request(f"/api/session/{session}/compact", method="POST", expected=204, timeout=120)
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the first boundary was not published",
        40,
    )
    before = compactions(database, session)

    started = len(chat.Llm.calls)
    wait_idle(request, session)
    chat.Llm.next_scenario = stream("manual-short", SHORT)
    client.submit("/compact")
    wait_for(
        lambda: (compact_call(proxy, session) or {}).get("status") is not None,
        "the compaction request never returned",
        30,
    )
    call = compact_call(proxy, session)
    bodies = provider_bodies(started)
    after = compactions(database, session)
    assert call.get("status") == 400, call
    assert json.loads(call["body"])["kind"] == "unusable-summary", call
    assert len(bodies) == 1, bodies
    assert len(after) == len(before), after
    assert all(row.get("summary") != SHORT for row in after), after
    record("control-invalid-summary", {
        "session": session,
        "http": call.get("status"),
        "length": len(SHORT),
        "kind": "unusable-summary",
        "providerCalls": len(bodies),
        "boundaries": len(after),
    })


def control_invalid_termination(project, other, request, attach, record, proxy, database, restart):
    """A summary the provider truncated is refused and no boundary is published."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-truncated")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    started = len(chat.Llm.calls)
    wait_idle(request, session)
    scenario = stream("manual-truncated", summary(SUMMARY))
    scenario["finish"] = "length"
    chat.Llm.next_scenario = scenario
    client.submit("/compact")
    wait_for(
        lambda: (compact_call(proxy, session) or {}).get("status") is not None,
        "the compaction request never returned",
        30,
    )
    call = compact_call(proxy, session)
    bodies = provider_bodies(started)
    # CONTROL: a truncated answer never becomes the boundary.
    assert call.get("status") == 500, call
    assert json.loads(call["body"])["kind"] == "truncated", call
    assert len(bodies) == 1, bodies
    assert not compactions(database, session), compactions(database, session)
    record("control-invalid-termination", {
        "session": session,
        "http": call.get("status"),
        "finish": "length",
        "kind": "truncated",
        "providerCalls": len(bodies),
        "boundaries": 0,
    })


def control_manual_failure_details(project, other, request, attach, record, proxy, database, restart):
    """Truncation with and without text survives event delivery, receipt reads and an exact POST retry."""
    for label, output in (("truncated", summary("plan34-partial-draft")), ("truncated-empty", "")):
        session = new_session(request, project)
        seed_system(database, session)
        client = attach(None, session, f"plan34-{label}")
        assert client.visible("Alpha", seconds=30)
        admit(request, session, f"{HEAD} plan34-seeded-fact " + "h" * 40_000, "plan34-answer-head")
        admit(request, session, f"{TAIL} request", "plan32-answer-tail")
        wait_idle(request, session)

        started = len(chat.Llm.calls)
        scenario = stream(f"manual-{label}", output)
        scenario["finish"] = "length"
        chat.Llm.next_scenario = scenario
        client.submit("/compact")
        message = "The provider reached the summary output limit."
        assert wait_screen(client, message, seconds=40), screen(client.output)
        call = compact_call(proxy, session)
        operation = operation_of(call)
        assert operation and call["status"] == 500, call
        error = json.loads(call["body"])
        assert error["kind"] == "truncated", error
        retry = request(f"/api/session/{session}/compact?operationID={operation}",
                        method="POST", expected=500)[0]
        assert retry == error, (retry, error)

        receipt = request(f"/api/session/{session}/operation/{operation}")[0]["data"]
        assert receipt["state"] == "failed" and receipt["cause"] == "failed", receipt
        assert receipt["detail"] == "truncated", receipt
        assert "progress" not in receipt and "messageID" not in receipt, receipt
        if output:
            assert receipt["draft"] == {"text": output, "excerpt": False}, receipt
            assert wait_screen(client, "Incomplete draft available", seconds=20), screen(client.output)
            client.submit("/compact-draft")
            assert wait_screen(client, "plan34-partial-draft", seconds=20), screen(client.output)
            client.send(b"\x1b")
            assert wait_screen(client, "Incomplete draft available", seconds=10), screen(client.output)
            client.submit("/copy-compact-draft")
            assert wait_screen(client, "Incomplete draft copied to clipboard", seconds=20), screen(client.output)
            client.close()
            client = attach(None, session, f"plan34-{label}")
            assert wait_screen(client, message, seconds=30), screen(client.output)
            assert wait_screen(client, "Incomplete draft available", seconds=20), screen(client.output)
        else:
            assert "draft" not in receipt, receipt
        events = [
            event for event in durable_events(database, "session.next.compaction")
            if event["properties"].get("sessionID") == session
        ]
        kinds = [event["type"].split(".")[3] for event in events]
        assert kinds == ["started", "failed"], events
        assert all(event["properties"]["operation"]["id"] == operation for event in events), events
        assert events[-1]["properties"]["cause"] == "failed", events
        assert events[-1]["properties"]["detail"] == "truncated", events
        assert not compactions(database, session), session
        bodies = provider_bodies(started)
        assert len(bodies) == 1 and "plan34-seeded-fact" in bodies[0], bodies
        budget = json.loads(bodies[0])["max_tokens"]
        assert budget == 8192, budget
        viewport = screen(client.output)
        record("control-manual-failure-details", {
            "case": label,
            "session": session,
            "operation": operation,
            "finish": "length",
            "visibleOutput": bool(output),
            "http": call["status"],
            "retry": retry,
            "events": kinds,
            "receipt": receipt,
            "boundaries": 0,
            "providerCalls": len(bodies),
            "maxTokens": budget,
            "tui": [line.strip() for line in viewport.splitlines() if "Compaction refused" in line or message in line],
        })
        client.close()


def control_truncated_lost_and_restart(project, other, request, attach, record, proxy, database, restart):
    """Recover a truncated receipt after losing both terminal deliveries and restarting the authority."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan34-lost")
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan34-answer-head")
    admit(request, session, f"{TAIL} request", "plan34-answer-tail")
    wait_idle(request, session)
    started = len(chat.Llm.calls)
    scenario = stream("manual-truncated-lost", "incomplete recovery marker")
    scenario["finish"] = "length"
    chat.Llm.next_scenario = scenario
    proxy.drop_types.add("session.next.compaction.failed")
    proxy.faults[f"/api/session/{session}/compact"] = "drop"
    client.submit("/compact")
    assert wait_screen(client, "Incomplete draft available", seconds=40), screen(client.output)
    call = compact_call(proxy, session)
    identity = operation_of(call)
    assert identity and call["status"] == "dropped-after-authority-response", call
    receipt = request(f"/api/session/{session}/operation/{identity}")[0]["data"]
    assert receipt["draft"]["text"] == "incomplete recovery marker", receipt
    assert len(provider_bodies(started)) == 1
    proxy.drop_types.clear()
    client.close()
    restart()
    receipt = request(f"/api/session/{session}/operation/{identity}")[0]["data"]
    assert receipt["detail"] == "truncated" and "draft" not in receipt, receipt
    client = attach(None, session, "plan34-lost")
    assert wait_screen(client, "The provider reached the summary output limit.", seconds=30), screen(client.output)
    assert "Incomplete draft available" not in screen(client.output)
    assert len(provider_bodies(started)) == 1
    record("control-truncated-lost-and-restart", {"session": session, "operation": identity,
           "detail": receipt["detail"], "draftAfterRestart": False, "providerCalls": 1})


def control_truncated_after_detach(project, other, request, attach, record, proxy, database, restart):
    """A terminal event recovers the draft after the POST is lost while running."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan34-detached-truncation")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan34-answer-head")
    admit(request, session, f"{TAIL} request", "plan34-answer-tail")
    wait_idle(request, session)
    release = threading.Event()
    proxy.faults[f"/api/session/{session}/compact"] = {"mode": "detach", "release": release}
    scenario = held("manual-detached-truncated", "detached draft marker")
    scenario["finish"] = "length"
    chat.Llm.next_scenario = scenario
    started = len(chat.Llm.calls)
    client.submit("/compact")
    wait_for(lambda: len(provider_bodies(started)) >= 1, "compaction did not reach the provider", 20)
    release.set()
    assert wait_screen(client, "still running", seconds=25), screen(client.output)
    scenario["gate"].set()
    assert wait_screen(client, "Incomplete draft available", seconds=40), screen(client.output)
    client.submit("/compact-draft")
    assert wait_screen(client, "detached draft marker", seconds=20), screen(client.output)
    assert len(provider_bodies(started)) == 1
    assert len(receipts(database, session)) == 1
    assert not manual_boundaries(database, session)
    record("control-truncated-after-detach", {"session": session, "providerCalls": 1, "boundaries": 0})
    client.close()


def control_indicator(project, other, request, attach, record, proxy, database, restart):
    """A slow manual compaction shows the run and the partial summary."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-slow")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    scenario = held("manual-slow", summary(DRAFT))
    chat.Llm.next_scenario = scenario
    client.submit("/compact")
    wait_for(
        lambda: any(
            call["method"] == "POST" and call["route"] == f"/api/session/{session}/compact"
            for call in proxy.calls
        ),
        "the compaction request never left the client",
        20,
    )
    mark = len(client.output)
    # CONTROL: the line of the operation names the run and the partial summary.
    assert wait_screen(client, "Compacting", seconds=25), screen(client.output)[-400:]
    view = screen(client.output, mark)
    assert DRAFT in view, "the partial summary was not rendered"
    assert "partial" in view.lower(), "the partial summary was not named as partial"
    assert scenario["gate"].wait(1) is False
    scenario["gate"].set()
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the manual boundary was not published",
        40,
    )
    record("control-indicator", {
        "session": session,
        "indicator": True,
        "draft": True,
        "published": True,
    })


def control_summary(project, other, request, attach, record, proxy, database, restart):
    """A published boundary reaches the transcript of the live and of the reopened session."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-omitted")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the manual boundary was not published",
        40,
    )
    time.sleep(1)
    # CONTROL: the boundary is a line of the transcript, with its summary.
    assert wait_screen(client, SUMMARY, seconds=25), screen(client.output)[-400:]
    live = screen(client.output)
    assert "Compaction" in live, live[-400:]

    reopened = attach(None, session, "plan32-reopened")
    assert reopened.visible("Alpha", seconds=30)
    assert wait_screen(reopened, "Compaction", seconds=25), screen(reopened.output)[-400:]
    assert SUMMARY in screen(reopened.output), "the reopened session did not render the summary"
    record("control-summary", {
        "session": session,
        "live": True,
        "reopened": True,
        "durable": len([row for row in compactions(database, session) if row.get("reason") == "manual"]),
    })


def control_reconciliation_outside_page(project, other, request, attach, record, proxy, database, restart):
    """A published boundary outside the first page still reaches the transcript."""
    session = new_session(request, project)
    seed_system(database, session)
    admit_history(request, session, 55)
    client = attach(None, session, "plan32-page")
    assert client.visible("Alpha", seconds=30)

    wait_idle(request, session)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    proxy.faults[f"/api/session/{session}/compact"] = "drop"
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the manual boundary was not published",
        40,
    )
    # CONTROL: the boundary is outside the first page of the reads, and the
    # transcript shows it anyway.
    assert wait_screen(client, "Compaction", seconds=25), screen(client.output)[-400:]
    boundaries = [row for row in compactions(database, session) if row.get("reason") == "manual"]
    assert boundaries, "the authority did not publish the boundary"
    rows = published_compaction(request, session)
    # The published boundary sits outside the page the reconciliation reads.
    assert not rows, rows
    record("control-reconciliation-outside-page", {
        "session": session,
        "messages": 55,
        "published": len(boundaries),
        "firstPage": len(rows),
        "reported": "pending",
    })


def control_reconciliation_lost_response(project, other, request, attach, record, proxy, database, restart):
    """A lost response does not hide the published boundary, nor invents one."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-page-control")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    proxy.faults[f"/api/session/{session}/compact"] = "drop"
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the manual boundary was not published",
        40,
    )
    # CONTROL: the client asks the authority for the receipt of its intent,
    # the boundary reaches the transcript through the event, and the client
    # never claims a publication it cannot prove.
    wait_for(
        lambda: any(call["route"].startswith(f"/api/session/{session}/operation/") for call in proxy.calls),
        "the client did not ask the authority for the receipt of its intent",
        30,
    )
    reads = [call for call in proxy.calls if call["route"].startswith(f"/api/session/{session}/operation/")]
    assert wait_screen(client, "Compaction", seconds=25), screen(client.output)[-400:]
    # The line of the conclusion and the summary it carries reach the screen
    # together, but the client converges by reading the receipt and the
    # boundary, so the observation waits for the summary.
    assert wait_screen(client, SUMMARY, seconds=25), screen(client.output)[-400:]
    record("control-reconciliation-lost-response", {
        "session": session,
        "reported": "reconciled",
        "boundary": True,
        "receiptReads": len(reads),
    })


def control_reconciliation_foreign(project, other, request, attach, record, proxy, database, restart):
    """A compaction from another origin is never attributed to this request."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-foreign")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    # A boundary published by another origin, before this request starts.
    wait_idle(request, session)
    chat.Llm.next_scenario = stream("foreign-summary", summary("plan32-foreign-summary"))
    request(f"/api/session/{session}/compact", method="POST", expected=204, timeout=120)
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the foreign boundary was not published",
        40,
    )
    foreign = published_compaction(request, session)[-1]

    proxy.faults[f"/api/session/{session}/compact"] = "drop-before"
    client.submit("/compact")
    # CONTROL: this request published nothing. The client asks the authority for
    # the receipt of its intent, the authority holds no record of it, and the
    # client says so without claiming a publication.
    assert wait_screen(client, "no record of this compaction", seconds=25), screen(client.output)[-400:]
    # The client announced no outcome, because this request published nothing.
    assert "reached its outcome" not in screen(client.output), "the client claimed an outcome it cannot prove"
    boundaries = [row for row in compactions(database, session) if row.get("reason") == "manual"]
    assert len(boundaries) == 1, boundaries
    record("control-reconciliation-foreign", {
        "session": session,
        "foreign": foreign.get("id"),
        "ownBoundaries": 0,
        "reported": "absent",
    })


def control_reconciliation_first_query(project, other, request, attach, record, proxy, database, restart):
    """A failed read never turns into a claim about this request."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-first-query")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    chat.Llm.next_scenario = stream("foreign-summary", summary("plan32-foreign-summary"))
    request(f"/api/session/{session}/compact", method="POST", expected=204, timeout=120)
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the foreign boundary was not published",
        40,
    )
    # The read of the receipt fails, so the client learns nothing about the
    # operation it sent.
    proxy.read_faults[f"/api/session/{session}/operation/*"] = 500
    proxy.faults[f"/api/session/{session}/compact"] = "drop-before"
    client.submit("/compact")
    # CONTROL: the receipt could not be read, and the client claims nothing
    # about the boundary of another origin.
    assert wait_screen(client, "pending reconciliation", seconds=25), screen(client.output)[-400:]
    # The client announced no outcome, because the receipt could not be read.
    assert "reached its outcome" not in screen(client.output), "the client claimed an outcome it cannot prove"
    boundaries = [row for row in compactions(database, session) if row.get("reason") == "manual"]
    assert len(boundaries) == 1, boundaries
    record("control-reconciliation-first-query", {
        "session": session,
        "firstRead": 500,
        "ownBoundaries": 0,
        "reported": "pending",
    })


def control_cancel(project, other, request, attach, record, proxy, database, restart):
    """A cancellation before the publication leaves the boundary alone."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-cancel")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    scenario = held("manual-cancel", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    client.submit("/compact")
    wait_for(
        lambda: any(
                call["method"] == "POST" and call["route"] == f"/api/session/{session}/compact"
                for call in proxy.calls
            ),
        "the compaction request never left the client",
        20,
    )
    request(f"/api/session/{session}/interrupt", method="POST", expected=204, timeout=20)
    scenario["gate"].set()
    time.sleep(1)
    boundaries = [row for row in compactions(database, session) if row.get("reason") == "manual"]
    assert not boundaries, boundaries
    record("control-cancel", {
        "session": session,
        "boundaries": 0,
    })


def control_busy(project, other, request, attach, record, proxy, database, restart):
    """A second compaction while one owns the session is refused."""
    session = new_session(request, project)
    seed_system(database, session)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    scenario = held("manual-busy", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    started = len(chat.Llm.calls)

    worker, failures = in_thread(
        lambda: request(f"/api/session/{session}/compact", method="POST", expected=204, timeout=120)
    )
    try:
        wait_for(
            lambda: len(provider_bodies(started)) >= 1,
            "the first compaction never reached the provider",
            20,
        )
        request(f"/api/session/{session}/compact", method="POST", expected=409, timeout=30)
        bodies = provider_bodies(started)
        # CONTROL: the refused request reached no provider.
        assert len(bodies) == 1, bodies
        record("control-busy", {
            "session": session,
            "status": 409,
            "providerCalls": len(bodies),
        })
    finally:
        scenario["gate"].set()
        worker.join(timeout=120)
    # The first compaction ran to its end, so its own failure is not hidden.
    assert not failures, failures


def control_empty(project, other, request, attach, record, proxy, database, restart):
    """A session without eligible material is refused without a provider call."""
    session = new_session(request, project)
    started = len(chat.Llm.calls)
    refused = request(f"/api/session/{session}/compact", method="POST", expected=400, timeout=30)
    bodies = provider_bodies(started)
    # CONTROL: the refusal reached no provider.
    assert not bodies, bodies
    record("control-empty", {
        "session": session,
        "status": 400,
        "providerCalls": len(bodies),
        "message": refused.get("message") if isinstance(refused, dict) else None,
    })


def control_operation(project, other, request, attach, record, proxy, database, restart):
    """The operator intent has a durable identity, a receipt and a single outcome."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-operation")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the manual boundary was not published",
        40,
    )
    call = compact_call(proxy, session)
    assert call and call.get("status") == 204, call
    # The client generated the identity of the intent and sent it with the request.
    match = re.search(r"operationID=(op_[^&]+)", call.get("query", ""))
    assert match, call.get("query")
    operation = match.group(1)

    # The receipt is readable by the session and the operation.
    receipt = request(f"/api/session/{session}/operation/{operation}", timeout=30)[0]["data"]
    assert receipt["state"] == "completed", receipt
    assert receipt["sessionID"] == session, receipt
    assert receipt["operationID"] == operation, receipt
    assert receipt.get("messageID"), receipt
    assert receipt["time"].get("completed"), receipt

    # A repeated request for the same identity observes the original result.
    started = len(chat.Llm.calls)
    request(f"/api/session/{session}/compact?operationID={operation}", method="POST", expected=204, timeout=120)
    bodies = provider_bodies(started)
    assert not bodies, bodies

    # The same identity for another session is a conflict.
    other = new_session(request, project)
    refused = request(f"/api/session/{other}/compact?operationID={operation}", method="POST", expected=409, timeout=30)
    assert "conflict" in json.dumps(refused), refused

    # A repeated request while the operation runs is a typed conflict.
    wait_idle(request, session)
    scenario = held("manual-running", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    client.submit("/compact")
    wait_for(
        lambda: len(compact_calls(proxy, session)) >= 2,
        "the compaction request never left the client",
        20,
    )
    running = re.search(r"operationID=(op_[^&]+)", compact_calls(proxy, session)[-1].get("query", ""))
    assert running, compact_calls(proxy, session)[-1].get("query")
    try:
        busy = request(
            f"/api/session/{session}/compact?operationID={running.group(1)}",
            method="POST",
            expected=409,
            timeout=30,
        )
        assert "running" in json.dumps(busy), busy
    finally:
        scenario["gate"].set()
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in compactions(database, session)),
        "the manual boundary was not published",
        40,
    )
    record("control-operation", {
        "session": session,
        "operation": operation,
        "state": receipt["state"],
        "repeatProviderCalls": len(bodies),
        "conflict": True,
        "running": True,
    })


# --- Phase 5: the integrated flow ---


def receipts(database, session):
    """The receipts the authority recorded for one session."""
    with sqlite3.connect(database, timeout=10) as connection:
        rows = connection.execute(
            "select id, state, cause, message_id, authority from session_operation where session_id=? order by time_created",
            (session,),
        ).fetchall()
    return [
        {
            "operationID": row[0],
            "state": row[1],
            "cause": row[2],
            "messageID": row[3],
            "authority": json.loads(row[4]),
        }
        for row in rows
    ]


def manual_boundaries(database, session):
    """The manual boundaries the session published."""
    return [row for row in compactions(database, session) if row.get("reason") == "manual"]


def transcript_lines(client, seconds=25):
    """The compaction lines the client painted in its viewport."""
    labels = ("Compaction", "Compacting", "Waiting for the compaction result")
    deadline = time.monotonic() + seconds
    while True:
        lines = [
            line.strip()
            for line in screen(client.output).splitlines()
            if any(label in line for label in labels)
        ]
        if lines or time.monotonic() >= deadline:
            return lines
        time.sleep(.1)


def operation_of(call):
    """The identity one compaction request carried."""
    match = re.search(r"operationID=(op_[^&]+)", (call or {}).get("query", ""))
    return match.group(1) if match else None


def new_identity():
    """A fresh identity of an operator intent."""
    return "op_" + uuid.uuid4().hex


def shortcut(client):
    """The keyboard shortcut of the compaction: the leader key and its chord."""
    client.send(b"\x18")
    client.send(b"c")


def in_thread(function):
    """Run one function in a thread and collect the failure it reports."""
    failures = []

    def target():
        try:
            function()
        except Exception as error:
            failures.append(error)

    thread = threading.Thread(target=target)
    thread.start()
    return thread, failures


def control_command_surface(project, other, request, attach, record, proxy, database, restart):
    """The command, its alias and the shortcut share the flow, the identity and the receipt."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-surface")
    assert client.visible("Alpha", seconds=30)

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    surfaces = []
    for index, (label, trigger) in enumerate((
        ("compact", lambda: client.submit("/compact")),
        ("summarize", lambda: client.submit("/summarize")),
        ("shortcut", lambda: shortcut(client)),
    )):
        wait_idle(request, session)
        admit(request, session, f"{TAIL} turn {index}", f"plan32-answer-turn-{index}")
        wait_idle(request, session)
        before = len(manual_boundaries(database, session))
        started = len(chat.Llm.calls)
        output = (
            "First handoff preserves the deployment constraint and plan32-surface-0.",
            "### Bloqueios\n- (none)\n# Decisões\n- Manter plan32-surface-1 e o limite anterior.",
            "```markdown\n- Verify plan32-surface-2 and retain the current scope.\n```",
        )[index]
        chat.Llm.next_scenario = stream(f"manual-{label}", output)
        trigger()
        wait_for(
            lambda: len(manual_boundaries(database, session)) > before,
            f"the {label} boundary was not published",
            40,
        )
        call = compact_call(proxy, session)
        assert call and call.get("status") == 204, (label, call)
        identity = operation_of(call)
        assert identity, (label, call.get("query"))
        bodies = provider_bodies(started)
        assert len(bodies) == 1, (label, bodies)
        boundary = manual_boundaries(database, session)[-1]
        assert boundary["summary"] == output.removeprefix("```markdown\n").removesuffix("\n```"), boundary
        if index:
            assert f"plan32-surface-{index - 1}" in bodies[0] and "<prior-summary>" in bodies[0], bodies
        surfaces.append({"surface": label, "operation": identity, "providerCalls": len(bodies)})

    # Every surface used an identity of its own, and every attempt left one
    # receipt and one boundary behind.
    assert len({item["operation"] for item in surfaces}) == 3, surfaces
    recorded = receipts(database, session)
    assert len(recorded) == 3, recorded
    assert all(item["state"] == "completed" for item in recorded), recorded
    assert len(manual_boundaries(database, session)) == 3, manual_boundaries(database, session)
    record("control-command-surface", {
        "session": session,
        "surfaces": surfaces,
        "receipts": len(recorded),
        "boundaries": len(manual_boundaries(database, session)),
        "transcriptLines": len(transcript_lines(client)),
    })


def control_duplicate_identity(project, other, request, attach, record, proxy, database, restart):
    """Two requests with one identity observe one result and one provider call."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-duplicate")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    identity = new_identity()
    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    request(f"/api/session/{session}/compact?operationID={identity}", method="POST", expected=204, timeout=120)
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    first = provider_bodies(started)
    assert len(first) == 1, first

    # The same identity observes the original result, with no new provider call.
    started = len(chat.Llm.calls)
    request(f"/api/session/{session}/compact?operationID={identity}", method="POST", expected=204, timeout=120)
    assert not provider_bodies(started), provider_bodies(started)

    receipt = request(f"/api/session/{session}/operation/{identity}", timeout=30)[0]["data"]
    assert receipt["state"] == "completed", receipt
    assert receipt["operationID"] == identity, receipt
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    record("control-duplicate-identity", {
        "session": session,
        "operation": identity,
        "state": receipt["state"],
        "providerCalls": len(first),
        "receipts": len(recorded),
        "boundaries": 1,
        "transcriptLines": len(transcript_lines(client)),
    })


def control_concurrent_intents(project, other, request, attach, record, proxy, database, restart):
    """Two intents at the same time: the second is refused and reaches no provider."""
    session = new_session(request, project)
    seed_system(database, session)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    scenario = held("manual-concurrent", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    started = len(chat.Llm.calls)
    worker, failures = in_thread(
        lambda: request(f"/api/session/{session}/compact", method="POST", expected=204, timeout=120)
    )
    try:
        wait_for(
            lambda: len(provider_bodies(started)) >= 1,
            "the first intent never reached the provider",
            20,
        )
        refused = request(f"/api/session/{session}/compact", method="POST", expected=409, timeout=30)
        bodies = provider_bodies(started)
        # The refused intent reached no provider and published nothing.
        assert len(bodies) == 1, bodies
        assert "busy" in json.dumps(refused), refused
    finally:
        scenario["gate"].set()
        worker.join(timeout=120)
    assert not failures, failures
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    recorded = receipts(database, session)
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    assert len(recorded) == 2, recorded
    assert sorted(item["state"] for item in recorded) == ["completed", "failed"], recorded
    record("control-concurrent-intents", {
        "session": session,
        "status": 409,
        "kind": "busy",
        "providerCalls": len(provider_bodies(started)),
        "receipts": len(recorded),
        "boundaries": 1,
    })


def control_parallel_session(project, other, request, attach, record, proxy, database, restart):
    """Two sessions compact at the same time and keep their own result."""
    first = new_session(request, project)
    second = new_session(request, project)
    for session in (first, second):
        seed_system(database, session)
        admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
        admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, first)
    wait_idle(request, second)

    scenarios = [
        held("manual-first", summary("plan32-summary-first")),
        held("manual-second", summary("plan32-summary-second")),
    ]
    chat.Llm.queue = list(scenarios)
    started = len(chat.Llm.calls)
    identities = [new_identity(), new_identity()]

    def compact(session, identity):
        request(f"/api/session/{session}/compact?operationID={identity}", method="POST", expected=204, timeout=180)

    workers = [
        in_thread(lambda: compact(first, identities[0])),
        in_thread(lambda: compact(second, identities[1])),
    ]
    try:
        wait_for(
            lambda: len(provider_bodies(started)) >= 2,
            "the two compactions never ran at the same time",
            30,
        )
        for scenario in scenarios:
            scenario["gate"].set()
        for worker, _ in workers:
            worker.join(timeout=180)
    finally:
        for scenario in scenarios:
            scenario["gate"].set()
    failures = [error for _, errors in workers for error in errors]
    assert not failures, failures
    assert len(provider_bodies(started)) == 2, provider_bodies(started)
    markers = []
    for session in (first, second):
        recorded = receipts(database, session)
        assert len(recorded) == 1, recorded
        assert recorded[0]["state"] == "completed", recorded
        boundaries = manual_boundaries(database, session)
        assert len(boundaries) == 1, boundaries
        markers.append(boundaries[0].get("summary", ""))
    # Each session kept the summary of its own run: the two boundaries carry
    # different markers, so no session received the summary of the other.
    carried = sorted(
        "plan32-summary-first" if "plan32-summary-first" in marker else "plan32-summary-second"
        for marker in markers
    )
    assert carried == ["plan32-summary-first", "plan32-summary-second"], carried
    record("control-parallel-session", {
        "sessions": [first, second],
        "providerCalls": len(provider_bodies(started)),
        "receipts": [len(receipts(database, first)), len(receipts(database, second))],
        "boundaries": [len(manual_boundaries(database, first)), len(manual_boundaries(database, second))],
    })


def control_prompt_during_compaction(project, other, request, attach, record, proxy, database, restart):
    """A prompt admitted during the compaction waits for it and runs after it."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-prompt-during")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    scenario = held("manual-during", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    started = len(chat.Llm.calls)
    client.submit("/compact")
    wait_for(
        lambda: len(provider_bodies(started)) >= 1,
        "the compaction never reached the provider",
        20,
    )

    # The prompt is admitted while the compaction owns the session.
    chat.Llm.next_scenario = stream("prompt-during", "plan32-answer-during")
    request(f"/api/session/{session}/prompt", {"prompt": {"text": "plan32-during-prompt"}}, timeout=60)
    assert len(provider_bodies(started)) == 1, provider_bodies(started)
    scenario["gate"].set()

    # The compaction finishes first and the admitted prompt runs after it.
    wait_for(
        lambda: any("plan32-during-prompt" in body for body in provider_bodies(started)),
        "the admitted prompt never reached the provider",
        120,
    )
    bodies = provider_bodies(started)
    assert len(bodies) == 2, bodies
    assert "plan32-during-prompt" not in bodies[0], bodies
    wait_idle(request, session)
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "completed", recorded
    record("control-prompt-during-compaction", {
        "session": session,
        "providerCalls": len(bodies),
        "order": ["summary", "prompt"],
        "boundaries": 1,
        "receipts": len(recorded),
    })


def control_location_swap(project, other, request, attach, record, proxy, database, restart):
    """A request that carries another Location still summarizes the own window."""
    session = new_session(request, project)
    seed_system(database, session)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-location", summary(SUMMARY))
    # The request carries the Location of another project.
    request(
        f"/api/session/{session}/compact",
        method="POST",
        expected=204,
        timeout=120,
        directory=other,
    )
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    bodies = provider_bodies(started)
    assert len(bodies) == 1, bodies
    assert HEAD in bodies[0], "the summary did not read the window of the session"
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "completed", recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    record("control-location-swap", {
        "session": session,
        "location": str(other),
        "sessionDirectory": str(project),
        "providerCalls": len(bodies),
        "boundaries": 1,
        "receipts": len(recorded),
    })


def control_cancel_after_commit(project, other, request, attach, record, proxy, database, restart):
    """A cancellation after the commit leaves the boundary and the receipt."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-cancel-late")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    chat.Llm.next_scenario = stream("manual-commit", summary(SUMMARY))
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    # The commit already happened, so the interruption cannot undo it.
    request(f"/api/session/{session}/interrupt", method="POST", expected=204, timeout=20)
    time.sleep(1)
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "completed", recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    kinds = [event["type"] for event in durable_events(database, "session.next.compaction")]
    assert not any(kind.endswith(".cancelled") for kind in kinds), kinds
    record("control-cancel-after-commit", {
        "session": session,
        "state": recorded[0]["state"],
        "boundaries": 1,
        "receipts": len(recorded),
        "cancelled": False,
    })


def control_drain_failure(project, other, request, attach, record, proxy, database, restart):
    """The summary keeps its own result when the drain that follows fails."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-drain-failure")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "completed", recorded

    # The drain that follows fails at the provider.
    chat.Llm.next_scenario = {"name": "transport", "kind": "transport"}
    request(f"/api/session/{session}/prompt", {"prompt": {"text": "plan32-drain-failure"}}, timeout=60)
    wait_for(
        lambda: len(provider_bodies(started)) >= 2,
        "the failing drain never reached the provider",
        60,
    )
    wait_idle(request, session)
    # The result of the summary does not depend on the drain that followed it.
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "completed", recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    record("control-drain-failure", {
        "session": session,
        "providerCalls": len(provider_bodies(started)),
        "state": recorded[0]["state"],
        "boundaries": 1,
        "receipts": len(recorded),
    })


def control_loss_before_admission(project, other, request, attach, record, proxy, database, restart):
    """A response lost before the admission leaves no receipt and no boundary."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-loss-before")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    started = len(chat.Llm.calls)
    proxy.faults[f"/api/session/{session}/compact"] = "drop-before"
    client.submit("/compact")
    # The authority never admitted the intent, so the client says so.
    assert wait_screen(client, "no record of this compaction", seconds=25), screen(client.output)[-400:]
    assert not provider_bodies(started), provider_bodies(started)
    assert not manual_boundaries(database, session), manual_boundaries(database, session)
    assert not receipts(database, session), receipts(database, session)
    record("control-loss-before-admission", {
        "session": session,
        "reported": "absent",
        "providerCalls": 0,
        "boundaries": 0,
        "receipts": 0,
    })


def control_loss_after_admission(project, other, request, attach, record, proxy, database, restart):
    """A response lost while the operation runs leaves a running receipt."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-loss-during")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    release = threading.Event()
    proxy.faults[f"/api/session/{session}/compact"] = {"mode": "detach", "release": release}
    scenario = held("manual-detached", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    started = len(chat.Llm.calls)
    client.submit("/compact")
    wait_for(
        lambda: len(provider_bodies(started)) >= 1,
        "the compaction never reached the provider",
        20,
    )
    # The authority admitted the operation and runs it. The client loses the
    # response and asks the authority for the receipt of its intent.
    release.set()
    assert wait_screen(client, "still running", seconds=25), screen(client.output)[-400:]
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "running", recorded

    scenario["gate"].set()
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        60,
    )
    wait_for(
        lambda: all(item["state"] == "completed" for item in receipts(database, session)),
        "the receipt of the detached attempt did not reach its outcome",
        30,
    )
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    assert len(provider_bodies(started)) == 1, provider_bodies(started)
    # The next turn consumes the recovered boundary and not the summarized head.
    started = len(chat.Llm.calls)
    admit(request, session, NEW_TURN, "plan32-next-answer")
    window = [body for body in provider_bodies(started) if NEW_TURN in body]
    assert window, provider_bodies(started)
    assert SUMMARY in window[0], "the next turn dropped the recovered summary"
    assert HEAD not in window[0], "the next turn kept the summarized head"
    record("control-loss-after-admission", {
        "session": session,
        "reported": "running",
        "state": recorded[0]["state"],
        "providerCalls": len(provider_bodies(started)),
        "boundaries": 1,
        "receipts": len(recorded),
    })


def control_loss_after_commit(project, other, request, attach, record, proxy, database, restart):
    """A response lost after the commit is recovered by the receipt."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-loss-after")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    proxy.faults[f"/api/session/{session}/compact"] = "drop"
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    # The client asks the authority for the receipt of its intent and the
    # receipt names the boundary that was published.
    assert wait_screen(client, SUMMARY, seconds=30), screen(client.output)[-400:]
    assert any(
        call["route"].startswith(f"/api/session/{session}/operation/")
        for call in proxy.calls
    ), "the client did not ask the authority for the receipt of its intent"
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "completed", recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    assert len(provider_bodies(started)) == 1, provider_bodies(started)
    # The next turn consumes the recovered boundary and not the summarized head.
    started = len(chat.Llm.calls)
    admit(request, session, NEW_TURN, "plan32-next-answer")
    window = [body for body in provider_bodies(started) if NEW_TURN in body]
    assert window, provider_bodies(started)
    assert SUMMARY in window[0], "the next turn dropped the recovered summary"
    assert HEAD not in window[0], "the next turn kept the summarized head"
    record("control-loss-after-commit", {
        "session": session,
        "reported": "reconciled",
        "state": recorded[0]["state"],
        "providerCalls": len(provider_bodies(started)),
        "boundaries": 1,
        "receipts": len(recorded),
        "transcriptLines": len(transcript_lines(client)),
    })


def control_sse_loss(project, other, request, attach, record, proxy, database, restart):
    """A lost event does not hide the boundary: the reconnect reads the history."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-sse-loss")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    proxy.drop_types.update({
        "session.next.compaction.started",
        "session.next.compaction.delta",
        "session.next.compaction.ended",
    })
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    proxy.drop_types.clear()
    # The client reconnects and reads the history the boundary left behind.
    streams = sum(call["route"] == "/global/event" for call in proxy.calls)
    proxy.disconnect()
    wait_for(
        lambda: sum(call["route"] == "/global/event" for call in proxy.calls) > streams,
        "the client did not reconnect",
        40,
    )
    assert wait_screen(client, SUMMARY, seconds=40), screen(client.output)[-400:]
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "completed", recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    assert len(provider_bodies(started)) == 1, provider_bodies(started)
    record("control-sse-loss", {
        "session": session,
        "suppressed": proxy.suppressed,
        "state": recorded[0]["state"],
        "providerCalls": len(provider_bodies(started)),
        "boundaries": 1,
        "receipts": len(recorded),
        "transcriptLines": len(transcript_lines(client)),
    })


def control_out_of_order(project, other, request, attach, record, proxy, database, restart):
    """A replay out of order does not bring a concluded compaction back to life."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-out-of-order")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    proxy.defer_types.update({"session.next.compaction.started", "session.next.compaction.delta"})
    proxy.flush_types.add("session.next.compaction.ended")
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    proxy.defer_types.clear()
    proxy.flush_types.clear()
    # The conclusion reached the client before the events that precede it.
    assert wait_screen(client, SUMMARY, seconds=30), screen(client.output)[-400:]
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "completed", recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    assert len(provider_bodies(started)) == 1, provider_bodies(started)
    record("control-out-of-order", {
        "session": session,
        "state": recorded[0]["state"],
        "providerCalls": len(provider_bodies(started)),
        "boundaries": 1,
        "receipts": len(recorded),
        "transcriptLines": len(transcript_lines(client)),
    })


def control_reconnect_in_progress(project, other, request, attach, record, proxy, database, restart):
    """A reconnect during the run repeats neither the request nor the boundary."""
    session = new_session(request, project)
    seed_system(database, session)
    client = attach(None, session, "plan32-reconnect")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    scenario = held("manual-reconnect", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    started = len(chat.Llm.calls)
    client.submit("/compact")
    wait_for(
        lambda: len(provider_bodies(started)) >= 1,
        "the compaction never reached the provider",
        20,
    )
    requests = len(compact_calls(proxy, session))
    streams = sum(call["route"] == "/global/event" for call in proxy.calls)
    proxy.disconnect()
    wait_for(
        lambda: sum(call["route"] == "/global/event" for call in proxy.calls) > streams,
        "the client did not reconnect",
        40,
    )
    # The reconnect repeats neither the request nor the provider call.
    assert len(compact_calls(proxy, session)) == requests, compact_calls(proxy, session)
    assert len(provider_bodies(started)) == 1, provider_bodies(started)
    scenario["gate"].set()
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        60,
    )
    wait_for(
        lambda: all(item["state"] == "completed" for item in receipts(database, session)),
        "the receipt of the running attempt did not reach its outcome",
        30,
    )
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    assert len(provider_bodies(started)) == 1, provider_bodies(started)
    record("control-reconnect-in-progress", {
        "session": session,
        "requests": len(compact_calls(proxy, session)),
        "providerCalls": len(provider_bodies(started)),
        "boundaries": 1,
        "receipts": len(recorded),
        "state": recorded[0]["state"],
    })


def control_restart_orphan(project, other, request, attach, record, proxy, database, restart):
    """A restart leaves an orphan record, and the next admission closes it."""
    session = new_session(request, project)
    seed_system(database, session)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    scenario = held("manual-orphan", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    started = len(chat.Llm.calls)
    identity = new_identity()
    worker, failures = in_thread(
        lambda: request(
            f"/api/session/{session}/compact?operationID={identity}",
            method="POST",
            expected=204,
            timeout=120,
        )
    )
    wait_for(
        lambda: len(provider_bodies(started)) >= 1,
        "the compaction never reached the provider",
        20,
    )
    # The authority disappears with the operation still running.
    restart()
    scenario["gate"].set()
    worker.join(timeout=30)
    recorded = receipts(database, session)
    assert len(recorded) == 1, recorded
    assert recorded[0]["state"] == "running", recorded

    # The next admission closes the orphan without a new provider call for it.
    admit(request, session, f"{TAIL} after restart", "plan32-answer-restart")
    wait_idle(request, session)
    chat.Llm.next_scenario = stream("manual-after-restart", summary("plan32-summary-restart"))
    started = len(chat.Llm.calls)
    request(f"/api/session/{session}/compact", method="POST", expected=204, timeout=120)
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    recorded = receipts(database, session)
    assert len(recorded) == 2, recorded
    orphan = [item for item in recorded if item["operationID"] == identity]
    assert orphan and orphan[0]["state"] == "cancelled", recorded
    assert orphan[0]["cause"] == "canceled", recorded
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    assert len(provider_bodies(started)) == 1, provider_bodies(started)
    record("control-restart-orphan", {
        "session": session,
        "orphan": orphan[0],
        "receipts": len(recorded),
        "boundaries": 1,
        "providerCalls": len(provider_bodies(started)),
    })


def control_v1_session(project, other, request, attach, record, proxy, database, restart):
    """A confirmed V1 session is summarized by the legacy route."""
    created = request("/session", {"model": MODEL})[0]
    session = created.get("id") or created["data"]["id"]
    seed_v1(database, session, count=3)
    # The readiness of this client is the legacy history it paints, because
    # the model chip of a V1 session can show the model id before the
    # catalog resolves its name.
    client = attach(None, session, "plan32-v1", ready="legacy turn 0")
    assert client.visible("legacy turn 0", seconds=30)

    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-v1", "plan32-v1-summary")
    client.submit("/compact")
    # The legacy route owns the summary of a V1 session.
    wait_for(
        lambda: any(
            message["info"].get("summary")
            for message in request(f"/session/{session}/message", timeout=30)[0]
        ),
        "the legacy session published no summary",
        60,
    )
    legacy = request(f"/session/{session}/message", timeout=30)[0]
    assert any(message["info"].get("summary") for message in legacy), legacy
    assert len(provider_bodies(started)) >= 1, provider_bodies(started)
    # The V2 projection holds no boundary of its own.
    assert not manual_boundaries(database, session), manual_boundaries(database, session)
    record("control-v1-session", {
        "session": session,
        "providerCalls": len(provider_bodies(started)),
        "legacyMessages": len(legacy),
        "legacySummary": True,
        "v2Boundaries": 0,
    })


def control_compacted_no_material(project, other, request, attach, record, proxy, database, restart):
    """A session already compacted without new material is refused without a call."""
    session = new_session(request, project)
    client = attach(None, session, "plan32-no-material")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    wait_idle(request, session)

    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    assert len(provider_bodies(started)) == 1, provider_bodies(started)

    # The whole conversation was summarized, so there is nothing new to read.
    started = len(chat.Llm.calls)
    refused = request(f"/api/session/{session}/compact", method="POST", expected=400, timeout=30)
    assert not provider_bodies(started), provider_bodies(started)
    assert "empty" in json.dumps(refused), refused
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    record("control-compacted-no-material", {
        "session": session,
        "status": 400,
        "kind": "empty",
        "providerCalls": 0,
        "boundaries": 1,
    })


def control_empty_line(project, other, request, attach, record, proxy, database, restart):
    """A session without material keeps the refusal of the V2 route on the line."""
    session = new_session(request, project)
    client = attach(None, session, "plan32-empty-line")
    assert client.visible("Alpha", seconds=30)

    started = len(chat.Llm.calls)
    client.submit("/compact")
    # The V2 route refused the empty window and the legacy route refused with
    # it, so the line keeps the cause of the V2 route.
    assert wait_screen(client, "Compaction refused", seconds=30), screen(client.output)[-400:]
    assert "nothing new to summarize" in screen(client.output), screen(client.output)[-400:]
    assert not provider_bodies(started), provider_bodies(started)
    record("control-empty-line", {
        "session": session,
        "providerCalls": 0,
        "refused": True,
    })


def control_mixed_session(project, other, request, attach, record, proxy, database, restart):
    """A mixed session keeps its legacy history and summarizes only the V2 window."""
    session = new_session(request, project)
    seed_system(database, session)
    seed_v1(database, session, count=3)
    client = attach(None, session, "plan32-mixed")
    assert client.visible("Alpha", seconds=30)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")
    wait_idle(request, session)

    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-mixed", summary(SUMMARY))
    client.submit("/compact")
    wait_for(
        lambda: any(row.get("reason") == "manual" for row in manual_boundaries(database, session)),
        "the manual boundary was not published",
        40,
    )
    bodies = provider_bodies(started)
    assert len(bodies) == 1, bodies
    assert HEAD in bodies[0], "the summary did not read the V2 window"
    assert V1 not in bodies[0], "the summary read the legacy history"
    # The legacy history of the session stays readable by the legacy route.
    legacy = request(f"/session/{session}/message", timeout=30)[0]
    assert len(legacy) >= 3, legacy
    assert len(manual_boundaries(database, session)) == 1, manual_boundaries(database, session)
    record("control-mixed-session", {
        "session": session,
        "providerCalls": len(bodies),
        "legacyMessages": len(legacy),
        "boundaries": 1,
    })



SCENARIOS = (
    ("control-window", control_window),
    ("control-operation", control_operation),
    ("control-previous-summary", control_previous_summary),
    ("control-invalid-summary", control_invalid_summary),
    ("control-invalid-termination", control_invalid_termination),
    ("control-manual-failure-details", control_manual_failure_details),
    ("control-truncated-lost-and-restart", control_truncated_lost_and_restart),
    ("control-truncated-after-detach", control_truncated_after_detach),
    ("control-indicator", control_indicator),
    ("control-summary", control_summary),
    ("control-reconciliation-outside-page", control_reconciliation_outside_page),
    ("control-reconciliation-lost-response", control_reconciliation_lost_response),
    ("control-reconciliation-foreign", control_reconciliation_foreign),
    ("control-reconciliation-first-query", control_reconciliation_first_query),
    ("control-cancel", control_cancel),
    ("control-busy", control_busy),
    ("control-empty", control_empty),
    ("control-command-surface", control_command_surface),
    ("control-duplicate-identity", control_duplicate_identity),
    ("control-concurrent-intents", control_concurrent_intents),
    ("control-parallel-session", control_parallel_session),
    ("control-prompt-during-compaction", control_prompt_during_compaction),
    ("control-location-swap", control_location_swap),
    ("control-cancel-after-commit", control_cancel_after_commit),
    ("control-drain-failure", control_drain_failure),
    ("control-loss-before-admission", control_loss_before_admission),
    ("control-loss-after-admission", control_loss_after_admission),
    ("control-loss-after-commit", control_loss_after_commit),
    ("control-sse-loss", control_sse_loss),
    ("control-out-of-order", control_out_of_order),
    ("control-reconnect-in-progress", control_reconnect_in_progress),
    ("control-restart-orphan", control_restart_orphan),
    ("control-v1-session", control_v1_session),
    ("control-compacted-no-material", control_compacted_no_material),
    ("control-empty-line", control_empty_line),
    ("control-mixed-session", control_mixed_session),
)


def qualify(root, project, other, request, attach, record, proxy, database, bun, restart=None):
    baseline(root, record, bun)
    selected = os.environ.get("POSITRONIC_PLAN32_SCENARIOS", "")
    clients = []

    def tracked_attach(*args, **kwargs):
        """The client of a scenario, so the scenario can close it with itself."""
        client = attach(*args, **kwargs)
        clients.append(client)
        return client

    for label, scenario in SCENARIOS:
        if selected and label not in selected.split(","):
            continue
        started = len(chat.Llm.calls)
        # The provider serves one scenario per call, so a scenario starts with
        # an empty queue and no pending answer.
        chat.Llm.queue = []
        chat.Llm.next_scenario = None
        try:
            scenario(project, other, request, tracked_attach, record, proxy, database, restart)
        finally:
            # The clients of the scenario are closed with it, so the run does
            # not keep the TUI of every scenario alive.
            for client in clients:
                client.close()
            clients.clear()
            with (root / "provider-calls.jsonl").open("a") as log:
                for call in chat.Llm.calls[started:]:
                    log.write(json.dumps({"scenario": label, "path": call["path"], "body": call["body"]}) + "\n")
