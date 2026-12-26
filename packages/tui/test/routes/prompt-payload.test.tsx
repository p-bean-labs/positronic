/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { DialogProvider } from "../../src/component/dialog-provider"
import { pastedTextPart } from "../../src/prompt/part"
import { promptOffsetWidth } from "../../src/prompt/display"
import { createEventSource, createFetch, directory, json } from "../fixture/tui-sdk"
import { mountHome } from "../fixture/tui-home"
import { tmpdir } from "../fixture/fixture"

const COMPATIBLE_API = { type: "aisdk", package: "@ai-sdk/openai-compatible", url: "http://localhost/v1", id: "x" }

function model() {
  return {
    id: "alpha",
    providerID: "openai",
    name: "alpha",
    api: COMPATIBLE_API,
    time: { released: 0 },
    variants: [{ id: "default", name: "Default", headers: {}, body: {} }],
    cost: [],
    capabilities: { tools: false, input: ["text"], output: ["text"] },
    request: { headers: {}, body: {} },
    enabled: true,
    status: "active",
    limit: { context: 100, output: 10 },
  }
}

function createFetchCapture() {
  const events = createEventSource()
  const prompts: { id?: string; prompt?: { text?: string; files?: unknown; agents?: unknown }; resume?: boolean }[] = []
  const calls = createFetch((url) => {
    const location = {
      directory,
      project: { id: "proj_test", directory: "/tmp" },
    }
    if (url.pathname === "/provider") return json({ all: [{ id: "openai", name: "OpenAI" }], default: {}, connected: ["openai"] })
    if (url.pathname === "/api/agent") return json({ location, data: [{ id: "build", mode: "primary", hidden: false }] })
    if (url.pathname === "/api/provider") return json({ location, data: [{ id: "openai", name: "OpenAI" }] })
    if (url.pathname === "/api/model") return json({ location, data: [model()] })
  }, events)

  const fetch = async (request: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(request instanceof Request ? request.url : String(request))
    const method = (init?.method ?? (request instanceof Request ? request.method : "GET")).toUpperCase()
    if (method === "POST" && url.pathname === "/api/session") {
      const raw = init?.body ?? (request instanceof Request ? await request.clone().text() : "")
      const body = JSON.parse(String(raw)) as { id?: string }
      return json({ data: { id: body.id } })
    }
    if (method === "POST" && url.pathname.endsWith("/prompt")) {
      const raw = init?.body ?? (request instanceof Request ? await request.clone().text() : "")
      prompts.push(JSON.parse(String(raw)))
      return json({})
    }
    return calls.fetch(request, init)
  }

  return { events, prompts, fetch: fetch as typeof globalThis.fetch }
}

async function wait(check: () => boolean) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > 10_000) throw new Error("timed out waiting for condition")
    await Bun.sleep(10)
  }
}

test("the composer request sends the attachment, the mention, and the expanded paste", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  await Bun.write(`${tmp.path}/model.json`, JSON.stringify({ recent: [], favorite: [] }))
  const { events, prompts, fetch } = createFetchCapture()
  const fixture = await mountHome({
    fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => fixture.sync.status === "complete")
    await wait(() => fixture.local.model.catalogReady() && fixture.local.model.list().length === 1)
    await wait(() => fixture.promptRef.current !== undefined)
    const prompt = fixture.promptRef.current
    if (!prompt) throw new Error("the composer did not mount")

    const marker = "[Pasted ~2 lines]"
    const input = `ask @agent ${marker}`
    const start = promptOffsetWidth("ask @agent ")
    prompt.set({
      input,
      parts: [
        { type: "agent", name: "agent", source: { start: 4, end: 10, value: "@agent" } },
        { type: "file", mime: "image/png", filename: "a.png", url: "data:image/png;base64,AAA" },
        pastedTextPart("alpha\nbeta", marker, start, start + marker.length),
      ],
    })
    prompt.submit()
    await wait(() => prompts.length === 1)

    expect(prompts[0]?.id?.startsWith("msg_")).toBe(true)
    expect(prompts[0]?.resume).toBe(true)
    expect(prompts[0]?.prompt).toEqual({
      text: "ask @agent alpha\nbeta",
      files: [{ uri: "data:image/png;base64,AAA", mime: "image/png", name: "a.png" }],
      agents: [{ name: "agent" }],
    })

    prompt.set({
      input: "ask @agent [edited]",
      parts: [
        { type: "agent", name: "agent", source: { start: 4, end: 10, value: "@agent" } },
        { type: "file", mime: "image/png", filename: "a.png", url: "data:image/png;base64,AAA" },
        pastedTextPart("alpha\nbeta", marker, start, start + marker.length),
      ],
    })
    prompt.submit()
    await wait(() => prompts.length === 2)
    expect(prompts[1]?.prompt?.text).toBe("ask @agent [edited]")
    expect(prompts[1]?.prompt?.files).toEqual([{ uri: "data:image/png;base64,AAA", mime: "image/png", name: "a.png" }])
    expect(prompts[1]?.prompt?.agents).toEqual([{ name: "agent" }])
  } finally {
    fixture.app.renderer.destroy()
  }
})
