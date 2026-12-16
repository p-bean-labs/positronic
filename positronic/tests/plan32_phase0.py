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
SHORT = "the summary skipped the whole template"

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


def control_window(project, request, attach, record, proxy, database):
    """The window the manual compaction reads and the one the next turn consumes."""
    session = new_session(request, project)
    seed_system(database, session)
    seed_v1(database, session)
    client = attach(None, session, "plan32-window")
    assert client.visible("Alpha", seconds=30), "the fixture model did not render"

    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    started = len(chat.Llm.calls)
    chat.Llm.next_scenario = stream("manual-summary", summary(SUMMARY))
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
    assert HEAD in bodies[0], "the summarizer did not read the summarized head"
    assert TAIL not in bodies[0], "the summarizer read the retained tail"
    assert SYSTEM not in bodies[0], "the summarizer read the retained system update"
    assert V1 not in bodies[0], "the summarizer read the legacy history"
    assert "<prior-summary>" not in bodies[0], "the first compaction had a previous summary"

    boundary = [row for row in compactions(database, session) if row.get("reason") == "manual"][-1]
    assert SUMMARY in boundary.get("summary", ""), boundary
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
    assert SUMMARY in window, "the next turn dropped the stored summary"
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


def control_previous_summary(project, request, attach, record, proxy, database):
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


def control_invalid_summary(project, request, attach, record, proxy, database):
    """A summary outside the template is refused and the boundary is preserved."""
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
    # CONTROL: the free text outside the template is refused with its own
    # reason, and the boundary published before it stays.
    assert len(SHORT) == 38, len(SHORT)
    assert call.get("status") == 400, call
    assert "invalid" in call.get("body", ""), call
    assert len(bodies) == 1, bodies
    assert len(after) == len(before), after
    assert all(row.get("summary") != SHORT for row in after), after
    record("control-invalid-summary", {
        "session": session,
        "http": call.get("status"),
        "length": len(SHORT),
        "kind": "invalid",
        "providerCalls": len(bodies),
        "boundaries": len(after),
    })


def control_invalid_termination(project, request, attach, record, proxy, database):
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
    assert call.get("status") == 400, call
    assert "invalid" in call.get("body", ""), call
    assert len(bodies) == 1, bodies
    assert not compactions(database, session), compactions(database, session)
    record("control-invalid-termination", {
        "session": session,
        "http": call.get("status"),
        "finish": "length",
        "kind": "invalid",
        "providerCalls": len(bodies),
        "boundaries": 0,
    })


def control_indicator(project, request, attach, record, proxy, database):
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


def control_summary(project, request, attach, record, proxy, database):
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


def control_reconciliation_outside_page(project, request, attach, record, proxy, database):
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
    assert "was published" not in screen(client.output), "the client claimed a publication it cannot prove"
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


def control_reconciliation_lost_response(project, request, attach, record, proxy, database):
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
    reads = [call for call in proxy.calls if call["route"].startswith(f"/api/session/{session}/operation/")]
    assert reads, "the client did not ask the authority for the receipt of its intent"
    assert wait_screen(client, "Compaction", seconds=25), screen(client.output)[-400:]
    # The line of the conclusion and the summary it carries reach the screen
    # together, but the client converges by reading the receipt and the
    # boundary, so the observation waits for the summary.
    assert wait_screen(client, SUMMARY, seconds=25), screen(client.output)[-400:]
    assert "was published" not in screen(client.output), "the client claimed a publication it cannot prove"
    record("control-reconciliation-lost-response", {
        "session": session,
        "reported": "reconciled",
        "boundary": True,
        "receiptReads": len(reads),
    })


def control_reconciliation_foreign(project, request, attach, record, proxy, database):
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
    assert "was published" not in screen(client.output), "the client claimed a publication it cannot prove"
    boundaries = [row for row in compactions(database, session) if row.get("reason") == "manual"]
    assert len(boundaries) == 1, boundaries
    record("control-reconciliation-foreign", {
        "session": session,
        "foreign": foreign.get("id"),
        "ownBoundaries": 0,
        "reported": "absent",
    })


def control_reconciliation_first_query(project, request, attach, record, proxy, database):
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
    assert "was published" not in screen(client.output), "the client claimed a publication it cannot prove"
    boundaries = [row for row in compactions(database, session) if row.get("reason") == "manual"]
    assert len(boundaries) == 1, boundaries
    record("control-reconciliation-first-query", {
        "session": session,
        "firstRead": 500,
        "ownBoundaries": 0,
        "reported": "pending",
    })


def control_cancel(project, request, attach, record, proxy, database):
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


def control_busy(project, request, attach, record, proxy, database):
    """A second compaction while one owns the session is refused."""
    session = new_session(request, project)
    seed_system(database, session)
    admit(request, session, f"{HEAD} " + "h" * 40_000, "plan32-answer-head")
    admit(request, session, f"{TAIL} request", "plan32-answer-tail")

    wait_idle(request, session)
    scenario = held("manual-busy", summary(SUMMARY))
    chat.Llm.next_scenario = scenario
    started = len(chat.Llm.calls)

    def first():
        request(f"/api/session/{session}/compact", method="POST", expected=204, timeout=120)

    worker = threading.Thread(target=first)
    worker.start()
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


def control_empty(project, request, attach, record, proxy, database):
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


def control_operation(project, request, attach, record, proxy, database):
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


SCENARIOS = (
    ("control-window", control_window),
    ("control-operation", control_operation),
    ("control-previous-summary", control_previous_summary),
    ("control-invalid-summary", control_invalid_summary),
    ("control-invalid-termination", control_invalid_termination),
    ("control-indicator", control_indicator),
    ("control-summary", control_summary),
    ("control-reconciliation-outside-page", control_reconciliation_outside_page),
    ("control-reconciliation-lost-response", control_reconciliation_lost_response),
    ("control-reconciliation-foreign", control_reconciliation_foreign),
    ("control-reconciliation-first-query", control_reconciliation_first_query),
    ("control-cancel", control_cancel),
    ("control-busy", control_busy),
    ("control-empty", control_empty),
)


def qualify(root, project, request, attach, record, proxy, database, bun):
    baseline(root, record, bun)
    selected = os.environ.get("POSITRONIC_PLAN32_SCENARIOS", "")
    for label, scenario in SCENARIOS:
        if selected and label not in selected.split(","):
            continue
        started = len(chat.Llm.calls)
        try:
            scenario(project, request, attach, record, proxy, database)
        finally:
            with (root / "provider-calls.jsonl").open("a") as log:
                for call in chat.Llm.calls[started:]:
                    log.write(json.dumps({"scenario": label, "path": call["path"], "body": call["body"]}) + "\n")
