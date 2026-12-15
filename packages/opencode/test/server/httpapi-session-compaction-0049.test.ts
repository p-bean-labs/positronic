import { afterEach, describe, expect } from "bun:test"
import { NodeHttpServer, NodeServices } from "@effect/platform-node"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Ripgrep } from "@opencode-ai/core/ripgrep"
import { SessionExecution } from "@opencode-ai/core/session/execution"
import { Database } from "@opencode-ai/core/database/database"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import { SessionMessage } from "@opencode-ai/core/session/message"
import { SessionMessageTable } from "@opencode-ai/core/session/sql"
import { Config, Effect, Layer } from "effect"
import * as DateTime from "effect/DateTime"
import { HttpClient, HttpClientRequest, HttpRouter, HttpServer } from "effect/unstable/http"
import { layerWebSocketConstructorGlobal } from "effect/unstable/socket/Socket"
import { InstanceBootstrap as InstanceBootstrapService } from "../../src/project/bootstrap-service"
import { InstanceStore } from "../../src/project/instance-store"
import { Project } from "../../src/project/project"
import { Workspace } from "../../src/control-plane/workspace"
import { HttpApiApp } from "../../src/server/routes/instance/httpapi/server"
import { SessionPaths } from "../../src/server/routes/instance/httpapi/groups/session"
import { Session } from "@/session/session"
import { MessageID, PartID, type SessionID as SessionIDType } from "../../src/session/schema"
import { resetDatabase } from "../fixture/db"
import { disposeAllInstances, provideInstanceEffect, tmpdirScoped } from "../fixture/fixture"
import { TestLLMServer } from "../lib/llm-server"
import { testProviderConfig } from "../lib/test-provider"
import { testEffect } from "../lib/effect"

/**
 * Regression for issue 0049: the legacy manual compaction route used to read
 * the legacy `message` table for sessions whose real history lives in the V2
 * projection (`session_message`), published a false empty-history summary and
 * answered 200.
 *
 * Phase 1 contains the defect at the authority. The route now classifies the
 * applicable window from durable evidence before producing any effect, refuses
 * with 409 when that window is the V2 projection, empty, indeterminate or has
 * no summarizable material, and only summarizes a session confirmed to be
 * legacy-only. Manual V2 compaction stays unavailable until Phase 5, so the
 * V2, mixed and empty sessions must produce zero provider calls and zero new
 * compaction boundaries.
 */

const noopBootstrapLayer = Layer.succeed(
  InstanceBootstrapService.Service,
  InstanceBootstrapService.Service.of({ run: Effect.void }),
)
const appLayer = AppNodeBuilder.build(
  LayerNode.group([InstanceStore.node, Project.node, Session.node, Workspace.node, Database.node, Ripgrep.node]),
  [
    [InstanceStore.bootstrapNode, noopBootstrapLayer],
    [SessionExecution.node, SessionExecution.noopLayer],
  ],
)
const servedRoutes: Layer.Layer<never, Config.ConfigError, HttpServer.HttpServer> = HttpRouter.serve(
  HttpApiApp.routes,
  {
    disableListenLog: true,
    disableLogger: true,
  },
)
const httpApiLayer = servedRoutes.pipe(
  Layer.provide(layerWebSocketConstructorGlobal),
  Layer.provideMerge(NodeHttpServer.layerTest),
  Layer.provideMerge(NodeServices.layer),
)
const it = testEffect(Layer.mergeAll(appLayer, httpApiLayer))

const V1_MARKER = "MARKER-LEGACY-V1"
const V2_MARKER = "MARKER-V2-PROJECTION"
const SUMMARY_MARKER = "MARKER-PRIOR-SUMMARY"

function pathFor(path: string, params: Record<string, string>) {
  return Object.entries(params).reduce((result, [key, value]) => result.replace(`:${key}`, value), path)
}

function request(path: string, init?: RequestInit) {
  const url = new URL(path, "http://localhost")
  return HttpClientRequest.fromWeb(new Request(url, init)).pipe(
    HttpClientRequest.setUrl(url.pathname),
    HttpClient.execute,
  )
}

function createSession(input?: Session.CreateInput) {
  return Session.use.create(input)
}

/** Writes a legacy V1 message and its text part into `message`/`part`. */
function createLegacyTextMessage(sessionID: SessionIDType, text: string, ignored = false) {
  return Effect.gen(function* () {
    const svc = yield* Session.Service
    const info = yield* svc.updateMessage({
      id: MessageID.ascending(),
      role: "user",
      sessionID,
      agent: "build",
      model: { providerID: ProviderV2.ID.make("test"), modelID: ModelV2.ID.make("test") },
      time: { created: Date.now() },
    })
    yield* svc.updatePart({
      id: PartID.ascending(),
      sessionID,
      messageID: info.id,
      type: "text",
      text,
      ignored,
    })
    return info
  })
}

