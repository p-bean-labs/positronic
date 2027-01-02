import { describe, expect } from "bun:test"
import { InvalidProviderOutputReason, LLMError, LLMEvent, Message, Model, type LLMRequest } from "@opencode-ai/llm"
import * as OpenAIChat from "@opencode-ai/llm/protocols/openai-chat"
import { Database } from "@opencode-ai/core/database/database"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { EventV2 } from "@opencode-ai/core/event"
import { Project } from "@opencode-ai/core/project"
import { ProjectTable } from "@opencode-ai/core/project/sql"
import { AbsolutePath } from "@opencode-ai/core/schema"
import { SessionCompaction } from "@opencode-ai/core/session/compaction"
import { SessionHistory } from "@opencode-ai/core/session/history"
import { SessionMessage } from "@opencode-ai/core/session/message"
import { SessionMessageTable, SessionTable } from "@opencode-ai/core/session/sql"
import { SessionSchema } from "@opencode-ai/core/session/schema"
import { SessionRunnerContext } from "@opencode-ai/core/session/runner/context"
import { Token } from "@opencode-ai/core/util/token"
import { eq } from "drizzle-orm"
import { Effect, Stream } from "effect"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Database.node]), []))
const sessionID = SessionSchema.ID.make("ses_compaction_validation_0032")
const model = Model.make({
  id: "fake-model",
  provider: "fake",
  route: OpenAIChat.route.with({ limits: { context: 200_000, output: 4_096 } }),
})

/** A summary that carries none of the template sections. */
const OUTSIDE_TEMPLATE = "Continue the migration and preserve the receipt ID."

/** A summary that follows the template the summarizer asks for. */
const VALID_SUMMARY = `## Objective
- Keep the manual compaction window honest

## Important Details
- (none)

## Work State
### Completed
- (none)

### Active
- Keep the window honest

### Blocked
- (none)

## Next Move
1. (none)

## Relevant Files
- (none)`

const PRIOR_SUMMARY = "PLAN32-PRIOR-SUMMARY"
const PRIOR_RECENT = "PLAN32-PRIOR-RECENT"
const HEAD = "PLAN32-HEAD"
const TAIL = "PLAN32-TAIL"

/** The head has to exceed the keep budget so the tail stays in the window. */
const HEAD_FILLER = "h".repeat(40_000)

type Seeded = { readonly seq: number; readonly type: SessionMessage.Type; readonly text?: string }

const seed = Effect.fnUntraced(function* (messages: readonly Seeded[]) {
  const { db } = yield* Database.Service
  yield* db
    .insert(ProjectTable)
    .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  // The seeded window is removed first, so the seed runs again with the
  // window of the case at hand.
  yield* db
    .delete(SessionMessageTable)
    .where(eq(SessionMessageTable.session_id, sessionID))
    .run()
    .pipe(Effect.orDie)
  yield* db
    .insert(SessionTable)
    .values({
      id: sessionID,
      project_id: Project.ID.global,
      slug: "compaction-validation-0032",
      directory: "/project",
      title: "Compaction validation",
      version: "test",
    })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  for (const message of messages) {
    const data =
      message.type === "compaction"
        ? { reason: "manual", summary: PRIOR_SUMMARY, recent: PRIOR_RECENT, time: { created: message.seq * 1000 } }
        : { text: message.text ?? `message ${message.seq}`, time: { created: message.seq * 1000 } }
    yield* db
      .insert(SessionMessageTable)
      .values({
        id: SessionMessage.ID.make(`msg_${String(message.seq).padStart(6, "0")}`),
        session_id: sessionID,
        type: message.type,
        seq: message.seq,
        data: data as never,
      })
      .run()
      .pipe(Effect.orDie)
  }
})

/** The events the summarizer published, in order. */
const published: { readonly type: string; readonly data: unknown }[] = []

const events = EventV2.Service.of({
  publish: (definition, data) =>
    Effect.sync(() => {
      const event = { id: EventV2.ID.create(), type: definition.type, data } as EventV2.Payload<typeof definition>
      published.push({ type: definition.type, data })
      return event
    }),
  subscribe: () => Stream.empty,
  all: () => Stream.empty,
  durable: () => Stream.empty,
  listen: () => Effect.succeed(Effect.void),
  project: () => Effect.void,
  replay: () => Effect.void,
  replayAll: () => Effect.succeed(undefined),
  remove: () => Effect.void,
  claim: () => Effect.void,
})

