import { describe, expect } from "bun:test"
import { LLMEvent, Model, type LLMRequest } from "@opencode-ai/llm"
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
import { Effect, Stream } from "effect"
import { testEffect } from "./lib/effect"

/**
 * Plan 32, phase 0.
 *
 * The manual V2 summarizer accepts any non-empty provider output. A summary
 * that does not follow the template reaches `Compaction.Ended` and becomes the
 * boundary the next turn consumes, so the transcript loses its history behind
 * a summary that carries no work state.
 *
 * The regression asserts the behavior the defect breaks and is marked
 * `failing`, so it passes while the defect exists and asks for the marker to
 * be removed once the validation lands. The controls record the guarantees
 * that already hold.
 */

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Database.node]), []))
const sessionID = SessionSchema.ID.make("ses_compaction_validation_0032")
const model = Model.make({
  id: "fake-model",
  provider: "fake",
  route: OpenAIChat.route.with({ limits: { context: 200_000, output: 4_096 } }),
})

/** A summary that carries none of the template sections. */
const OUTSIDE_TEMPLATE = "the summary skipped the whole template"

/** A summary that follows the template the summarizer asks for. */
const VALID_SUMMARY = `## Objective
- Keep the manual compaction window honest

## Important Details
- (none)

## Work State
### Completed
- (none)

### Active
- (none)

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

const textReply = (text: string) => [
  LLMEvent.textStart({ id: "prt_summary" }),
  LLMEvent.textDelta({ id: "prt_summary", text }),
  LLMEvent.textEnd({ id: "prt_summary" }),
  LLMEvent.finish({ reason: "stop" }),
]

const run = Effect.fnUntraced(function* (input: { readonly owns?: Effect.Effect<boolean> }) {
  const { db } = yield* Database.Service
  published.length = 0
  requests.length = 0
  const reader = yield* SessionHistory.openReader(db, sessionID, 0)
  return yield* SessionCompaction.make({ events, llm, config: [], db }).compactManual({
    sessionID,
    model,
    reader,
    http: undefined,
    output: 4_096,
    estimated: 0,
    ...(input.owns ? { owns: input.owns } : {}),
  })
})

const ended = () => published.filter((event) => event.type === "session.next.compaction.ended")

describe("manual V2 summary validation (plan 32 phase 0)", () => {
  it.effect.failing("refuses a summary that does not follow the template", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = textReply(OUTSIDE_TEMPLATE)

      const outcome = yield* run({})

      expect(OUTSIDE_TEMPLATE.length).toBe(38)
      expect(outcome).not.toBe("compacted")
      expect(ended()).toHaveLength(0)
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

  it.effect("keeps the previous summary and the retained tail out of the summarized head", () =>
    Effect.gen(function* () {
      yield* seed([
        { seq: 1, type: "compaction" },
        { seq: 2, type: "user", text: `${HEAD} ${HEAD_FILLER}` },
        { seq: 3, type: "user", text: `${TAIL} request` },
      ])
      reply = textReply(VALID_SUMMARY)

      const outcome = yield* run({})

      expect(outcome).toBe("compacted")
      const prompt = promptText(requests[0])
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
      reply = [LLMEvent.providerError({ message: "provider refused" })]

      const outcome = yield* run({})

      expect(outcome).toBe("failed")
      expect(ended()).toHaveLength(0)
    }),
  )

  it.effect("fails without a boundary when the summary is blank", () =>
    Effect.gen(function* () {
      yield* seed([{ seq: 1, type: "user", text: `${HEAD} request` }])
      reply = textReply("   ")

      const outcome = yield* run({})

      expect(outcome).toBe("failed")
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
})