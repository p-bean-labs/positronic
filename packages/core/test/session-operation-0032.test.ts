import { describe, expect } from "bun:test"
import { LLMClient, LLMEvent, Model, type LLMClientShape, type LLMRequest } from "@opencode-ai/llm"
import * as OpenAIChat from "@opencode-ai/llm/protocols/openai-chat"
import { SessionOperation } from "@opencode-ai/schema/session-operation"
import { AgentV2 } from "@opencode-ai/core/agent"
import { Config } from "@opencode-ai/core/config"
import { ConfigCompaction } from "@opencode-ai/core/config/compaction"
import { Database } from "@opencode-ai/core/database/database"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNodePlatform } from "@opencode-ai/core/effect/app-node-platform"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { EventV2 } from "@opencode-ai/core/event"
import { EventSequenceTable } from "@opencode-ai/core/event/sql"
import { Location } from "@opencode-ai/core/location"
import { Project } from "@opencode-ai/core/project"
import { ProjectTable } from "@opencode-ai/core/project/sql"
import { ReferenceGuidance } from "@opencode-ai/core/reference/guidance"
import { AbsolutePath } from "@opencode-ai/core/schema"
import { SessionV2 } from "@opencode-ai/core/session"
import { SessionEvent } from "@opencode-ai/core/session/event"
import { SessionExecution } from "@opencode-ai/core/session/execution"
import { Prompt } from "@opencode-ai/core/session/prompt"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { SessionRunCoordinator } from "@opencode-ai/core/session/run-coordinator"
import { SessionRunner } from "@opencode-ai/core/session/runner"
import * as SessionRunnerLLM from "@opencode-ai/core/session/runner/llm"
import { SessionRunnerModel } from "@opencode-ai/core/session/runner/model"
import { SessionStore } from "@opencode-ai/core/session/store"
import { SessionMessage } from "@opencode-ai/core/session/message"
import { SessionOperationTable, SessionTable } from "@opencode-ai/core/session/sql"
import { SkillGuidance } from "@opencode-ai/core/skill/guidance"
import { Snapshot } from "@opencode-ai/core/snapshot"
import { SystemContext } from "@opencode-ai/core/system-context"
import { ToolRegistry } from "@opencode-ai/core/tool/registry"
import { DateTime, Deferred, Effect, Fiber, Layer, Stream } from "effect"
import { eq } from "drizzle-orm"
import { testEffect } from "./lib/effect"

/**
 * Plan 32, phase 2.
 *
 * The manual compaction had no identity: the POST answered with a status and
 * a client that lost the answer could not learn the outcome. The operation
 * now owns a durable identity, a receipt with a single outcome and a route
 * that reads the receipt back.
 *
 * The cases below fix the contract of that identity: the reservation, the
 * repeated request, the typed conflicts, the refusal, the interruption, the
 * recovery after a crash and the removal of the receipt with its session.
 */

const requests: LLMRequest[] = []
let responses: LLMEvent[][] = []
let hold: { readonly gate: Deferred.Deferred<void>; readonly entered: Deferred.Deferred<void> } | undefined
let partial: {
  readonly gate: Deferred.Deferred<void>
  readonly entered: Deferred.Deferred<void>
  readonly count: number
} | undefined

const client = Layer.succeed(
  LLMClient.Service,
  LLMClient.Service.of({
    prepare: () => Effect.die("unused"),
    stream: ((request: LLMRequest) => {
      requests.push(request)
      const events = responses.shift() ?? []
      const written = partial
      if (written) {
        Deferred.doneUnsafe(written.entered, Effect.void)
        const head = Stream.fromIterable(events.slice(0, written.count))
        const tail = Stream.fromEffect(Deferred.await(written.gate)).pipe(
          Stream.flatMap(() => Stream.fromIterable(events.slice(written.count))),
        )
        return Stream.concat(head, tail)
      }
      const current = hold
      if (!current) return Stream.fromIterable(events)
      Deferred.doneUnsafe(current.entered, Effect.void)
      return Stream.fromEffect(Deferred.await(current.gate)).pipe(Stream.flatMap(() => Stream.fromIterable(events)))
    }) as unknown as LLMClientShape["stream"],
    generate: () => Effect.die("unused"),
  }),
)