/** Writes a V2 user message into `session_message`. */
function insertV2UserMessage(sessionID: SessionIDType, text: string, seq = 1, time = seq) {
  return Effect.gen(function* () {
    const message = SessionMessage.User.make({
      id: SessionMessage.ID.create(),
      type: "user",
      text,
      files: [],
      agents: [],
      time: { created: DateTime.makeUnsafe(time) },
    })
    const { db } = yield* Database.Service
    yield* db
      .insert(SessionMessageTable)
      .values([
        {
          id: message.id,
          session_id: sessionID,
          type: message.type,
          seq,
          time_created: time,
          data: {
            time: { created: time },
            text: message.text,
            files: [],
            agents: [],
          } as NonNullable<(typeof SessionMessageTable.$inferInsert)["data"]>,
        },
      ])
      .run()
      .pipe(Effect.orDie)
    return message
  })
}

/** Writes a V2 compaction message, which holds the previous summary. */
function insertV2SummaryMessage(sessionID: SessionIDType, summary: string, seq = 1, time = seq) {
  return Effect.gen(function* () {
    const message = SessionMessage.Compaction.make({
      id: SessionMessage.ID.create(),
      type: "compaction",
      reason: "auto",
      summary,
      recent: "",
      time: { created: DateTime.makeUnsafe(time) },
    })
    const { db } = yield* Database.Service
    yield* db
      .insert(SessionMessageTable)
      .values([
        {
          id: message.id,
          session_id: sessionID,
          type: message.type,
          seq,
          time_created: time,
          data: {
            time: { created: time },
            reason: message.reason,
            summary: message.summary,
            recent: message.recent,
          } as NonNullable<(typeof SessionMessageTable.$inferInsert)["data"]>,
        },
      ])
      .run()
      .pipe(Effect.orDie)
    return message
  })
}

/** Every text the provider received, joined, so markers can be located. */
function providerText(bodies: readonly unknown[]) {
  return JSON.stringify(bodies)
}

/**
 * Runs the legacy manual compaction route against a session and returns the
 * status, the refusal body and the bodies the provider received.
 */
