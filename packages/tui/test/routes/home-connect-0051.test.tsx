/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { DialogProvider } from "../../src/component/dialog-provider"
import { createEventSource, createFetch, directory, json } from "../fixture/tui-sdk"
import { mountHome, readAppSource, sourceHasAutoOpen } from "../fixture/tui-home"
import { tmpdir } from "../fixture/fixture"

const COMPATIBLE_API = { type: "aisdk", package: "@ai-sdk/openai-compatible", url: "http://localhost/v1", id: "x" }
const INCOMPATIBLE_API = { type: "native", package: "other" }
const SECONDARY = "/tmp/opencode-secondary-location"
const OPENAI = { id: "openai", name: "OpenAI" }

// The connect dialog renders its title next to the "esc" affordance. The
// composer shows the same words as the provider label when no model is
// selected, so the dialog title needs the trailing "esc" to be unambiguous.
const CONNECT_DIALOG_TITLE = /Connect a provider\s+esc/

function model(id: string, api: object, extra?: { enabled?: boolean; status?: string }) {
  return {
    id,
    providerID: "openai",
    name: id,
    api,
    time: { released: 0 },
    variants: [{ id: "default", name: "Default", headers: {}, body: {} }],
    cost: [],
    capabilities: { tools: false, input: ["text"], output: ["text"] },
    request: { headers: {}, body: {} },
    enabled: extra?.enabled ?? true,
    status: extra?.status ?? "active",
    limit: { context: 100, output: 10 },
  }
}

type Catalog = {
  status: "ok" | "fail" | "hold"
  models: ReturnType<typeof model>[]
  providers?: { id: string; name: string; disabled?: boolean }[]
  /** Directory stamped on the catalog response. Defaults to the requested one. */
  respondAs?: string
}

/**
 * Controlled catalog and provider responses for two destinations. A catalog
 * can be delayed (hold), fail or recover without restarting the TUI.
 */
function createHomeFetch(input: { catalogs: Map<string, Catalog>; primary: string }) {
  const events = createEventSource()
  const held = new Map<string, () => void>()
  const modelRequests = new Map<string, number>()
  const sent: string[] = []

  const calls = createFetch((url) => {
    const requested = url.searchParams.get("location[directory]") ?? input.primary
    const workspaceID = url.searchParams.get("location[workspace]") ?? undefined
    const catalog = input.catalogs.get(requested)
    const location = {
      directory: catalog?.respondAs ?? requested,
      workspaceID,
      project: { id: "proj_test", directory: "/tmp" },
    }

    if (url.pathname === "/path")
      return json({ home: "", state: "", config: "", worktree: "/tmp/opencode", directory: input.primary })
    if (url.pathname === "/provider")
      return json({ all: [OPENAI], default: {}, connected: ["openai"] })
    if (url.pathname === "/project/current") return json({ id: "proj_test" })
    if (url.pathname.endsWith("/directories")) return json([])
    if (url.pathname === "/api/location") return json(location)
    if (url.pathname === "/api/agent")
      return json({ location, data: [{ id: "build", mode: "primary", hidden: false }] })
    if (url.pathname === "/api/provider")
      return json({ location, data: catalog?.providers ?? [OPENAI] })
    if (url.pathname === "/api/model") {
      modelRequests.set(requested, (modelRequests.get(requested) ?? 0) + 1)
      if (!catalog) return json({ location, data: [] })
      if (catalog.status === "fail") return json({ error: "catalog unavailable" }, { status: 500 })
      if (catalog.status === "hold")
        return new Promise<Response>((resolve) => {
          held.set(requested, () => {
            const current = input.catalogs.get(requested)
            const released = {
              directory: current?.respondAs ?? requested,
              workspaceID,
              project: { id: "proj_test", directory: "/tmp" },
            }
            resolve(json({ location: released, data: current?.models ?? [] }))
          })
        })
      return json({ location, data: catalog.models })
    }
  }, events)

  const fetch = async (request: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(request instanceof Request ? request.url : String(request))
    const method = (init?.method ?? (request instanceof Request ? request.method : "GET")).toUpperCase()
    if (method === "POST" && url.pathname === "/api/session") {
      sent.push("session")
      const raw = init?.body ?? (request instanceof Request ? await request.clone().text() : "")
      const body = JSON.parse(String(raw)) as { id?: string }
      return json({ data: { id: body.id } })
    }
    if (method === "POST" && url.pathname.endsWith("/prompt")) {
      sent.push("prompt")
      return json({})
    }
    return calls.fetch(request, init)
  }

  return { calls, events, held, modelRequests, sent, fetch: fetch as typeof globalThis.fetch }
}

async function prepareState(state: string) {
  await Bun.write(`${state}/kv.json`, "{}")
  await Bun.write(`${state}/model.json`, JSON.stringify({ recent: [], favorite: [] }))
}

async function wait(check: () => boolean, timeout = 10_000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error("timed out waiting for condition")
    await Bun.sleep(10)
  }
}

const DRAFT_PART = {
  type: "text" as const,
  text: "kept",
  source: { text: { start: 0, end: 4, value: "kept" } },
}

