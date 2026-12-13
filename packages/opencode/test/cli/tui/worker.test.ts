import { describe, expect, test } from "bun:test"
import { Effect, Schema } from "effect"
import { Note } from "@positronic/journal/note"
import { BundleStore } from "@positronic/journal"
import { Paths } from "@positronic/projects"
import { Tokens } from "@positronic/global-agent"
import { createOpencodeClient, type GlobalEvent } from "@opencode-ai/sdk/v2"
import { createWorkerFetch } from "../../../src/cli/tui/fetch"
import { Rpc } from "../../../src/util/rpc"
import type { rpc } from "../../../src/cli/tui/worker"
import { tmpdir } from "../../fixture/fixture"

describe("TUI local access", () => {
  test.each(["unset", "configured"])(
    "boots without credentials when the remote password is %s and tokens are active",
    async (mode) => {
      await using tmp = await tmpdir({ git: true, config: { formatter: false, lsp: false } })
      await Bun.write(`${tmp.path}/policy.json`, JSON.stringify({ trust: "full" }))
      const env = Object.fromEntries(
        Object.entries({
          ...process.env,
          POSITRONIC_HOME: tmp.path,
          POSITRONIC_PROJECTS: tmp.path,
          POSITRONIC_JOURNAL_OKF: "1",
          POSITRONIC_MEMORY_TEST_BACKEND: "sqlite",
          OPENCODE_CONFIG: undefined,
          OPENCODE_CONFIG_CONTENT: "{}",
          OPENCODE_SERVER_PASSWORD: mode === "configured" ? "configured-secret" : undefined,
          OPENCODE_SERVER_USERNAME: "tui-operator",
          OPENCODE_PURE: "1",
          OPENCODE_DISABLE_MODELS_FETCH: "1",
          OPENCODE_DISABLE_AUTOUPDATE: "1",
        }).filter((entry): entry is [string, string] => entry[1] !== undefined),
      )
      const tokens = Tokens.make(Paths.resolvePositronicPaths(env))
      const journal = new BundleStore.BundleJournalStore({ home: tmp.path, enabled: () => true })
      // Seed through trusted storage; HTTP callers still derive their principal on the server.
      const author: Note.Principal = {
        id: "session:tui-fixture",
        invoker: "agent",
        sessionID: "tui-fixture",
        read: true,
        provenance: true,
        append: true,
        update: true,
        archive: false,
        authorizationRevision: "fixture",
      }
      const target = { key: "global", displayName: "Global" }
      const handle = await Effect.runPromise(journal.request(target, author))
      const saved = await Effect.runPromise(
        journal.noteAppend(
          target,
          {
            requestId: handle.requestId,
            ifAbsent: true,
            input: { type: "JournalEntry:Agent", title: "TUI evidence", body: "Journal Navigator evidence" },
          },
          author,
        ),
      )
      const token = await Effect.runPromise(tokens.create({ label: "remote-client" }))
      const store = Bun.file(`${tmp.path}/identity/tokens.json`)
      const before = await store.text()
      const worker = new Worker(new URL("../../fixture/tui-worker.ts", import.meta.url), { env })
      const failure = new Promise<never>((_resolve, reject) => {
        worker.addEventListener("error", (event) => reject(new Error(event.message)))
      })
      const client = Rpc.client<typeof rpc>(worker)
      try {
        await Promise.race([new Promise<void>((resolve) => client.on("ready", () => resolve())), failure])
        const local = createWorkerFetch(client)
        const sdk = createOpencodeClient({
          baseUrl: "http://opencode.internal",
          directory: tmp.path,
          fetch: local,
        })
        const response = await Promise.race([sdk.config.providers(), failure])
        expect(response.response.status).toBe(200)
        expect(response.data?.providers).toBeArray()
        const location = await local(
          `http://opencode.internal/api/location?${new URLSearchParams({ "location[directory]": tmp.path })}`,
        )
        expect(location.status, await location.clone().text()).toBe(200)
        expect(await location.json()).toMatchObject({ directory: tmp.path })
        // Plugin requests carry directory in the query, as SDKProvider.request does.
        for (const route of ["notes", "notes/search"]) {
          const query = new URLSearchParams({
            directory: tmp.path,
            limit: "50",
            lifecycle: "active",
            archive: "false",
            ...(route.endsWith("search") ? { text: "evidence" } : {}),
          })
          const response = await local(
            `http://opencode.internal/experimental/positronic/journal/global/${route}?${query}`,
          )
          expect(response.status, await response.clone().text()).toBe(200)
          const page = Schema.decodeUnknownSync(Note.Page)(await response.json())
          expect(page.items.map((item) => item.noteId)).toEqual([saved.noteId])
          expect(page.total).toBe(1)
        }
        const root = `http://opencode.internal/experimental/positronic/journal/global`
        const routing = new URLSearchParams({ directory: tmp.path })
        const detail = await local(`${root}/notes/${saved.noteId}?${routing}`)
        expect(detail.status, await detail.clone().text()).toBe(200)
        expect(Schema.decodeUnknownSync(Note.Detail)(await detail.json()).body).toBe("Journal Navigator evidence")
        const history = await local(`${root}/notes/${saved.noteId}/history?${routing}&limit=1`)
        expect(history.status, await history.clone().text()).toBe(200)
        expect(Schema.decodeUnknownSync(Note.History)(await history.json()).items).toEqual([])
        const reservation = await local(`${root}/requests?${routing}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
        expect(reservation.status, await reservation.clone().text()).toBe(200)
        const operation = Schema.decodeUnknownSync(Note.Handle)(await reservation.json())
        const mutation = await local(`${root}/notes/${saved.noteId}/lifecycle?${routing}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: operation.requestId,
            expectedRevision: saved.documentRevision,
            lifecycle: "cold",
            reason: "Operator reviewed this note in the local TUI",
          }),
        })
        expect(mutation.status, await mutation.clone().text()).toBe(200)
        const result = Schema.decodeUnknownSync(Note.Mutation)(await mutation.json())
        expect(result.committed).toBeTrue()
        const audit = await local(`${root}/notes/${saved.noteId}/history?${routing}&limit=1`)
        expect(audit.status, await audit.clone().text()).toBe(200)
        expect(Schema.decodeUnknownSync(Note.History)(await audit.json()).items).toMatchObject([
          { kind: "lifecycle", actor: "operator", reason: "Operator reviewed this note in the local TUI" },
        ])
        const resolved = await local(
          `${root}/operations?${routing}&${new URLSearchParams({ requestId: operation.requestId })}`,
        )
        expect(resolved.status, await resolved.clone().text()).toBe(200)
        expect(Schema.decodeUnknownSync(Note.Mutation)(await resolved.json())).toMatchObject({
          operationId: result.operationId,
          noteId: saved.noteId,
          documentRevision: result.documentRevision,
          operationalRevision: result.operationalRevision,
          committed: true,
          state: "committed",
        })
        const invalid = await local(`${root}/notes?${routing}&principal=operator`)
        expect(invalid.status).toBe(400)
        expect(await invalid.json()).toMatchObject({ code: "invalid-contract" })
        for (const route of ["/api/health", "/doc"]) {
          const response = await local(`http://opencode.internal${route}`, {
            headers: { "x-opencode-directory": tmp.path },
          })
          expect(response.status).toBe(200)
          await response.body?.cancel()
        }
        expect(await store.text()).toBe(before)

        const server = await client.call("server", { hostname: "127.0.0.1", port: 0 })
        expect((await sdk.config.providers()).response.status).toBe(200)
        const missing = await fetch(`${server.url}/config/providers?directory=${encodeURIComponent(tmp.path)}`)
        expect(missing.status).toBe(401)
        await missing.body?.cancel()
        const spoofed = await fetch(`${server.url}/config/providers?directory=${encodeURIComponent(tmp.path)}`, {
          headers: { Host: "opencode.internal", "x-positronic-local-operator": "true" },
        })
        expect(spoofed.status).toBe(401)
        await spoofed.body?.cancel()
        for (const route of ["/api/health", "/doc"]) {
          const response = await fetch(`${server.url}${route}`, {
            headers: { "x-opencode-directory": tmp.path },
          })
          expect(response.status).toBe(401)
          await response.body?.cancel()
        }
        const authenticated = await fetch(`${server.url}/config/providers?directory=${encodeURIComponent(tmp.path)}`, {
          headers: { Authorization: `Bearer ${token.token}` },
        })
        expect(authenticated.status).toBe(200)
        await authenticated.body?.cancel()

        // The in-process event transport carries disposal across RPC without an SSE handshake.
        const disposed: GlobalEvent[] = []
        const unsubscribe = client.on<GlobalEvent>("global.event", (event) => {
          if (event.payload.type === "global.disposed") disposed.push(event)
        })
        try {
          await client.call("reload", undefined)
          expect(disposed.map((event) => event.directory)).toEqual(["global"])
        } finally {
          unsubscribe()
        }
      } finally {
        worker.terminate()
      }
    },
    30_000,
  )
})