function summarize(sessionID: string, directory: string, payload?: { auto?: boolean }) {
  return Effect.gen(function* () {
    const llm = yield* TestLLMServer
    const response = yield* request(
      `${pathFor(SessionPaths.summarize, { sessionID })}?directory=${encodeURIComponent(directory)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ providerID: "test", modelID: "test-model", ...payload }),
      },
    )
    const body = yield* response.json.pipe(
      Effect.map((value) => value as { reason?: string; runner?: string; message?: string }),
      Effect.orElseSucceed(() => ({}) as { reason?: string; runner?: string; message?: string }),
    )
    const bodies = yield* llm.inputs
    return { status: response.status, body, bodies }
  })
}

/**
 * Reads the legacy projection of a session: the paginated message page, the
 * compaction markers, the published summaries and the session revert state.
 */
function legacyHistory(sessionID: string, directory: string) {
  return Effect.gen(function* () {
    const page = yield* request(
      `${pathFor(SessionPaths.messages, { sessionID })}?limit=50&directory=${encodeURIComponent(directory)}`,
    )
    const messages = yield* page.json.pipe(
      Effect.map((value) => value as { info?: { role?: string; summary?: boolean } }[]),
      Effect.orElseSucceed(() => []),
    )
    const detail = yield* request(
      `${pathFor(SessionPaths.get, { sessionID })}?directory=${encodeURIComponent(directory)}`,
    ).pipe(
      Effect.flatMap((response) =>
        response.json.pipe(
          Effect.map((value) => value as { revert?: unknown }),
          Effect.orElseSucceed((): { revert?: unknown } => ({})),
        ),
      ),
    )
    return {
      messages,
      markers: messages.filter((message) => message.info?.role === "user"),
      summaries: messages.filter((message) => message.info?.summary),
      revert: detail.revert,
    }
  })
}

afterEach(async () => {
  await disposeAllInstances()
  await resetDatabase()
})

describe("manual compaction refuses the wrong projection (issue 0049)", () => {
  it.live(
    "refuses a session whose history is only in the V2 projection",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of nothing")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "v2 only" }).pipe(provideInstanceEffect(directory))
        yield* insertV2UserMessage(session.id, V2_MARKER)

        const before = yield* legacyHistory(session.id, directory)
        const { status, body, bodies } = yield* summarize(session.id, directory)

        // The server decides from the applicable window, so the request is
        // refused before the provider is called.
        expect(status).toBe(409)
        expect(body.reason).toBe("v2-window")
        expect(body.runner).toBe("v2")
        expect(bodies).toHaveLength(0)

        // No marker, no summary, no undo change and no new boundary.
        const after = yield* legacyHistory(session.id, directory)
        expect(after.messages).toHaveLength(before.messages.length)
        expect(after.markers).toHaveLength(before.markers.length)
        expect(after.summaries).toHaveLength(0)
        expect(after.revert).toEqual(before.revert)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live(
    "refuses a mixed session instead of summarizing only the legacy part",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of the legacy part")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "mixed" }).pipe(provideInstanceEffect(directory))
        yield* createLegacyTextMessage(session.id, V1_MARKER)
        yield* insertV2UserMessage(session.id, V2_MARKER, 2, 2)

        const before = yield* legacyHistory(session.id, directory)
        const { status, body, bodies } = yield* summarize(session.id, directory)

        expect(status).toBe(409)
        expect(body.reason).toBe("v2-window")
        expect(bodies).toHaveLength(0)
        expect(providerText(bodies)).not.toContain(V1_MARKER)

        const after = yield* legacyHistory(session.id, directory)
        expect(after.messages).toHaveLength(before.messages.length)
        expect(after.summaries).toHaveLength(0)
        expect(after.revert).toEqual(before.revert)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live(
    "refuses a session whose previous summary lives in the V2 projection",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of the previous summary")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "v2 with prior summary" }).pipe(
          provideInstanceEffect(directory),
        )
        yield* insertV2SummaryMessage(session.id, SUMMARY_MARKER, 1, 1)
        yield* insertV2UserMessage(session.id, V2_MARKER, 2, 2)

        const { status, body, bodies } = yield* summarize(session.id, directory)
        expect(status).toBe(409)
        expect(body.reason).toBe("v2-window")
        expect(bodies).toHaveLength(0)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live(
    "refuses an empty session without asking the provider to summarize nothing",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of nothing")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "empty" }).pipe(provideInstanceEffect(directory))

        const before = yield* legacyHistory(session.id, directory)
        const { status, body, bodies } = yield* summarize(session.id, directory)

        expect(status).toBe(409)
        expect(body.reason).toBe("empty-window")
        expect(bodies).toHaveLength(0)

        const after = yield* legacyHistory(session.id, directory)
        expect(after.messages).toHaveLength(before.messages.length)
        expect(after.revert).toEqual(before.revert)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live(
    "keeps refusing a V2 session when the payload asks for auto compaction",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of nothing")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "v2 auto" }).pipe(provideInstanceEffect(directory))
        yield* insertV2UserMessage(session.id, V2_MARKER)

        // `auto` describes the marker, not the projection the handler reads.
        const { status, body, bodies } = yield* summarize(session.id, directory, { auto: true })
        expect(status).toBe(409)
        expect(body.reason).toBe("v2-window")
        expect(bodies).toHaveLength(0)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live(
    "refuses a legacy window that loses its summarizable material after selection",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of nothing")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "legacy without material" }).pipe(
          provideInstanceEffect(directory),
        )
        // The legacy window is not empty, but nothing in it is serializable.
        yield* createLegacyTextMessage(session.id, V1_MARKER, true)

        const before = yield* legacyHistory(session.id, directory)
        const { status, body, bodies } = yield* summarize(session.id, directory)

        expect(status).toBe(409)
        expect(body.reason).toBe("empty-material")
        expect(bodies).toHaveLength(0)

        // The temporary marker does not survive as a boundary.
        const after = yield* legacyHistory(session.id, directory)
        expect(after.messages).toHaveLength(before.messages.length)
        expect(after.summaries).toHaveLength(0)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live(
    "summarizes the legacy history of a session that only has legacy messages",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of the legacy history")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "legacy only" }).pipe(provideInstanceEffect(directory))
        yield* createLegacyTextMessage(session.id, V1_MARKER)

        const { status, bodies } = yield* summarize(session.id, directory)
        expect(status).toBe(200)

        expect(bodies.length).toBeGreaterThan(0)
        // The control: the legacy route summarizes the legacy marker.
        expect(providerText(bodies)).toContain(V1_MARKER)

        // And it publishes a valid summary on the legacy projection.
        const after = yield* legacyHistory(session.id, directory)
        expect(after.summaries.length).toBeGreaterThan(0)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )
})