const model = Model.make({
  id: "fake-model",
  provider: "fake",
  route: OpenAIChat.route.with({ limits: { context: 200_000, output: 4_096 } }),
})

const models = SessionRunnerModel.layerWith(() => Effect.succeed(model))

const configLayer = Layer.succeed(
  Config.Service,
  Config.Service.of({
    entries: () =>
      Effect.succeed([
        new Config.Document({
          type: "document",
          info: new Config.Info({
            compaction: new ConfigCompaction.Info({
              auto: false,
              buffer: 3_000,
              keep: new ConfigCompaction.Keep({ tokens: 8_000 }),
            }),
          }),
        }),
      ]),
  }),
)

const skillGuidance = Layer.mock(SkillGuidance.Service, { load: () => Effect.succeed(SystemContext.empty) })
const referenceGuidance = Layer.mock(ReferenceGuidance.Service, { load: () => Effect.succeed(SystemContext.empty) })

const runnerLayer = AppNodeBuilder.build(SessionRunnerLLM.node, [
  [Snapshot.node, Snapshot.noopLayer],
  [LayerNodePlatform.llmClient, client],
  [SessionRunnerModel.node, models],
  [Location.node, Location.boundNode({ directory: AbsolutePath.make("/project") })],
  [SkillGuidance.node, skillGuidance],
  [ReferenceGuidance.node, referenceGuidance],
  [Config.node, configLayer],
])

const execution = Layer.effect(
  SessionExecution.Service,
  Effect.gen(function* () {
    const sessionRunner = yield* SessionRunner.Service
    const coordinator = yield* SessionRunCoordinator.make<SessionV2.ID, SessionRunner.RunError>({
      drain: (sessionID, force) => sessionRunner.run({ sessionID, force }),
    })
    return SessionExecution.Service.of({
      active: coordinator.active,
      operations: coordinator.operations,
      resume: coordinator.run,
      claim: coordinator.claim,
      wake: coordinator.wake,
      interrupt: coordinator.interrupt,
    })
  }),
).pipe(Layer.provide(runnerLayer))

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      EventV2.node,
      SessionProjector.node,
      SessionStore.node,
      AgentV2.node,
      ToolRegistry.node,
      ToolRegistry.toolsNode,
      SessionRunnerModel.node,
      Config.node,
      Snapshot.node,
      SessionRunnerLLM.node,
      SessionExecution.node,
      SessionV2.node,
    ]),
    [
      [LayerNodePlatform.llmClient, client],
      [SessionRunnerModel.node, models],
      [Location.node, Location.boundNode({ directory: AbsolutePath.make("/project") })],
      [SkillGuidance.node, skillGuidance],
      [ReferenceGuidance.node, referenceGuidance],
      [Snapshot.node, Snapshot.noopLayer],
      [SessionExecution.node, execution],
      [Config.node, configLayer],
    ],
  ),
)

const sessionID = SessionV2.ID.make("ses_operation_0032")
const otherSessionID = SessionV2.ID.make("ses_operation_0032_other")

/** A provider summary that follows the template the manual path validates. */
const summaryTurn = (marker: string): LLMEvent[] => [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.textStart({ id: "prt_summary" }),
  LLMEvent.textDelta({ id: "prt_summary", text: `## Objective
- Continue ${marker}

## Important Details
- ${marker}

## Work State
### Completed
- ${marker}

### Active
- (none)

### Blocked
- (none)

## Next Move
1. (none)

## Relevant Files
- (none)` }),
  LLMEvent.textEnd({ id: "prt_summary" }),
  LLMEvent.stepFinish({ index: 0, reason: "stop" }),
  LLMEvent.finish({ reason: "stop" }),
]