/** The provider requests the summarizer sent. */
const requests: LLMRequest[] = []

let reply: LLMEvent[] = []

const llm = {
  stream: (request: LLMRequest) => {
    requests.push(request)
    return Stream.fromIterable(reply)
  },
}

const promptText = (request: LLMRequest | undefined) =>
  request?.messages.flatMap((message) =>
    message.role === "user"
      ? message.content.flatMap((content) => (content.type === "text" ? [content.text] : []))
      : [],
  )[0] ?? ""

const providerText = (messages: readonly Message[]) =>
  messages
    .flatMap((message) => message.content)
    .flatMap((content) => (content.type === "text" ? [content.text] : []))
    .join("\n")

const textReply = (text: string) => [
  LLMEvent.textStart({ id: "prt_summary" }),
  LLMEvent.textDelta({ id: "prt_summary", text }),
  LLMEvent.textEnd({ id: "prt_summary" }),
  LLMEvent.finish({ reason: "stop" }),
]

/** A provider answer that ends with the given reason. */
const replyWith = (text: string, reason: "stop" | "unknown" | "length" | "content-filter" | "tool-calls" | "error") => [
  LLMEvent.textStart({ id: "prt_summary" }),
  LLMEvent.textDelta({ id: "prt_summary", text }),
  LLMEvent.textEnd({ id: "prt_summary" }),
  LLMEvent.finish({ reason }),
]

/** A provider answer whose stream ends without the terminal event. */
const replyWithoutFinish = (text: string) => [
  LLMEvent.textStart({ id: "prt_summary" }),
  LLMEvent.textDelta({ id: "prt_summary", text }),
  LLMEvent.textEnd({ id: "prt_summary" }),
]

const run = Effect.fnUntraced(function* (input: {
  readonly owns?: Effect.Effect<boolean>
  readonly model?: Model
  readonly streamError?: LLMError
}) {
  const { db } = yield* Database.Service
  published.length = 0
  requests.length = 0
  const reader = yield* SessionHistory.openReader(db, sessionID, 0)
  const terminal = input.streamError ? Stream.fail(input.streamError) : Stream.empty
  return yield* SessionCompaction.make({
    events,
    llm: { stream: (request) => llm.stream(request).pipe(Stream.concat(terminal)) },
    config: [],
    db,
  }).compactManual({
    sessionID,
    model: input.model ?? model,
    reader,
    http: undefined,
    output: 4_096,
    estimated: 0,
    ...(input.owns ? { owns: input.owns } : {}),
  })
})

/** The automatic trigger and the overflow recovery share the same summarizer. */
const runAutomatic = Effect.fnUntraced(function* (input: {
  readonly path: "auto" | "overflow"
  readonly estimated: number
}) {
  const { db } = yield* Database.Service
  published.length = 0
  requests.length = 0
  const reader = yield* SessionHistory.openReader(db, sessionID, 0)
  const compaction = SessionCompaction.make({ events, llm, config: [], db })
  const call = {
    sessionID,
    model,
    reader,
    http: undefined,
    output: 4_096,
    estimated: input.estimated,
  }
  if (input.path === "auto") return yield* compaction.compactIfNeeded(call)
  return yield* compaction.compactAfterOverflow(call)
})

/** The boundaries the projected history holds. */
const boundaries = Effect.fnUntraced(function* () {
  const { db } = yield* Database.Service
  const reader = yield* SessionHistory.openReader(db, sessionID, 0)
  const rows: SessionHistory.Entry[] = []
  yield* SessionHistory.forEachEntryPage(db, reader, SessionHistory.PageSize, (page) =>
    Effect.sync(() => {
      rows.push(...page)
    }),
  )
  return rows.flatMap((entry) => (entry.message.type === "compaction" ? [entry.message] : []))
})

/** The provider messages the next turn would carry. */
const nextTurn = Effect.fnUntraced(function* () {
  const { db } = yield* Database.Service
  const reader = yield* SessionHistory.openReader(db, sessionID, 0)
  const context = yield* SessionRunnerContext.build(db, reader, model, SessionHistory.PageSize)
  return providerText(context.messages)
})

