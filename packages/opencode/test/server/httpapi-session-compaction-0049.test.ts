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
import { HttpClient, HttpClientRequest, HttpClientResponse, HttpRouter, HttpServer } from "effect/unstable/http"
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
 * Regression for issue 0049: the legacy manual compaction route publishes a
 * false empty-history summary for a session whose real history lives in the V2
 * projection (`session_message`) instead of the legacy `message` table.
 *
 * The legacy route reads the legacy table, so a V2-only session reaches the
 * provider with an empty `<conversation></conversation>` template while the
 * route still answers 200 and records a summary message. The mixed session
 * shows the same mechanism producing a PARTIAL summary: the plausible legacy
 * marker is summarized while the V2 marker is silently dropped.
 *
 * The regressions below assert the current defective behavior and are marked
 * `failing`, so they pass while the defect exists and fail once the fix lands,
 * asking for the marker to be removed.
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
function createLegacyTextMessage(sessionID: SessionIDType, text: string) {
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
 * bodies the provider received.
 */
function summarize(sessionID: string, directory: string) {
  return Effect.gen(function* () {
    const llm = yield* TestLLMServer
    const response = yield* request(
      `${pathFor(SessionPaths.summarize, { sessionID })}?directory=${encodeURIComponent(directory)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ providerID: "test", modelID: "test-model" }),
      },
    )
    const bodies = yield* llm.inputs
    return { status: response.status, bodies }
  })
}

/**
 * Reads the legacy projection of a session: the paginated message page, the
 * compaction marker written by the route, the session revert state and the
 * session frontier. Together they show whether the manual compaction
 * published a summary and whether the original history stayed readable.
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
          Effect.map((value) => value as { revert?: unknown; time?: { updated?: number } }),
          Effect.orElseSucceed((): { revert?: unknown; time?: { updated?: number } } => ({})),
        ),
      ),
    )
    const markers = messages.filter((message) => message.info?.role === "user" || message.info?.summary)
    return {
      status: page.status,
      messages,
      markers,
      revert: detail.revert,
      frontier: detail.time?.updated,
    }
  })
}

afterEach(async () => {
  await disposeAllInstances()
  await resetDatabase()
})

describe("legacy manual compaction reads the legacy projection (issue 0049)", () => {
  it.live.failing(
    "summarizes the V2 history of a session whose history is only in the V2 projection",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of nothing")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "v2 only" }).pipe(provideInstanceEffect(directory))
        yield* insertV2UserMessage(session.id, V2_MARKER)

        const before = yield* legacyHistory(session.id, directory)
        const { status, bodies } = yield* summarize(session.id, directory)

        // The route answers 200 and the provider is called, so the summary is
        // published even though the window it summarized was empty.
        expect(status).toBe(200)
        expect(bodies.length).toBeGreaterThan(0)

        // The desired behavior: the V2 history reaches the provider.
        expect(providerText(bodies)).toContain(V2_MARKER)

        // The V2 projection stays readable and the legacy window does not
        // grow a summary message on its own.
        const after = yield* legacyHistory(session.id, directory)
        expect(after.messages).toHaveLength(before.messages.length)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live.failing(
    "summarizes the legacy and the V2 history of a mixed session",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of the legacy part")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "mixed" }).pipe(provideInstanceEffect(directory))
        yield* createLegacyTextMessage(session.id, V1_MARKER)
        yield* insertV2UserMessage(session.id, V2_MARKER, 2, 2)

        const { status, bodies } = yield* summarize(session.id, directory)
        expect(status).toBe(200)
        expect(bodies.length).toBeGreaterThan(0)

        // The desired behavior: the mixed window summarizes both markers, so
        // no part of the session is silently dropped.
        const sent = providerText(bodies)
        expect(sent).toContain(V1_MARKER)
        expect(sent).toContain(V2_MARKER)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live.failing(
    "summarizes the previous summary and the V2 history of a session that has both",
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

        const { status, bodies } = yield* summarize(session.id, directory)
        expect(status).toBe(200)
        expect(bodies.length).toBeGreaterThan(0)

        // The desired behavior: the previous summary and the new history both
        // reach the provider.
        const sent = providerText(bodies)
        expect(sent).toContain(SUMMARY_MARKER)
        expect(sent).toContain(V2_MARKER)
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )

  it.live.failing(
    "summarizes an empty session without publishing a summary of an empty conversation",
    () =>
      Effect.gen(function* () {
        const llm = yield* TestLLMServer
        yield* llm.text("summary of nothing")
        const config = testProviderConfig(llm.url)
        const directory = yield* tmpdirScoped({ git: true, config })
        const session = yield* createSession({ title: "empty" }).pipe(provideInstanceEffect(directory))

        const { status, bodies } = yield* summarize(session.id, directory)
        expect(status).toBe(200)

        // The desired behavior: a session without history has nothing to
        // summarize, so no provider call is made.
        expect(bodies).toHaveLength(0)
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
      }).pipe(Effect.provide(TestLLMServer.layer)),
  )
})