/** A provider summary that follows the template and arrives in many pieces. */
const chunkedSummaryTurn = (marker: string, count: number): LLMEvent[] => {
  const text = summaryTurn(marker)
    .filter((event) => LLMEvent.is.textDelta(event))
    .map((event) => event.text)
    .join("")
  const size = Math.ceil(text.length / count)
  return [
    LLMEvent.stepStart({ index: 0 }),
    LLMEvent.textStart({ id: "prt_summary" }),
    ...Array.from({ length: count }, (_, index) =>
      LLMEvent.textDelta({ id: "prt_summary", text: text.slice(index * size, (index + 1) * size) }),
    ),
    LLMEvent.textEnd({ id: "prt_summary" }),
    LLMEvent.stepFinish({ index: 0, reason: "stop" }),
    LLMEvent.finish({ reason: "stop" }),
  ]
}

/** A provider answer with headings and absence markers only. */
const invalidTurn = (): LLMEvent[] => [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.textStart({ id: "prt_summary" }),
  LLMEvent.textDelta({ id: "prt_summary", text: "# Work State\n- (none)" }),
  LLMEvent.textEnd({ id: "prt_summary" }),
  LLMEvent.stepFinish({ index: 0, reason: "stop" }),
  LLMEvent.finish({ reason: "stop" }),
]

const turnTurn = (text: string): LLMEvent[] => [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.textStart({ id: "prt_turn" }),
  LLMEvent.textDelta({ id: "prt_turn", text }),
  LLMEvent.textEnd({ id: "prt_turn" }),
  LLMEvent.stepFinish({ index: 0, reason: "stop" }),
  LLMEvent.finish({ reason: "stop" }),
]

const userTexts = (request: LLMRequest) =>
  request.messages.flatMap((message) =>
    message.role === "user"
      ? message.content.flatMap((content) => (content.type === "text" ? [content.text] : []))
      : [],
  )

/**
 * Seeds one session with one user turn.
 *
 * The turn is published as an event, so its message carries the sequence of
 * the aggregate and the boundary published later keeps the order of the
 * transcript.
 */
const seedSession = Effect.fnUntraced(function* (id: SessionV2.ID, text: string) {
  const { db } = yield* Database.Service
  const events = yield* EventV2.Service
  yield* db
    .insert(ProjectTable)
    .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  yield* db.delete(SessionTable).where(eq(SessionTable.id, id)).run().pipe(Effect.orDie)
  yield* db
    .insert(SessionTable)
    .values({
      id,
      project_id: Project.ID.global,
      slug: id,
      directory: "/project",
      title: "test",
      version: "test",
    })
    .run()
    .pipe(Effect.orDie)
  yield* events.publish(SessionEvent.Prompted, {
    sessionID: id,
    messageID: SessionMessage.ID.make(`msg_prompt_${id}`),
    timestamp: DateTime.makeUnsafe(1_000),
    prompt: { text },
    delivery: "steer",
  })
})

const setup = Effect.gen(function* () {
  requests.length = 0
  responses = []
  hold = undefined
  partial = undefined
  yield* seedSession(sessionID, "REQUEST MARKER")
  yield* seedSession(otherSessionID, "OTHER REQUEST MARKER")
})

const receipts = Effect.fnUntraced(function* () {
  const { db } = yield* Database.Service
  return yield* db.select().from(SessionOperationTable).all().pipe(Effect.orDie)
})

/** The typed reason of a refused compaction. */
const refusal = Effect.fnUntraced(function* (
  effect: Effect.Effect<
    void,
    SessionV2.NotFoundError | SessionV2.OperationUnavailableError | SessionV2.CompactRejectedError
  >,
) {
  const error = yield* effect.pipe(Effect.flip)
  if (error._tag !== "Session.CompactRejectedError") return yield* Effect.die(`unexpected refusal: ${error._tag}`)
  return error.reason
})

const boundaries = Effect.fnUntraced(function* (id: SessionV2.ID) {
  const session = yield* SessionV2.Service
  return (yield* session.context(id)).filter((message) => message.type === "compaction")
})

