/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { DialogProvider } from "../../src/component/dialog-provider"
import { createEventSource, createFetch, directory, json } from "../fixture/tui-sdk"
import { mountHome, readAppSource, sourceHasAutoOpen } from "../fixture/tui-home"
import { tmpdir } from "../fixture/fixture"

const COMPATIBLE_API = { type: "aisdk", package: "@ai-sdk/openai-compatible", url: "http://localhost/v1", id: "x" }
const SECONDARY = "/tmp/opencode-secondary-location"

// The connect dialog renders its title next to the "esc" affordance. The
// composer shows the same words as the provider label when no model is
// selected, so the dialog title needs the trailing "esc" to be unambiguous.
const CONNECT_DIALOG_TITLE = /Connect a provider\s+esc/

function model(id: string, api: object) {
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
    enabled: true,
    status: "active",
    limit: { context: 100, output: 10 },
  }
}

type Catalog = {
  status: "ok" | "fail" | "hold"
  models: ReturnType<typeof model>[]
}

/**
 * Controlled catalog and provider responses for two destinations. A catalog
 * can be delayed (hold), fail or recover without restarting the TUI.
 */
function createHomeFetch(input: { catalogs: Map<string, Catalog>; primary: string }) {
  const events = createEventSource()
  const held = new Map<string, () => void>()
  const modelRequests = new Map<string, number>()

  const calls = createFetch((url) => {
    const requested = url.searchParams.get("location[directory]") ?? input.primary
    const workspaceID = url.searchParams.get("location[workspace]") ?? undefined
    const location = { directory: requested, workspaceID, project: { id: "proj_test", directory: "/tmp" } }

    if (url.pathname === "/path")
      return json({ home: "", state: "", config: "", worktree: "/tmp/opencode", directory: input.primary })
    if (url.pathname === "/provider")
      return json({ all: [{ id: "openai", name: "OpenAI" }], default: {}, connected: ["openai"] })
    if (url.pathname === "/project/current") return json({ id: "proj_test" })
    if (url.pathname.endsWith("/directories")) return json([])
    if (url.pathname === "/api/location") return json(location)
    if (url.pathname === "/api/agent")
      return json({ location, data: [{ id: "build", mode: "primary", hidden: false }] })
    if (url.pathname === "/api/provider") return json({ location, data: [{ id: "openai", name: "OpenAI" }] })
    if (url.pathname === "/api/model") {
      modelRequests.set(requested, (modelRequests.get(requested) ?? 0) + 1)
      const catalog = input.catalogs.get(requested)
      if (!catalog) return json({ location, data: [] })
      if (catalog.status === "fail") return json({ error: "catalog unavailable" }, { status: 500 })
      if (catalog.status === "hold")
        return new Promise<Response>((resolve) => {
          held.set(requested, () => {
            const current = input.catalogs.get(requested)
            resolve(json({ location, data: current?.models ?? [] }))
          })
        })
      return json({ location, data: catalog.models })
    }
  }, events)

  return { calls, events, held, modelRequests }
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

// The automatic connect dialog still exists in packages/tui/src/app.tsx. Phase 4
// of plan 30 removes it, and this guard fails when that happens so the
// regression below is updated together with the fix.
test("app.tsx still opens the connect dialog from the empty Home catalog", async () => {
  const source = await readAppSource()
  expect(sourceHasAutoOpen(source)).toBe(true)
})

test("a destination with an eligible model does not open the connect dialog", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([
    [directory, { status: "ok", models: [model("alpha", COMPATIBLE_API)] }],
    [SECONDARY, { status: "ok", models: [model("beta", COMPATIBLE_API)] }],
  ])
  const { calls, events } = createHomeFetch({ catalogs, primary: directory })
  const fixture = await mountHome({
    fetch: calls.fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    replicateAutoOpen: true,
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => fixture.sync.status === "complete")
    await wait(() => fixture.local.model.catalogReady() && fixture.local.model.list().length === 1)
    expect(fixture.dialog.stack.length).toBe(0)
    expect(await fixture.capture()).not.toMatch(CONNECT_DIALOG_TITLE)

    fixture.destination.setDestination({ type: "directory", directory: SECONDARY, subdirectory: false })
    await wait(() => fixture.local.model.location()?.directory === SECONDARY)
    await wait(() => fixture.local.model.list().length === 1)
    expect(fixture.local.model.list().map((item) => item.id)).toEqual(["beta"])
    expect(fixture.dialog.stack.length).toBe(0)
    expect(await fixture.capture()).not.toMatch(CONNECT_DIALOG_TITLE)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test("a failed catalog query does not open the connect dialog", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([[directory, { status: "fail", models: [] }]])
  const { calls, events, modelRequests } = createHomeFetch({ catalogs, primary: directory })
  const fixture = await mountHome({
    fetch: calls.fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    replicateAutoOpen: true,
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => fixture.sync.status === "complete")
    await wait(() => (modelRequests.get(directory) ?? 0) > 0)
    await Bun.sleep(100)
    expect(fixture.local.model.catalogReady()).toBe(false)
    expect(fixture.dialog.stack.length).toBe(0)
    expect(await fixture.capture()).not.toMatch(CONNECT_DIALOG_TITLE)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test("the explicit /connect command opens the connect dialog on demand", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([[directory, { status: "ok", models: [model("alpha", COMPATIBLE_API)] }]])
  const { calls, events } = createHomeFetch({ catalogs, primary: directory })
  const fixture = await mountHome({
    fetch: calls.fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    replicateAutoOpen: true,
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
    prompt.set({ input: "/connect", parts: [] })
    prompt.submit()

    await wait(() => fixture.dialog.stack.length === 1)
    expect(await fixture.capture()).toMatch(CONNECT_DIALOG_TITLE)
  } finally {
    fixture.app.renderer.destroy()
  }
})

test.failing("the Home route must not open the connect dialog when the destination catalog is empty", async () => {
  await using tmp = await tmpdir()
  await prepareState(tmp.path)
  const catalogs = new Map<string, Catalog>([
    [directory, { status: "hold", models: [] }],
    [SECONDARY, { status: "ok", models: [model("beta", COMPATIBLE_API)] }],
  ])
  const { calls, events, held } = createHomeFetch({ catalogs, primary: directory })
  // The fixture only replicates the automatic connect dialog while app.tsx
  // still contains it, so this regression fails once Phase 4 removes it.
  const source = await readAppSource()
  const fixture = await mountHome({
    fetch: calls.fetch,
    events: events.source,
    connectDialog: () => <DialogProvider />,
    replicateAutoOpen: sourceHasAutoOpen(source),
    directory,
    state: tmp.path,
  })
  try {
    await wait(() => fixture.sync.status === "complete")
    await wait(() => held.has(directory))
    await wait(() => fixture.promptRef.current !== undefined)

    const prompt = fixture.promptRef.current
    if (!prompt) throw new Error("the composer did not mount")
    prompt.set({ input: "draft kept by the operator", parts: [] })
    await wait(() => fixture.promptRef.current?.current.input === "draft kept by the operator")

    // The catalog of the destination arrives without a single eligible model.
    catalogs.set(directory, { status: "ok", models: [] })
    held.get(directory)!()
    await wait(() => fixture.local.model.catalogReady())
    await wait(() => fixture.dialog.stack.length > 0)

    const dialogOpenedWithoutCommand = fixture.dialog.stack.length
    const composerFocused = fixture.promptRef.current?.focused
    const draft = fixture.promptRef.current?.current.input
    const draftParts = fixture.promptRef.current?.current.parts
    const frameShowsConnectDialog = CONNECT_DIALOG_TITLE.test(await fixture.capture())

    // The catalog recovers and the destination exposes an eligible model.
    catalogs.set(directory, { status: "ok", models: [model("alpha", COMPATIBLE_API)] })
    await fixture.data.location.model.refresh({ directory }, true).catch(() => undefined)
    await wait(() => fixture.local.model.list().length === 1)
    const dialogAfterRecovery = fixture.dialog.stack.length
    const frameAfterRecovery = CONNECT_DIALOG_TITLE.test(await fixture.capture())

    expect({
      dialogOpenedWithoutCommand,
      composerFocused,
      draft,
      draftParts,
      frameShowsConnectDialog,
      dialogAfterRecovery,
      frameAfterRecovery,
    }).toEqual({
      dialogOpenedWithoutCommand: 0,
      composerFocused: true,
      draft: "draft kept by the operator",
      draftParts: [],
      frameShowsConnectDialog: false,
      dialogAfterRecovery: 0,
      frameAfterRecovery: false,
    })
  } finally {
    fixture.app.renderer.destroy()
  }
})
