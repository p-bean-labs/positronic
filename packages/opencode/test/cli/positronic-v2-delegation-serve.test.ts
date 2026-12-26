import { Database } from "bun:sqlite"
import { expect } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Effect } from "effect"
import { cliIt, type ServeHandle } from "../lib/cli-process"
import { reply } from "../lib/llm-server"

const parentAsk = "Open a background child and then wait for it."
const childAsk = "Child work alpha"
const secondAsk = "Open a second child and leave it running."
const secondChild = "Child work beta"

cliIt.live(
  "V2 serve prompt delegates through task, waits on the handle, and cancels another child",
  (fixture) =>
    Effect.gen(function* () {
      const database = join(fixture.home, "delegation.db")
      const directory = fixture.home
      yield* Effect.promise(() => mkdir(join(directory, ".opencode"), { recursive: true }))
      yield* Effect.promise(() =>
        writeFile(
          join(directory, ".opencode", "opencode.json"),
          JSON.stringify({
            $schema: "https://opencode.ai/config.json",
            providers: {
              test: {
                name: "Test",
                api: { type: "aisdk", package: "@ai-sdk/openai-compatible", url: fixture.llm.url },
                request: { body: { apiKey: "test-key" } },
                models: {
                  "test-model": {
                    name: "Test Model",
                    api: { type: "aisdk", package: "@ai-sdk/openai-compatible", id: "test-model", url: fixture.llm.url },
                    capabilities: { tools: true, input: [], output: [] },
                    limit: { context: 100_000, output: 10_000 },
                  },
                },
              },
            },
          }),
        ),
      )
      const server = yield* fixture.opencode.serve({
        port: 0,
        cwd: directory,
        env: { OPENCODE_DB: database, OPENCODE_DISABLE_PROJECT_CONFIG: "0" },
      })
      const session = yield* createSession(server, directory)
      const body = (hit: { body: Record<string, unknown> }) => JSON.stringify(hit.body)

      yield* fixture.llm.textMatch(
        (hit) => body(hit).includes(childAsk) && !body(hit).includes(parentAsk),
        "alpha done",
      )
      yield* fixture.llm.toolMatch(
        (hit) => body(hit).includes(parentAsk) && !body(hit).includes(childAsk),
        "task",
        { prompt: childAsk, agent: "general", timeout: 20_000 },
      )

      const prompted = yield* prompt(server, directory, session.id, parentAsk)
      expect(prompted.status).toBe(200)

      const first = yield* pollDelegation(server, directory, session.id, (row) => row.id.startsWith("del_"))
      yield* fixture.llm.toolMatch(
        (hit) => body(hit).includes(first.id) && body(hit).includes(parentAsk) && !body(hit).includes(secondAsk),
        "task_wait",
        { id: first.id, timeout: 5_000 },
      )
      const waited = yield* pollDelegation(
        server,
        directory,
        session.id,
        (row) => row.id === first.id && row.state === "terminal" && row.outcome === "success",
      )
      expect(resultID(database, waited.id)).toBe(`res_${waited.id}`)
      expect(waited.childSessionID.startsWith("ses_")).toBe(true)
      expect(inputs(database, waited.childSessionID)).toBe(1)
      expect(parentInputs(database, session.id)).toBe(1)

      yield* fixture.llm.pushMatch(
        (hit) => body(hit).includes(secondChild) && !body(hit).includes(secondAsk),
        reply().hang(),
      )
      yield* fixture.llm.toolMatch(
        (hit) => body(hit).includes(secondAsk) && !body(hit).includes(secondChild),
        "task",
        { prompt: secondChild, agent: "general", background: true },
      )
      const again = yield* prompt(server, directory, session.id, secondAsk)
      expect(again.status).toBe(200)
      const other = yield* pollDelegation(
        server,
        directory,
        session.id,
        (row) => row.id !== first.id && row.mode === "background",
      )
      const cancelled = yield* Effect.promise(() =>
        fetch(
          `${server.url}/experimental/positronic/session/${session.id}/delegation/${other.id}/cancel`,
          { method: "POST", headers: { "x-opencode-directory": directory } },
        ),
      )
      expect(cancelled.status).toBe(200)
      const settled = yield* pollDelegation(
        server,
        directory,
        session.id,
        (row) => row.id === other.id && row.state === "terminal",
      )
      expect(settled.outcome === "cancelled" || settled.outcome === "uncertain").toBe(true)
      expect(inputs(database, settled.childSessionID)).toBe(1)
      expect(inputs(database, waited.childSessionID)).toBe(1)
      expect(parentInputs(database, session.id)).toBe(2)
      expect(delegations(database)).toBe(2)
      const calls = yield* fixture.llm.calls
      expect(calls).toBeGreaterThanOrEqual(3)
    }),
  180_000,
)

type DelegationView = {
  id: string
  childSessionID: string
  state: string
  mode?: string
  outcome?: string
}

function createSession(server: ServeHandle, directory: string) {
  return Effect.gen(function* () {
    const response = yield* Effect.promise(() =>
      fetch(`${server.url}/api/session`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-opencode-directory": directory },
        body: JSON.stringify({
          location: { directory },
          agent: "build",
          model: { id: "test-model", providerID: "test" },
        }),
      }),
    )
    expect(response.status).toBe(200)
    const body = (yield* Effect.promise(() => response.json())) as { data?: { id: string }; id?: string }
    const id = body.data?.id ?? body.id
    if (!id) throw new Error("session create did not return an id")
    return { id }
  })
}

function prompt(server: ServeHandle, directory: string, sessionID: string, text: string) {
  return Effect.promise(() =>
    fetch(`${server.url}/api/session/${sessionID}/prompt`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-opencode-directory": directory },
      body: JSON.stringify({ prompt: { text } }),
    }),
  )
}

function pollDelegation(
  server: ServeHandle,
  directory: string,
  sessionID: string,
  ready: (row: DelegationView) => boolean,
) {
  return Effect.gen(function* () {
    let last = "missing"
    for (let attempt = 0; attempt < 80; attempt++) {
      const response = yield* Effect.promise(() =>
        fetch(`${server.url}/experimental/positronic/session/${sessionID}/activity?limit=10`, {
          headers: { "x-opencode-directory": directory },
        }).catch(() => undefined),
      )
      if (response?.ok) {
        const body = (yield* Effect.promise(() => response.json())) as { delegations?: DelegationView[] }
        const match = body.delegations?.find(ready)
        last = JSON.stringify(body.delegations ?? [])
        if (match) return match
      }
      yield* Effect.sleep("500 millis")
    }
    throw new Error(`delegation was not ready: ${last}`)
  })
}

function inputs(path: string, sessionID: string) {
  const db = new Database(path, { readonly: true })
  try {
    const row = db.query<{ count: number }, [string]>("SELECT COUNT(*) AS count FROM session_input WHERE session_id = ?").get(sessionID)
    return row?.count ?? 0
  } finally {
    db.close()
  }
}

function parentInputs(path: string, sessionID: string) {
  return inputs(path, sessionID)
}

function resultID(path: string, id: string) {
  const db = new Database(path, { readonly: true })
  try {
    const row = db.query<{ result_id: string | null }, [string]>("SELECT result_id FROM session_delegation WHERE id = ?").get(id)
    return row?.result_id ?? undefined
  } finally {
    db.close()
  }
}

function delegations(path: string) {
  const db = new Database(path, { readonly: true })
  try {
    const row = db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM session_delegation").get()
    return row?.count ?? 0
  } finally {
    db.close()
  }
}