describe("manual V2 operation record (plan 32 phase 2)", () => {
  it.effect("serves a truncated draft only from the matching terminal receipt", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const events = yield* EventV2.Service
      const operationID = SessionOperation.ID.create()
      const observed = yield* Deferred.make<SessionOperation.Record | undefined>()
      const watcher = yield* events.subscribe(SessionEvent.Compaction.Failed).pipe(
        Stream.runForEach((event) => event.data.operation.id === operationID
          ? session.operation({ sessionID, operationID }).pipe(Effect.flatMap((record) => Deferred.succeed(observed, record)))
          : Effect.void),
        Effect.forkScoped,
      )
      yield* Effect.yieldNow
      responses = [[LLMEvent.textDelta({ id: "prt_summary", text: "INCOMPLETE DRAFT" }), LLMEvent.finish({ reason: "length" })]]
      expect(yield* refusal(session.compact({ sessionID, operationID }))).toBe("failed")
      expect((yield* Deferred.await(observed))?.draft?.text).toBe("INCOMPLETE DRAFT")
      yield* Fiber.interrupt(watcher)
      const record = yield* session.operation({ sessionID, operationID })
      expect(record).toMatchObject({ state: "failed", detail: "truncated", draft: { text: "INCOMPLETE DRAFT", excerpt: false } })
      expect(yield* session.operation({ sessionID: otherSessionID, operationID })).toBeUndefined()
      expect(yield* session.operation({ sessionID, operationID: SessionOperation.ID.create() })).toBeUndefined()
      expect((yield* receipts()).find((row) => row.id === operationID)?.detail).toBe("truncated")
      expect(JSON.stringify(yield* receipts())).not.toContain("INCOMPLETE DRAFT")
      expect(yield* boundaries(sessionID)).toHaveLength(0)
      expect(requests).toHaveLength(1)
    }),
  )

  it.effect("reports truncation without a draft when no visible text was generated", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [[LLMEvent.finish({ reason: "length" })]]
      expect(yield* refusal(session.compact({ sessionID, operationID }))).toBe("failed")
      const record = yield* session.operation({ sessionID, operationID })
      expect(record).toMatchObject({ state: "failed", detail: "truncated" })
      expect(record?.draft).toBeUndefined()
      expect(requests).toHaveLength(1)
    }),
  )
  it.effect("records the completion of a manual compaction with its boundary", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]

      yield* session.compact({ sessionID, operationID })

      const record = yield* session.operation({ sessionID, operationID })
      expect(record?.state).toBe("completed")
      expect(record?.kind).toBe("compact")
      expect(record?.cause).toBeUndefined()
      expect(record?.messageID).toBeDefined()
      expect(record?.time.completed).toBeDefined()
      expect(record?.time.created).toBeDefined()
      const published = yield* boundaries(sessionID)
      expect(published).toHaveLength(1)
      expect(record?.messageID).toBe(published[0]!.id)
      expect(published[0]!.type === "compaction" ? published[0]!.summary : "").toContain("OPERATION_MARKER")
    }),
  )

  it.effect("records the session scope and the authority of the operation", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]

      yield* session.compact({ sessionID, operationID })

      const rows = yield* receipts()
      expect(rows).toHaveLength(1)
      expect(rows[0]!.session_id).toBe(sessionID)
      expect(rows[0]!.authority).toMatchObject({ directory: "/project", selection: "global" })
      expect(rows[0]!.owner).toBeTruthy()
    }),
  )

  it.effect("returns the original result for a repeated request with the same identity", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]

      yield* session.compact({ sessionID, operationID })
      yield* session.compact({ sessionID, operationID })

      // The second request observed the original completion and did not call
      // the provider again.
      expect(requests).toHaveLength(1)
      expect(yield* boundaries(sessionID)).toHaveLength(1)
      expect((yield* receipts()).length).toBe(1)
    }),
  )

  it.effect("reports the running operation for a repeated request while the first is in flight", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]
      const gate = yield* Deferred.make<void>()
      const entered = yield* Deferred.make<void>()
      hold = { gate, entered }

      const fiber = yield* Effect.forkChild(session.compact({ sessionID, operationID }))
      yield* Deferred.await(entered)

      expect(yield* refusal(session.compact({ sessionID, operationID }))).toBe("running")

      Deferred.doneUnsafe(gate, Effect.void)
      hold = undefined
      yield* Fiber.join(fiber)
      expect((yield* session.operation({ sessionID, operationID }))?.state).toBe("completed")
    }),
  )

  it.effect("rejects the same identity for another session", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]

      yield* session.compact({ sessionID, operationID })
      const reason = yield* refusal(session.compact({ sessionID: otherSessionID, operationID }))

      expect(reason).toBe("conflict")
      expect(yield* boundaries(otherSessionID)).toHaveLength(0)
    }),
  )

  it.effect("rejects the same identity with other request parameters", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const { db } = yield* Database.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]

      yield* session.compact({ sessionID, operationID })
      yield* db
        .update(SessionTable)
        .set({ model: { id: "other-model", providerID: "fake" } })
        .where(eq(SessionTable.id, sessionID))
        .run()
        .pipe(Effect.orDie)

      const reason = yield* refusal(session.compact({ sessionID, operationID }))
      expect(reason).toBe("conflict")
      expect(requests).toHaveLength(1)
    }),
  )

  it.effect("records the typed cause of a refusal without a boundary", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [invalidTurn()]

      const reason = yield* refusal(session.compact({ sessionID, operationID }))

      expect(reason).toBe("invalid")
      const record = yield* session.operation({ sessionID, operationID })
      expect(record?.state).toBe("failed")
      expect(record?.cause).toBe("invalid")
      expect(record?.detail).toBe("unusable-summary")
      expect(yield* session.compact({ sessionID, operationID }).pipe(Effect.flip)).toMatchObject({
        reason: "invalid",
        detail: "unusable-summary",
      })
      expect(requests).toHaveLength(1)
      expect(record?.messageID).toBeUndefined()
      expect(yield* boundaries(sessionID)).toHaveLength(0)
    }),
  )

  it.effect("projects old and new refusal events during replay", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const events = yield* EventV2.Service
      const { db } = yield* Database.Service
      const latest = yield* db
        .select()
        .from(EventSequenceTable)
        .where(eq(EventSequenceTable.aggregate_id, sessionID))
        .get()
        .pipe(Effect.orDie)

      for (const [index, detail] of ([undefined, "unusable-summary"] as const).entries()) {
        const id = SessionOperation.ID.create()
        yield* events.replay({
          id: EventV2.ID.create(),
          type: EventV2.versionedType(SessionEvent.Compaction.Failed.type, 1),
          seq: (latest?.seq ?? -1) + index + 1,
          aggregateID: sessionID,
          data: {
            sessionID,
            timestamp: 1_000 + index,
            operation: {
              id,
              params: { reason: "manual" },
              authority: { directory: "/project", selection: "global" },
              owner: "replayed-authority",
            },
            cause: "invalid",
            ...(detail ? { detail } : {}),
          },
        })
        const record = yield* session.operation({ sessionID, operationID: id })
        expect(record).toMatchObject({ state: "failed", cause: "invalid" })
        expect(record?.detail).toBe(detail)
      }
      expect(yield* boundaries(sessionID)).toHaveLength(0)
    }),
  )

  it.effect("records a cancelled operation without a boundary", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]
      const gate = yield* Deferred.make<void>()
      const entered = yield* Deferred.make<void>()
      hold = { gate, entered }

      const fiber = yield* Effect.forkChild(session.compact({ sessionID, operationID }))
      yield* Deferred.await(entered)
      // The interruption reaches the owner of the operation.
      yield* session.interrupt(sessionID)
      Deferred.doneUnsafe(gate, Effect.void)
      hold = undefined
      const reason = yield* refusal(Fiber.join(fiber))
      expect(reason).toBe("canceled")

      const record = yield* session.operation({ sessionID, operationID })
      expect(record?.state).toBe("cancelled")
      expect(record?.cause).toBe("canceled")
      expect(yield* boundaries(sessionID)).toHaveLength(0)
    }),
  )

  it.effect("records a cancelled operation when the transport closes the handler", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]
      const gate = yield* Deferred.make<void>()
      const entered = yield* Deferred.make<void>()
      hold = { gate, entered }

      const fiber = yield* Effect.forkChild(session.compact({ sessionID, operationID }))
      yield* Deferred.await(entered)
      // The transport closed the handler: the request fiber is interrupted
      // without an explicit interruption of the session.
      yield* Fiber.interrupt(fiber)
      Deferred.doneUnsafe(gate, Effect.void)
      hold = undefined

      // The request and the owner of the operation die with the transport, so
      // neither of them writes the terminal receipt.
      const record = yield* session.operation({ sessionID, operationID })
      expect(record?.state).toBe("running")
      expect(yield* boundaries(sessionID)).toHaveLength(0)

      // The next admission of the session marks the abandoned attempt as
      // interrupted, without a new provider call for it.
      const next = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]
      yield* session.compact({ sessionID, operationID: next })

      const interrupted = yield* session.operation({ sessionID, operationID })
      expect(interrupted?.state).toBe("cancelled")
      expect(interrupted?.cause).toBe("canceled")
      // One call per attempt: the recovery never calls the provider again.
      expect(requests).toHaveLength(2)
    }),
  )

  it.effect("marks a running record of a disappeared owner as interrupted", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const { db } = yield* Database.Service
      const orphan = SessionOperation.ID.create()
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]
      yield* db
        .insert(SessionOperationTable)
        .values({
          id: orphan,
          session_id: sessionID,
          kind: "compact",
          state: "running",
          params: JSON.stringify({ reason: "manual" }),
          authority: { directory: "/project", selection: "global" },
          owner: "another-process",
          time_created: Date.now(),
          time_updated: Date.now(),
        })
        .run()
        .pipe(Effect.orDie)

      yield* session.compact({ sessionID, operationID })

      const interrupted = yield* session.operation({ sessionID, operationID: orphan })
      expect(interrupted?.state).toBe("cancelled")
      expect(interrupted?.cause).toBe("canceled")
      // The recovery never calls the provider for the interrupted record.
      expect(requests).toHaveLength(1)
    }),
  )

  it.effect("keeps the boundary of a historical compaction without an operation identity", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const events = yield* EventV2.Service

      yield* events.publish(SessionEvent.Compaction.Ended, {
        sessionID,
        messageID: "msg_legacy_boundary" as never,
        timestamp: DateTime.makeUnsafe(1_000),
        reason: "manual",
        text: "LEGACY SUMMARY",
        recent: "",
      })

      const published = yield* boundaries(sessionID)
      expect(published).toHaveLength(1)
      expect(published[0]!.type === "compaction" ? published[0]!.summary : "").toBe("LEGACY SUMMARY")
      expect(yield* receipts()).toHaveLength(0)
    }),
  )

  it.effect("removes the receipt with its session", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const { db } = yield* Database.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]

      yield* session.compact({ sessionID, operationID })
      expect(yield* receipts()).toHaveLength(1)

      yield* db.delete(SessionTable).where(eq(SessionTable.id, sessionID)).run().pipe(Effect.orDie)

      expect(yield* receipts()).toHaveLength(0)
    }),
  )

  it.effect("keeps two sessions independent", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const first = SessionOperation.ID.create()
      const second = SessionOperation.ID.create()
      responses = [summaryTurn("FIRST"), summaryTurn("SECOND")]

      yield* Effect.all([
        session.compact({ sessionID, operationID: first }),
        session.compact({ sessionID: otherSessionID, operationID: second }),
      ])

      expect((yield* session.operation({ sessionID, operationID: first }))?.state).toBe("completed")
      expect((yield* session.operation({ sessionID: otherSessionID, operationID: second }))?.state).toBe("completed")
      const firstBoundary = yield* boundaries(sessionID)
      const secondBoundary = yield* boundaries(otherSessionID)
      expect(firstBoundary).toHaveLength(1)
      expect(secondBoundary).toHaveLength(1)
      // Each session kept the summary of its own run: the two boundaries
      // carry different markers, so no session received the summary the
      // other one produced.
      expect(firstBoundary[0]?.summary).toMatch(/FIRST|SECOND/)
      expect(secondBoundary[0]?.summary).toMatch(/FIRST|SECOND/)
      expect(firstBoundary[0]?.summary).not.toBe(secondBoundary[0]?.summary)
    }),
  )

  it.effect("keeps the admitted prompts eligible for the drain after the compaction", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]

      yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "PENDING MARKER" }), resume: false })
      yield* session.compact({ sessionID, operationID })
      expect(requests).toHaveLength(1)

      responses = [turnTurn("Answer")]
      yield* session.resume(sessionID)

      const turn = requests.at(-1)!
      expect(userTexts(turn).join("\n")).toContain("PENDING MARKER")
      // The compaction is not a step of the agent loop: the turn after it
      // still runs with its own budget.
      expect(userTexts(turn).join("\n")).not.toContain("MAXIMUM STEPS REACHED")
    }),
  )

  it.effect("creates an identity when the client omits one", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      responses = [summaryTurn("OPERATION_MARKER")]

      yield* session.compact({ sessionID })

      const rows = yield* receipts()
      expect(rows).toHaveLength(1)
      expect(rows[0]!.id.startsWith("op_")).toBe(true)
      expect(rows[0]!.state).toBe("completed")
    }),
  )
})