const ended = () => published.filter((event) => event.type === "session.next.compaction.ended")

describe("manual V2 summary validation", () => {
  it.effect("publishes completed prose verbatim", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = [
        LLMEvent.reasoningDelta({ id: "prt_hidden", text: "Private reasoning is separate." }),
        ...textReply(OUTSIDE_TEMPLATE),
      ]

      const outcome = yield* run({})

      expect(outcome).toBe("compacted")
      expect(ended()).toHaveLength(1)
      expect(ended()[0]?.data).toMatchObject({ text: OUTSIDE_TEMPLATE })
      expect(published.filter((event) => event.type.endsWith(".delta")).map((event) => event.data)).toEqual([
        expect.objectContaining({ text: OUTSIDE_TEMPLATE }),
      ])
    }),
  )

  it.effect("refuses a summary the provider truncated", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = replyWith(VALID_SUMMARY, "length")

      const outcome = yield* run({})

      expect(outcome).toMatchObject({ cause: "failed", detail: "truncated", draft: VALID_SUMMARY })
      expect(ended()).toHaveLength(0)
    }),
  )

  it.effect("discards a truncated draft after ownership is lost", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = replyWith(VALID_SUMMARY, "length")
      expect(yield* run({ owns: Effect.succeed(false) })).toBe("lost")
      expect(ended()).toHaveLength(0)
    }),
  )

  it.effect("refuses a summary whose stream lost the terminal event", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = replyWithoutFinish(VALID_SUMMARY)

      const outcome = yield* run({})

      expect(outcome).toEqual({ cause: "failed", detail: "incomplete" })
      expect(ended()).toHaveLength(0)
    }),
  )

  it.effect("accepts a summary whose terminal reason the protocol could not map", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = replyWith(VALID_SUMMARY, "unknown")

      const outcome = yield* run({})

      expect(outcome).toBe("compacted")
      expect(ended()).toHaveLength(1)
    }),
  )

  it.effect("accepts a summary that follows the template and publishes the boundary", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = textReply(VALID_SUMMARY)

      const outcome = yield* run({})

      expect(outcome).toBe("compacted")
      expect(ended()).toHaveLength(1)
      expect(ended()[0]!.data).toMatchObject({ reason: "manual", text: VALID_SUMMARY })
    }),
  )

  it.effect("keeps the previous summary and the boundary when the attempt fails", () =>
    Effect.gen(function* () {
      yield* seed([
        { seq: 1, type: "compaction" },
        { seq: 2, type: "user", text: `${HEAD} request` },
      ])
      reply = textReply("# Work State\n- (none)")

      const outcome = yield* run({})

      expect(outcome).toEqual({ cause: "invalid", detail: "unusable-summary" })
      expect(ended()).toHaveLength(0)
      const kept = yield* boundaries()
      expect(kept).toHaveLength(1)
      expect(kept[0]!.summary).toBe(PRIOR_SUMMARY)
      const window = yield* nextTurn()
      expect(window).toContain(PRIOR_SUMMARY)
      expect(window).not.toContain(OUTSIDE_TEMPLATE)
    }),
  )

  it.effect("keeps the previous summary and the retained tail out of the summarized head", () =>
    Effect.gen(function* () {
      yield* seed([
        { seq: 1, type: "compaction" },
        { seq: 2, type: "user", text: `${HEAD} ${HEAD_FILLER}` },
        { seq: 3, type: "user", text: `${TAIL} request` },
      ])
      reply = textReply(VALID_SUMMARY)

      const complete = SessionCompaction.buildPrompt({
        previousSummary: PRIOR_SUMMARY,
        manual: true,
        context: [PRIOR_RECENT, `[User]: ${HEAD} ${HEAD_FILLER}`],
      })
      const context = Token.estimate(complete) + 4_096
      expect(
        yield* run({ model: OpenAIChat.route.with({ limits: { context: context - 1 } }).model({ id: "tight" }) }),
      ).toEqual({ cause: "unavailable", detail: "insufficient-budget" })
      expect(requests).toHaveLength(0)
      expect(published).toHaveLength(0)
      const outcome = yield* run({ model: OpenAIChat.route.with({ limits: { context } }).model({ id: "exact" }) })

      expect(outcome).toBe("compacted")
      const prompt = promptText(requests[0])
      expect(prompt).toBe(complete)
      expect(requests[0]!.generation?.maxTokens).toBe(4_096)
      expect(prompt).toContain(PRIOR_SUMMARY)
      expect(prompt).toContain(PRIOR_RECENT)
      expect(prompt).toContain(HEAD)
      expect(prompt).not.toContain(TAIL)
      expect(ended()[0]!.data).toMatchObject({ reason: "manual", recent: `[User]: ${TAIL} request` })
    }),
  )

  it.effect("fails without a boundary when the provider reports an error", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = [...replyWith(VALID_SUMMARY, "length"), LLMEvent.providerError({ message: "provider refused" })]

      const outcome = yield* run({})

      expect(outcome).toBe("failed")
      expect(ended()).toHaveLength(0)
    }),
  )

  for (const scenario of [
    { detail: "truncated", events: replyWith("", "length") },
    {
      detail: "incomplete",
      events: [...replyWithoutFinish(VALID_SUMMARY), LLMEvent.finish({ reason: "stop", incomplete: true })],
    },
    {
      detail: "content-filter",
      events: [...replyWith(VALID_SUMMARY, "content-filter"), LLMEvent.finish({ reason: "length" })],
    },
    {
      detail: "tool-calls",
      events: [LLMEvent.toolInputStart({ id: "call_1", name: "search" }), ...textReply(VALID_SUMMARY)],
    },
  ] as const) {
    it.effect(`refuses ${scenario.detail} before evaluating the text`, () =>
      Effect.gen(function* () {
        yield* seed([
          { seq: 1, type: "compaction" },
          { seq: 2, type: "user", text: HEAD },
        ])
        reply = [...scenario.events]

        expect(yield* run({})).toMatchObject({ cause: "failed", detail: scenario.detail })
        expect(ended()).toHaveLength(0)
        expect((yield* boundaries()).map((boundary) => boundary.summary)).toEqual([PRIOR_SUMMARY])
      }),
    )
  }

  it.effect("distinguishes a dropped response body from a decode failure", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: HEAD }])
      reply = replyWithoutFinish(VALID_SUMMARY)
      const reason = new InvalidProviderOutputReason({ message: "Fixture stream failure" })

      expect(yield* run({ streamError: new LLMError({ module: "fixture", method: "stream", reason }) })).toBe("failed")
      expect(
        yield* run({
          streamError: new LLMError({ module: "fixture", method: "stream", reason, streamReadFailure: true }),
        }),
      ).toEqual({ cause: "failed", detail: "incomplete" })
      expect(ended()).toHaveLength(0)
    }),
  )

  it.effect("fails without a boundary when the summary is blank", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = textReply("   ")

      const outcome = yield* run({})

      expect(outcome).toEqual({ cause: "invalid", detail: "unusable-summary" })
      expect(ended()).toHaveLength(0)
    }),
  )

  it.effect("loses the ownership without publishing a boundary", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = textReply(VALID_SUMMARY)

      const outcome = yield* run({ owns: Effect.succeed(false) })

      expect(outcome).toBe("lost")
      expect(ended()).toHaveLength(0)
    }),
  )

  it.effect("refuses a session without eligible material without calling the provider", () =>
    Effect.gen(function* () {
      yield* seed([])

      const outcome = yield* run({})

      expect(outcome).toBe("empty")
      expect(requests).toHaveLength(0)
      expect(ended()).toHaveLength(0)
    }),
  )

  it.effect("keeps the automatic trigger publishing the summary it receives", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} ${HEAD_FILLER}` }])
      reply = textReply(OUTSIDE_TEMPLATE)

      const compacted = yield* runAutomatic({ path: "auto", estimated: 190_000 })

      expect(compacted).toBe(true)
      expect(ended()).toHaveLength(1)
    }),
  )

  it.effect("keeps the overflow recovery publishing the summary it receives", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} ${HEAD_FILLER}` }])
      reply = replyWith(VALID_SUMMARY, "length")

      const compacted = yield* runAutomatic({ path: "overflow", estimated: 0 })

      expect(compacted).toBe(true)
      expect(ended()).toHaveLength(1)
    }),
  )
})
