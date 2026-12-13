/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { TuiConfigProvider } from "../../src/config"
import { ArgsProvider } from "../../src/context/args"
import { DataProvider, useData } from "../../src/context/data"
import { ExitProvider } from "../../src/context/exit"
import { KVProvider } from "../../src/context/kv"
import { LocalProvider, useLocal } from "../../src/context/local"
import { PermissionProvider } from "../../src/context/permission"
import { ProjectProvider } from "../../src/context/project"
import { RouteProvider, useRoute } from "../../src/context/route"
import { SDKProvider } from "../../src/context/sdk"
import { SyncProvider, useSync } from "../../src/context/sync"
import { ThemeProvider } from "../../src/context/theme"
import { HomeSessionDestinationProvider, useHomeSessionDestination } from "../../src/routes/home/session-destination"
import { ToastProvider } from "../../src/ui/toast"
import { createEventSource, createFetch, directory, json } from "../fixture/tui-sdk"
import { TestTuiContexts } from "../fixture/tui-environment"
import { createTuiResolvedConfig } from "../fixture/tui-runtime"
import { tmpdir } from "../fixture/fixture"

async function wait(check: () => boolean) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (check()) return
    await Bun.sleep(10)
  }
  throw new Error("timed out waiting for model selection")
}

test("uses the destination catalog for automatic selection and session switches", async () => {
  await using tmp = await tmpdir()
  await Bun.write(`${tmp.path}/kv.json`, "{}")
  await Bun.write(`${tmp.path}/model.json`, JSON.stringify({
    recent: [{ providerID: "p", modelID: "unsupported" }, { providerID: "p", modelID: "alpha" }],
    favorite: [{ providerID: "p", modelID: "unsupported" }, { providerID: "p", modelID: "beta" }],
  }))
  const events = createEventSource()
  const other = "/tmp/other-location"
  let connected = false
  let selected: { providerID: string; id: string; variant?: string } | undefined
  const switches: string[] = []
  let holdOldCatalog: ((response: Response) => void) | undefined
  let delayOldCatalog = false
  const model = (id: string, api: object) => ({
    id, providerID: "p", name: id, api, time: { released: 0 }, variants: [{ id: "careful", name: "Careful", headers: {}, body: {} }], cost: [],
    capabilities: { tools: false, input: ["text"], output: ["text"] },
    request: { headers: {}, body: {} }, enabled: true, status: "active", limit: { context: 100, output: 10 },
  })
  const compatible = { type: "aisdk", package: "@ai-sdk/openai-compatible", url: "http://localhost/v1", id: "x" }
  const calls = createFetch((url) => {
    const requested = url.searchParams.get("location[directory]") ?? directory
    const workspaceID = url.searchParams.get("location[workspace]") ?? undefined
    const location = { directory: requested, workspaceID, project: { id: "proj_test", directory: "/tmp" } }
    if (url.pathname === "/api/session/ses_test" || url.pathname === "/api/session/ses_legacy") return json({ data: {
      id: url.pathname.endsWith("ses_test") ? "ses_test" : "ses_legacy", projectID: "proj_test", title: "Test", location: { directory }, model: url.pathname.endsWith("ses_test") ? selected : undefined,
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 0, updated: 0 },
    } })
    if (url.pathname === "/api/agent") return json({ location, data: [
      { id: "build", mode: "primary", hidden: false },
    ] })
    if (url.pathname === "/api/location") return json(location)
    if (url.pathname === "/api/provider") return json({ location, data: [{ id: "p", name: "Provider" }] })
    if (url.pathname === "/api/model") return json({ location, data: requested === other
      ? [model("beta", compatible), model("unsupported", { type: "native", id: "x", settings: {} })]
      : [
          model("alpha", compatible),
          ...(connected ? [model("beta", compatible)] : []),
          model("unsupported", { type: "native", id: "x", settings: {} }),
          { ...model("disabled", compatible), enabled: false },
          { ...model("obsolete", compatible), status: "deprecated" },
        ] })
  }, events)
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (delayOldCatalog && url.pathname === "/api/model" && url.searchParams.get("location[directory]") === directory) {
      delayOldCatalog = false
      return new Promise<Response>((resolve) => { holdOldCatalog = resolve })
    }
    if (url.pathname.endsWith("/model") && init?.method === "POST") {
      switches.push(String(init.body))
      selected = JSON.parse(String(init.body)).model
      return json({})
    }
    return calls.fetch(input, init)
  }) as typeof globalThis.fetch
  let local!: ReturnType<typeof useLocal>
  let route!: ReturnType<typeof useRoute>
  let sync!: ReturnType<typeof useSync>
  let data!: ReturnType<typeof useData>
  let destination!: NonNullable<ReturnType<typeof useHomeSessionDestination>>
  function Probe() {
    local = useLocal()
    route = useRoute()
    sync = useSync()
    data = useData()
    destination = useHomeSessionDestination()!
    return <box />
  }
  const app = await testRender(() => (
    <TestTuiContexts paths={{ state: tmp.path }}>
      <ArgsProvider><KVProvider><RouteProvider><TuiConfigProvider config={createTuiResolvedConfig()}>
        <SDKProvider url="http://test" directory={directory} events={events.source} fetch={fetch}>
          <PermissionProvider><ProjectProvider><ExitProvider exit={() => {}}><SyncProvider><DataProvider>
            <ThemeProvider mode="dark" source={{ discover: async () => ({}) }}><ToastProvider>
              <HomeSessionDestinationProvider><LocalProvider><Probe /></LocalProvider></HomeSessionDestinationProvider>
            </ToastProvider></ThemeProvider>
          </DataProvider></SyncProvider></ExitProvider></ProjectProvider></PermissionProvider>
        </SDKProvider>
      </TuiConfigProvider></RouteProvider></KVProvider></ArgsProvider>
    </TestTuiContexts>
  ))
  try {
    await wait(() => !!local && local.model.ready && local.model.current()?.modelID === "alpha")
    expect(local.model.list().map((item) => item.id)).toEqual(["alpha"])
    expect(local.agent.current()?.name).toBe("build")
    for (const modelID of ["unsupported", "disabled", "obsolete"]) {
      expect(await local.model.select({ providerID: "p", modelID })).toBe(false)
    }
    expect(await local.model.select({ providerID: "p", modelID: "alpha" }, { variant: "missing" })).toBe(false)
    expect(switches).toEqual([])
    delayOldCatalog = true
    const oldCatalog = data.location.model.refresh({ directory }, true)
    await wait(() => holdOldCatalog !== undefined)
    destination.setDestination({ type: "directory", directory: other, subdirectory: false })
    await wait(() => local.model.current()?.modelID === "beta")
    holdOldCatalog?.(json({ location: { directory }, data: [model("alpha", compatible)] }))
    await oldCatalog
    expect(local.model.list().map((item) => item.id)).toEqual(["beta"])
    expect(await local.model.select({ providerID: "p", modelID: "beta" })).toBe(true)
    expect(switches).toEqual([])
    destination.setWorkspaceID("ws_test")
    await wait(() => local.model.location()?.workspaceID === "ws_test" && local.model.list().some((item) => item.id === "beta"))
    sync.set("session", [{ id: "ses_test", slug: "test", directory, title: "Test", projectID: "proj_test", version: "1", time: { created: 0, updated: 0 } }])
    sync.set("message", "ses_test", [{ id: "msg_old", sessionID: "ses_test", role: "user", time: { created: 1 }, agent: "build", model: { providerID: "p", modelID: "alpha" } }])
    route.navigate({ type: "session", sessionID: "ses_test" })
    await wait(() => local.model.current()?.modelID === "alpha")
    expect(await local.model.select({ providerID: "p", modelID: "beta" })).toBe(false)
    connected = true
    events.emit({ directory, project: "proj_test", payload: { id: "evt", type: "integration.updated", properties: {} } })
    await wait(() => local.model.list().some((item) => item.id === "beta"))
    await local.model.cycleFavorite(1)
    expect(switches.map((item) => JSON.parse(item))).toEqual([{ model: { providerID: "p", id: "beta" } }])
    await local.model.cycle(1)
    expect(switches.map((item) => JSON.parse(item))).toEqual([
      { model: { providerID: "p", id: "beta" } },
      { model: { providerID: "p", id: "alpha" } },
    ])
    selected = { providerID: "p", id: "beta", variant: "careful" }
    route.navigate({ type: "home" })
    route.navigate({ type: "session", sessionID: "ses_test" })
    await wait(() => local.model.current()?.modelID === "beta" && local.model.variant.selected() === "careful")
    expect(local.model.parsed().model).toBe("beta")
    expect(local.model.location()).toEqual({ directory })
    expect(data.session.get("ses_test")?.model).toEqual(selected)
    expect(data.session.get("ses_test")?.location).toEqual({ directory })
    connected = false
    events.emit({ directory, project: "proj_test", payload: { id: "evt2", type: "integration.updated", properties: {} } })
    await wait(() => !local.model.list().some((item) => item.id === "beta"))
    expect(local.model.current()).toEqual({ providerID: "p", modelID: "beta" })
    expect(await local.model.select({ providerID: "p", modelID: "alpha" })).toBe(true)
    expect(local.model.current()?.modelID).toBe("alpha")
    expect(local.model.variant.selected()).toBeUndefined()
    connected = true
    sync.set("session", (items) => [...items, { id: "ses_legacy", slug: "legacy", directory, title: "Legacy", projectID: "proj_test", version: "1", time: { created: 0, updated: 0 } }])
    sync.set("message", "ses_legacy", [
      { id: "msg_legacy_1", sessionID: "ses_legacy", role: "user", time: { created: 1 }, agent: "build", model: { providerID: "p", modelID: "alpha" } },
      { id: "msg_legacy_2", sessionID: "ses_legacy", role: "user", time: { created: 2 }, agent: "build", model: { providerID: "p", modelID: "beta", variant: "careful" } },
    ])
    events.emit({ directory, project: "proj_test", payload: { id: "evt3", type: "integration.updated", properties: {} } })
    await wait(() => local.model.list().some((item) => item.id === "beta"))
    route.navigate({ type: "session", sessionID: "ses_legacy" })
    await wait(() => local.model.current()?.modelID === "beta" && local.model.variant.current() === "careful")
    expect(data.session.get("ses_legacy")?.model).toBeUndefined()
    expect(local.model.parsed().model).toBe("beta")
  } finally {
    app.renderer.destroy()
  }
})
