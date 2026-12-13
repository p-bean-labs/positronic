"""Qualify shared stash and three selection controls through two real attach PTYs."""

import json
import re
import threading
from urllib.parse import parse_qsl, urlencode


def qualify(root, project, request, attach, record, proxies, first_port, second_port, session, chat, wait_for, viewport_markers):
    api = f"/api/session/{session}"
    for proxy in proxies.values():
        proxy.overrides.update({"/provider": {"all": [], "default": {}, "connected": []},
                                "/config/providers": {"providers": {}, "default": {}}})
    first = attach(first_port, session, "phase4-first", shared=True)
    state = root / "state/opencode"

    def rows(name):
        file = state / f"prompt-{name}.jsonl"
        return [json.loads(line)["input"] for line in file.read_text().splitlines()] if file.exists() else []

    def stash(client, text):
        offset = len(client.output)
        client.send(text.encode())
        assert client.visible(text, offset)
        client.send(b"\x0f")

    stash(first, "phase4-original")
    wait_for(lambda: rows("stash") == ["phase4-original"], "initial stash write")
    second = attach(second_port, session, "phase4-second", shared=True)
    stash(first, "phase4-peer-append")
    wait_for(lambda: rows("stash") == ["phase4-original", "phase4-peer-append"], "peer stash append")
    offset = len(second.output)
    second.send(b"\x05")
    assert second.visible("phase4-original", offset), "stash pop did not restore the observed entry"
    wait_for(lambda: rows("stash") == ["phase4-peer-append"], "stale stash removal deleted the peer append")
    second.send(b"\x15")
    second.close()
    second = attach(second_port, session, "phase4-reopened", shared=True)
    offset = len(second.output)
    second.send(b"\x05")
    assert second.visible("phase4-peer-append", offset), "reopened stash lacked the peer append"
    wait_for(lambda: rows("stash") == [], "reopened stash removal did not publish")
    second.send(b"\x15")
    record("shared-stash", {"secondPopped": "phase4-original", "survived": "phase4-peer-append", "afterReopen": []})

    def close(client, title):
        client.send(b"\x03")
        wait_for(lambda: not viewport_markers(client.output, pattern=title), f"{title} did not close")

    def submit(client, line):
        client.send(line.encode())
        wait_for(lambda: viewport_markers(client.output, pattern=re.escape(line)), f"typed text missing: {line}")
        client.send(b"\r")

    def select(client, command, title, choice):
        offset = len(client.output)
        submit(client, command)
        assert client.visible(title, offset), f"selector did not open: {title}"
        offset = len(client.output)
        client.send(choice.encode())
        assert client.visible(choice, offset), f"selector query was not entered: {choice}"
        client.send(b"\r")

    def snapshot():
        return request(api)[0]["data"]

    def model_is(name, variant=None):
        model = snapshot().get("model", {})
        return model.get("id") == name and model.get("variant", "default") == (variant or "default")

    def turn(client, directory, model, agent, variant=None):
        expected_provider = model.split("-")[0]
        name = "alpha-turn" if expected_provider == "alpha" else "beta-turn"
        scenario = chat.stream_scenario(name, expected_provider)
        scenario["gate"].set()
        start = len(chat.Llm.calls)
        chat.Llm.next_scenario = scenario
        offset = len(client.output)
        submit(client, f"phase4-turn-{start}")
        wait_for(lambda: len(chat.Llm.calls) == start + 1, "selection turn did not reach provider")
        assert client.visible(chat.MARK[name][1], offset, seconds=20)
        wait_for(lambda: session not in request("/api/session/active", directory=directory)[0]["data"], "turn did not settle")
        provider = chat.Llm.calls[start]
        assert provider["path"] == f"/{expected_provider}/v1/chat/completions"
        body = provider["body"]
        assert body["model"] == model
        if variant == "careful":
            assert body.get("fixture_variant_tag") == "careful", body
        else:
            assert "fixture_variant_tag" not in body
        history = request(api + "/history?limit=100")[0]["data"]
        step = [event["data"] for event in history if event["type"] == "session.next.step.started"][-1]
        assert step["agent"] == agent and step["model"]["id"] == model, step
        stored = snapshot()
        assert stored["location"]["directory"] == str(directory) and stored["agent"] == agent
        assert model_is(model, variant)
        return {"location": str(directory.relative_to(root)), "agent": stored["agent"], "model": stored["model"],
                "providerPath": provider["path"], "providerVariant": body.get("fixture_variant_tag")}

    peer_offset = len(second.output)
    select(first, "/agents", "Select agent", "phasefour")
    wait_for(lambda: snapshot().get("agent") == "phasefour", "agent selector did not persist")
    first_offset = len(first.output)
    select(second, "/models", "Select model", "Beta Model")
    wait_for(lambda: model_is("beta-model"), "model selector did not persist")
    assert first.visible("Beta Model", first_offset), "peer did not render Beta"
    assert second.visible("Phasefour", peer_offset), "peer did not render the selected agent"
    wait_for(lambda: not viewport_markers(second.output, pattern="Select model"), "model chooser did not finish")
    if viewport_markers(second.output, pattern="Select variant"):
        close(second, "Select variant")
    select(first, "/variants", "Select variant", "careful")
    wait_for(lambda: model_is("beta-model", "careful"), "/variants did not persist")
    assert second.visible("careful", second.redraw(), seconds=8), "peer did not render the selected variant"
    before = turn(second, project, "beta-model", "phasefour", "careful")

    destination = project / "moved"
    destination.mkdir()
    moved_catalog = "/api/model?" + urlencode({"location[directory]": str(destination)})
    older = {"captured": threading.Event(), "release": threading.Event()}
    proxy = proxies["attach1"]
    proxy.read_faults[api] = older
    catalog_read = {"directory": str(destination), "captured": threading.Event(), "release": threading.Event()}
    proxy.catalog_gate = catalog_read
    # Trigger a read of the old session and hold that response until after the move.
    request(api + "/agent", {"agent": "phasefour"}, expected=204)
    assert older["captured"].wait(10), "old session read did not start"
    request("/experimental/control-plane/move-session",
            {"sessionID": session, "destination": {"directory": str(destination)}}, expected=204)
    wait_for(lambda: snapshot()["location"]["directory"] == str(destination), "authority did not move session")
    older["release"].set()
    wait_for(lambda: any(call["route"] == "/api/model" and str(destination) in
                         dict(parse_qsl(call["query"])).values()
                         for call in proxy.calls), "first client did not request the new Location catalog")
    assert catalog_read["captured"].wait(10), "moved catalog did not start"
    # The model being rendered may still be the stored ID while its scoped catalog loads.
    offset = len(first.output)
    submit(first, "/models")
    assert first.visible("Loading models for this location", offset)
    catalog_read["release"].set()
    proxy.catalog_gate = None
    assert first.visible("Beta Model", offset), "moved catalog did not populate the open selector"
    close(first, "Select model")
    catalog = request(moved_catalog, directory=destination)[0]["data"]
    assert {"alpha-model", "beta-model"} <= {item["id"] for item in catalog if item["enabled"]}
    assert not any(item["id"] == "obsolete" and item["enabled"] for item in catalog)

    proxy = proxies["attach2"]
    stream_count = sum(call["route"] == "/global/event" for call in proxy.calls)
    proxy.held.set()
    select(first, "/agents", "Select agent", "build")
    wait_for(lambda: snapshot()["agent"] == "build", "agent did not switch after move")
    wait_for(lambda: not viewport_markers(first.output, pattern="Select agent"), "agent chooser did not close")
    select(first, "/variants", "Select variant", "Default")
    wait_for(lambda: model_is("beta-model"), "variant did not reset after move")
    wait_for(lambda: not viewport_markers(first.output, pattern="Select variant"), "variant chooser did not close")
    select(first, "/models", "Select model", "Alpha Model")
    wait_for(lambda: model_is("alpha-model"), "model did not switch after move")
    for kind in ("agent", "model"):
        assert any(call["method"] == "POST" and call["route"] == api + "/" + kind and
                   dict(parse_qsl(call["query"])).get("directory") == str(destination)
                   for call in proxies["attach1"].calls), f"{kind} request used the old Location"
    proxy.disconnect()
    proxy.held.clear()
    wait_for(lambda: sum(call["route"] == "/global/event" for call in proxy.calls) > stream_count, "SSE did not reconnect")
    wait_for(lambda: viewport_markers(second.output, pattern=r"Build.*Alpha Model"),
             "peer did not render Build and Alpha after the new handshake")
    after = turn(second, destination, "alpha-model", "build")
    before_provider = len(chat.Llm.calls)
    request(api + "/model", {"model": {"providerID": "beta", "id": "obsolete"}}, expected=204)
    submit(second, "phase4-explicit-obsolete")
    wait_for(lambda: viewport_markers(second.output, pattern=r"[Mm]odel(?: is)? unavailable"),
             "obsolete model was not rejected locally")
    history = request(api + "/history?limit=100")[0]["data"]
    assert any(event["type"] == "session.next.preparation.failed" and event["data"]["code"] == "model-unavailable"
               for event in history)
    assert len(chat.Llm.calls) == before_provider
    request(api + "/model", {"model": {"providerID": "alpha", "id": "alpha-model"}}, expected=204)
    wait_for(lambda: rows("history") == ["phase4-turn-0", "phase4-turn-1", "phase4-explicit-obsolete"],
             "submitted prompts were not retained in order")
    record("selection", {"session": session, "beforeMove": before, "afterMoveAndReconnect": after,
                         "oldReadReleased": True, "delayedDestinationCatalog": True, "legacyProvidersEmpty": True,
                         "obsoleteProviderCalls": len(chat.Llm.calls) - before_provider, "history": rows("history")})