/** A provider answer written in many pieces. */
const chunkedTurn = (count: number, size: number): LLMEvent[] => [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.textStart({ id: "prt_summary" }),
  ...Array.from({ length: count }, (_, index) =>
    LLMEvent.textDelta({ id: "prt_summary", text: String(index) + "x".repeat(size) }),
  ),
  LLMEvent.textEnd({ id: "prt_summary" }),
  LLMEvent.stepFinish({ index: 0, reason: "stop" }),
  LLMEvent.finish({ reason: "stop" }),
]

/** The progress updates the authority published for one compaction. */
const collectProgress = Effect.fnUntraced(function* () {
  const events = yield* EventV2.Service
  const published: Array<{
    revision?: number
    offset?: number
    text: string
    operation?: { readonly id: string }
  }> = []
  const fiber = yield* events
    .subscribe(SessionEvent.Compaction.Delta)
    .pipe(
      Stream.runForEach((event) =>
        Effect.sync(() => {
          published.push({
            revision: event.data.revision,
            offset: event.data.offset,
            text: event.data.text,
            operation: event.data.operation,
          })
        }),
      ),
      Effect.forkScoped,
    )
  yield* Effect.yieldNow
  return { published, fiber }
})

describe("manual V2 operation progress (plan 32 phase 4)", () => {
  it.effect("publishes the progress of the run with a revision and an offset", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      const { published, fiber } = yield* collectProgress()
      // The answer arrives in many pieces, so the run publishes more than one
      // update and the numbering of the updates is observable.
      responses = [chunkedSummaryTurn("PROGRESS_MARKER", 40)]

      yield* session.compact({ sessionID, operationID })
      yield* Fiber.interrupt(fiber)

      expect(published.length).toBeGreaterThan(1)
      // The revisions number the updates of one operation.
      expect(published.map((update) => update.revision)).toEqual(published.map((_, index) => index + 1))
      // The offset counts the characters the authority published.
      published.forEach((update, index) => {
        const characters = published.slice(0, index + 1).reduce((total, item) => total + item.text.length, 0)
        expect(update.offset).toBe(characters)
      })
      // The update carries the identity of the intent, so the line of the
      // operator and the line of the boundary are the same line.
      expect(published[0]!.operation?.id).toBe(operationID)
    }),
  )

  it.effect("bounds the frequency and the size of the progress updates", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      const { published, fiber } = yield* collectProgress()
      responses = [chunkedTurn(40, 500)]

      yield* session.compact({ sessionID, operationID })
      yield* Fiber.interrupt(fiber)

      // Forty pieces of the provider do not become forty updates.
      expect(published.length).toBeLessThan(40)
      expect(published.length).toBeGreaterThan(0)
      // No update carries more than the bound of one update.
      published.forEach((update) => expect(update.text.length).toBeLessThanOrEqual(4_000))
      // The published text is the whole text of the provider.
      const written = chunkedTurn(40, 500)
        .filter(LLMEvent.is.textDelta)
        .map((event) => event.text)
        .join("")
      expect(published.map((update) => update.text).join("")).toBe(written)
    }),
  )

  it.live("serves the live progress of a running compaction without writing it to disk", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      const gate = yield* Deferred.make<void>()
      const entered = yield* Deferred.make<void>()
      partial = { gate, entered, count: 3 }
      responses = [summaryTurn("PROGRESS_MARKER")]

      const fiber = yield* Effect.forkChild(session.compact({ sessionID, operationID }))
      yield* Deferred.await(entered)

      // The receipt of a running operation carries the progress the
      // authority still holds.
      const running = yield* Effect.gen(function* () {
        for (let attempt = 0; attempt < 100; attempt++) {
          const record = yield* session.operation({ sessionID, operationID })
          if (record?.progress) return record
          yield* Effect.sleep("20 millis")
        }
        return yield* session.operation({ sessionID, operationID })
      })
      expect(running?.state).toBe("running")
      expect(running?.progress?.revision).toBe(1)
      expect(running?.progress?.offset).toBe(running?.progress?.text.length)
      expect(running?.progress?.text).toContain("PROGRESS_MARKER")

      Deferred.doneUnsafe(gate, Effect.void)
      partial = undefined
      yield* Fiber.join(fiber)

      // The finished operation keeps no progress.
      const completed = yield* session.operation({ sessionID, operationID })
      expect(completed?.state).toBe("completed")
      expect(completed?.progress).toBeUndefined()
      // The progress never reaches the database.
      expect(yield* receipts()).toHaveLength(1)
    }),
  )
})