test("app.tsx does not open the connect dialog from the empty Home catalog", async () => {
  const source = await readAppSource()
  expect(sourceHasAutoOpen(source)).toBe(false)
})

test("a destination with an eligible model does not open the connect dialog", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([
    [directory, { status: "ok", models: [model("alpha", COMPATIBLE_API)] }],
    [SECONDARY, { status: "ok", models: [model("beta", COMPATIBLE_API)] }],
  ])
  const { fetch, events, sent } = createHomeFetch({ catalogs, primary: directory })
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
    expect(fixture.local.model.availability().status).toBe("eligible")
    expect(fixture.dialog.stack.length).toBe(0)
    expect(await fixture.capture()).not.toMatch(CONNECT_DIALOG_TITLE)
    expect(fixture.local.model.parsed().provider).not.toBe("Connect a provider")

    fixture.destination.setDestination({ type: "directory", directory: SECONDARY, subdirectory: false })
    await wait(() => fixture.local.model.location()?.directory === SECONDARY)
    await wait(() => fixture.local.model.list().length === 1)
    expect(fixture.local.model.list().map((item) => item.id)).toEqual(["beta"])
    expect(fixture.dialog.stack.length).toBe(0)

    await wait(() => fixture.promptRef.current !== undefined)
    const prompt = fixture.promptRef.current
    if (!prompt) throw new Error("the composer did not mount")
    prompt.set({ input: "send me", parts: [] })
    prompt.submit()
    await wait(() => sent.includes("session") && sent.includes("prompt"))
    expect(fixture.dialog.stack.length).toBe(0)
    expect(await fixture.capture()).not.toMatch(/Connect a provider to send prompts/)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test("a failed catalog query stays on Home and recovers without opening the dialog", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([[directory, { status: "fail", models: [] }]])
  const { fetch, events, modelRequests } = createHomeFetch({ catalogs, primary: directory })
  const fixture = await mountHome({
    fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => fixture.sync.status === "complete")
    await wait(() => (modelRequests.get(directory) ?? 0) > 0)
    await wait(() => fixture.local.model.availability().status === "failed")
    expect(fixture.local.model.catalogReady()).toBe(false)
    expect(fixture.dialog.stack.length).toBe(0)
    expect(fixture.local.model.parsed().provider).toBe("Models unavailable")
    expect(fixture.local.model.parsed().model).toBe("Catalog request failed")
    await wait(() => fixture.promptRef.current !== undefined)
    const prompt = fixture.promptRef.current
    if (!prompt) throw new Error("the composer did not mount")
    prompt.set({ input: "draft kept by the operator", parts: [DRAFT_PART] })
    const cursor = prompt.cursor
    prompt.submit()
    await wait(() => fixture.toast.currentToast?.message === "Unable to load models for this location")
    expect(prompt.current.input).toBe("draft kept by the operator")
    expect(prompt.current.parts).toEqual([DRAFT_PART])
    expect(prompt.cursor).toBe(cursor)
    expect(prompt.focused).toBe(true)
    expect(fixture.dialog.stack.length).toBe(0)

    catalogs.set(directory, { status: "ok", models: [model("alpha", COMPATIBLE_API)] })
    await fixture.data.location.model.refresh({ directory }, true).catch(() => undefined)
    await wait(() => fixture.local.model.availability().status === "eligible")
    expect(fixture.dialog.stack.length).toBe(0)
    expect(fixture.local.model.parsed().model).toBe("alpha")
    expect(await fixture.capture()).not.toMatch(CONNECT_DIALOG_TITLE)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test("the explicit /connect command opens the dialog and Escape restores the composer", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([[directory, { status: "ok", models: [model("alpha", COMPATIBLE_API)] }]])
  const { fetch, events } = createHomeFetch({ catalogs, primary: directory })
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
    expect(fixture.dialog.stack.length).toBe(0)

    await wait(() => fixture.promptRef.current !== undefined)
    const prompt = fixture.promptRef.current
    if (!prompt) throw new Error("the composer did not mount")
    prompt.focus()
    prompt.set({ input: "/connect", parts: [] })
    prompt.submit()

    await wait(() => fixture.dialog.stack.length === 1)
    expect(await fixture.capture()).toMatch(CONNECT_DIALOG_TITLE)

    fixture.app.mockInput.pressEscape()
    await wait(() => fixture.dialog.stack.length === 0)
    await wait(() => fixture.promptRef.current?.focused === true)
    expect(await fixture.capture()).not.toMatch(CONNECT_DIALOG_TITLE)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test("an empty catalog keeps the draft and reports whether a provider is connected", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([
    [directory, { status: "hold", models: [], providers: [OPENAI] }],
    [SECONDARY, { status: "ok", models: [], providers: [] }],
  ])
  const { fetch, events, held } = createHomeFetch({ catalogs, primary: directory })
  const fixture = await mountHome({
    fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => fixture.sync.status === "complete")
    await wait(() => held.has(directory))
    await wait(() => fixture.promptRef.current !== undefined)
    expect(fixture.local.model.availability().status).toBe("loading")
    expect(fixture.dialog.stack.length).toBe(0)
    expect(fixture.local.model.parsed().provider).toBe("Loading models")

    const prompt = fixture.promptRef.current
    if (!prompt) throw new Error("the composer did not mount")
    prompt.set({ input: "draft kept by the operator", parts: [DRAFT_PART] })
    const cursor = prompt.cursor
    prompt.submit()
    await wait(() => fixture.toast.currentToast?.message === "Loading models for this location")
    expect(prompt.current.input).toBe("draft kept by the operator")
    expect(prompt.current.parts).toEqual([DRAFT_PART])
    expect(prompt.cursor).toBe(cursor)
    expect(prompt.focused).toBe(true)
    expect(fixture.dialog.stack.length).toBe(0)

    catalogs.set(directory, { status: "ok", models: [], providers: [OPENAI] })
    held.get(directory)!()
    await wait(() => fixture.local.model.availability().status === "connected")
    expect(fixture.dialog.stack.length).toBe(0)
    expect(fixture.local.model.parsed().provider).toBe("No eligible model")
    prompt.submit()
    await wait(() => fixture.toast.currentToast?.message === "No eligible model is available for the connected provider")
    expect(prompt.current.input).toBe("draft kept by the operator")
    expect(prompt.current.parts).toEqual([DRAFT_PART])
    expect(prompt.cursor).toBe(cursor)
    expect(prompt.focused).toBe(true)

    fixture.destination.setDestination({ type: "directory", directory: SECONDARY, subdirectory: false })
    await wait(() => fixture.local.model.location()?.directory === SECONDARY)
    await wait(() => fixture.local.model.availability().status === "unconnected")
    expect(fixture.dialog.stack.length).toBe(0)
    expect(fixture.local.model.parsed().provider).toBe("Connect a provider")
    expect(await fixture.capture()).not.toMatch(CONNECT_DIALOG_TITLE)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test("disabled and incompatible models do not count as an eligible catalog", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([
    [
      directory,
      {
        status: "ok",
        providers: [OPENAI],
        models: [
          model("off", COMPATIBLE_API, { enabled: false }),
          model("old", COMPATIBLE_API, { status: "deprecated" }),
          model("foreign", INCOMPATIBLE_API),
        ],
      },
    ],
  ])
  const { fetch, events } = createHomeFetch({ catalogs, primary: directory })
  const fixture = await mountHome({
    fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => fixture.sync.status === "complete")
    await wait(() => fixture.local.model.catalogReady())
    expect(fixture.local.model.list()).toEqual([])
    expect(fixture.local.model.availability().status).toBe("connected")
    expect(fixture.dialog.stack.length).toBe(0)
    expect(await fixture.capture()).not.toMatch(CONNECT_DIALOG_TITLE)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test("a late catalog for the previous destination does not change the current one", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([
    [directory, { status: "hold", models: [], providers: [] }],
    [SECONDARY, { status: "ok", models: [model("beta", COMPATIBLE_API)] }],
  ])
  const { fetch, events, held } = createHomeFetch({ catalogs, primary: directory })
  const fixture = await mountHome({
    fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => held.has(directory))
    await wait(() => fixture.promptRef.current !== undefined)
    const prompt = fixture.promptRef.current
    if (!prompt) throw new Error("the composer did not mount")
    prompt.set({ input: "draft kept by the operator", parts: [] })

    fixture.destination.setDestination({ type: "directory", directory: SECONDARY, subdirectory: false })
    await wait(() => fixture.local.model.location()?.directory === SECONDARY)
    await wait(() => fixture.local.model.availability().status === "eligible")
    expect(fixture.local.model.list().map((item) => item.id)).toEqual(["beta"])

    catalogs.set(directory, { status: "ok", models: [], respondAs: directory })
    held.get(directory)!()
    await Bun.sleep(50)
    expect(fixture.local.model.location()?.directory).toBe(SECONDARY)
    expect(fixture.local.model.list().map((item) => item.id)).toEqual(["beta"])
    expect(fixture.local.model.availability().status).toBe("eligible")
    expect(fixture.dialog.stack.length).toBe(0)
    expect(prompt.current.input).toBe("draft kept by the operator")
    expect(prompt.focused).toBe(true)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test("a catalog response for another directory is not applied to the destination that asked", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([
    [directory, { status: "ok", models: [model("alpha", COMPATIBLE_API)], respondAs: SECONDARY }],
  ])
  const { fetch, events, modelRequests } = createHomeFetch({ catalogs, primary: directory })
  const fixture = await mountHome({
    fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => fixture.sync.status === "complete")
    await wait(() => (modelRequests.get(directory) ?? 0) > 0)
    await wait(() => fixture.local.model.availability().status === "failed")
    expect(fixture.data.location.model.list({ directory: SECONDARY })).toBeUndefined()
    expect(fixture.local.model.list()).toEqual([])
    expect(fixture.dialog.stack.length).toBe(0)
  } finally {
    fixture.app.renderer.destroy()
  }
})