describe("manual V2 operation (plan 32 phase 5)", () => {
  it.effect("refuses a second intent while the first one runs and records the cause", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const first = SessionOperation.ID.create()
      const second = SessionOperation.ID.create()
      responses = [summaryTurn("OPERATION_MARKER")]
      const gate = yield* Deferred.make<void>()
      const entered = yield* Deferred.make<void>()
      hold = { gate, entered }

      const fiber = yield* Effect.forkChild(session.compact({ sessionID, operationID: first }))
      yield* Deferred.await(entered)

      // The second intent finds the session owned and is refused with its cause.
      expect(yield* refusal(session.compact({ sessionID, operationID: second }))).toBe("busy")

      Deferred.doneUnsafe(gate, Effect.void)
      hold = undefined
      yield* Fiber.join(fiber)

      const rows = yield* receipts()
      expect(rows).toHaveLength(2)
      expect(rows.find((row) => row.id === second)?.state).toBe("failed")
      expect(rows.find((row) => row.id === second)?.cause).toBe("busy")
      expect(rows.find((row) => row.id === first)?.state).toBe("completed")
      // The refused intent reached no provider and published no boundary.
      expect(requests).toHaveLength(1)
      expect(yield* boundaries(sessionID)).toHaveLength(1)
    }),
  )

  it.effect("keeps the result of the summary when the drain that follows fails", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const operationID = SessionOperation.ID.create()
      responses = [
        summaryTurn("OPERATION_MARKER"),
        [LLMEvent.providerError({ message: "the turn failed", classification: "context-overflow" })],
      ]

      yield* session.compact({ sessionID, operationID })
      expect((yield* session.operation({ sessionID, operationID }))?.state).toBe("completed")

      // The turn that follows the compaction fails at the provider.
      yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "AFTER_MARKER" }), resume: false })
      yield* session.resume(sessionID).pipe(Effect.ignore)

      // The summary kept its own result, with its boundary.
      expect((yield* session.operation({ sessionID, operationID }))?.state).toBe("completed")
      expect(yield* boundaries(sessionID)).toHaveLength(1)
      expect(requests.length).toBeGreaterThan(1)
    }),
  )
})
