import { describe, expect } from "bun:test"
import { LLMClient, LLMEvent, Model, type LLMClientShape, type LLMRequest } from "@opencode-ai/llm"
import * as OpenAIChat from "@opencode-ai/llm/protocols/openai-chat"
import { AgentV2 } from "@opencode-ai/core/agent"
import { Config } from "@opencode-ai/core/config"
import { ConfigCompaction } from "@opencode-ai/core/config/compaction"
import { Database } from "@opencode-ai/core/database/database"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNodePlatform } from "@opencode-ai/core/effect/app-node-platform"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { EventV2 } from "@opencode-ai/core/event"
import { EventTable } from "@opencode-ai/core/event/sql"
import { Location } from "@opencode-ai/core/location"
import { Project } from "@opencode-ai/core/project"
import { ProjectTable } from "@opencode-ai/core/project/sql"
import { ReferenceGuidance } from "@opencode-ai/core/reference/guidance"
import { AbsolutePath } from "@opencode-ai/core/schema"
import { SessionV2 } from "@opencode-ai/core/session"
import { SessionCompaction } from "@opencode-ai/core/session/compaction"
import { SessionEvent } from "@opencode-ai/core/session/event"
import { SessionExecution } from "@opencode-ai/core/session/execution"
import { Prompt } from "@opencode-ai/core/session/prompt"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { SessionRunCoordinator } from "@opencode-ai/core/session/run-coordinator"
import { SessionRunner } from "@opencode-ai/core/session/runner"
import * as SessionRunnerLLM from "@opencode-ai/core/session/runner/llm"
import { SessionRunnerModel } from "@opencode-ai/core/session/runner/model"
import { SessionStore } from "@opencode-ai/core/session/store"
import { SessionTable } from "@opencode-ai/core/session/sql"
import { SkillGuidance } from "@opencode-ai/core/skill/guidance"
import { Snapshot } from "@opencode-ai/core/snapshot"
import { SystemContext } from "@opencode-ai/core/system-context"
import { ToolRegistry } from "@opencode-ai/core/tool/registry"
import { Effect, Layer, Stream } from "effect"
import { eq } from "drizzle-orm"
import { testEffect } from "./lib/effect"

/**
 * Issue 0052: the V2 runner reserves the catalog OUTPUT limit for compaction,
 * so a model that declares the same limit for context and output (500k/500k,
 * as the xAI catalog does for Grok) gets an input budget of zero and any
 * non-empty request triggers a compaction.
 *
 * The trigger computes `context - max(output, buffer)`. With both limits at
 * 500k that is zero, so the budget no longer protects the context window.
 *
 * The tests below assert the intended behavior: the first provider call is the
 * normal turn and no compaction runs below the effective budget. They are
 * marked `failing` because the defect is still present, so the body throws
 * today and the marker has to be removed once the fix lands.
 */

const requests: LLMRequest[] = []
let responses: LLMEvent[][] = []

const client = Layer.succeed(
  LLMClient.Service,
  LLMClient.Service.of({
    prepare: () => Effect.die("unused"),
    stream: ((request: LLMRequest) => {
      requests.push(request)
      return Stream.fromIterable(responses.shift() ?? [])
    }) as unknown as LLMClientShape["stream"],
    generate: () => Effect.die("unused"),
  }),
)

/** The catalog shape of xAI Grok 4.7: 500k context and 500k output. */
const zeroBudgetModel = Model.make({
  id: "zero-budget",
  provider: "fake",
  route: OpenAIChat.route.with({ limits: { context: 500_000, output: 500_000 } }),
})

/** A model whose output limit leaves a meaningful input budget. */
const saneModel = Model.make({
  id: "sane",
  provider: "fake",
  route: OpenAIChat.route.with({ limits: { context: 20_000, output: 1_000 } }),
})

let currentModel = saneModel
const models = SessionRunnerModel.layerWith(() => Effect.succeed(currentModel))

/**
 * The compaction settings each test runs with.
 *
 * The buffer is 3k because the default 20k buffer would also zero the
 * budget of the 20k control model, and the control then would no longer
 * prove that the trigger threshold works.
 *
 * The keep window decides which history is summarized, not whether a
 * compaction runs. The short-prompt cases keep zero tokens so that every
 * projected message is eligible for the summary window and the trigger
 * threshold is the only thing that can prevent a compaction. The large
 * history case keeps the production window of 8k tokens.
 */
let compactionSettings = { buffer: 3_000, keep: 0 }
const config = Layer.succeed(
  Config.Service,
  Config.Service.of({
    entries: () =>
      Effect.succeed([
        new Config.Document({
          type: "document",
          info: new Config.Info({
            compaction: new ConfigCompaction.Info({
              buffer: compactionSettings.buffer,
              keep: new ConfigCompaction.Keep({ tokens: compactionSettings.keep }),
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
  [Config.node, config],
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
      resume: coordinator.run,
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
      [Config.node, config],
    ],
  ),
)

const sessionID = SessionV2.ID.make("ses_compaction_budget_0052")

const textTurn = (id: string, text: string): LLMEvent[] => [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.textStart({ id }),
  LLMEvent.textDelta({ id, text }),
  LLMEvent.textEnd({ id }),
  LLMEvent.stepFinish({ index: 0, reason: "stop" }),
  LLMEvent.finish({ reason: "stop" }),
]

const userTexts = (request: LLMRequest) =>
  request.messages.flatMap((message) =>
    message.role === "user"
      ? message.content.flatMap((content) => (content.type === "text" ? [content.text] : []))
      : [],
  )

/** Automatic compaction attempts recorded as durable session events. */
const compactionStartedCount = () =>
  Database.Service.use(({ db }) =>
    db
      .select({ type: EventTable.type })
      .from(EventTable)
      .where(eq(EventTable.type, EventV2.versionedType(SessionEvent.Compaction.Started.type, 1)))
      .all()
      .pipe(
        Effect.orDie,
        Effect.map((rows) => rows.length),
      ),
  )

/** The estimated tokens of a provider request, as the runner sizes it. */
const estimate = (request: LLMRequest) =>
  SessionCompaction.estimateRequest({
    system: request.system,
    messages: request.messages,
    tools: request.tools,
  })

const setup = Effect.gen(function* () {
  const { db } = yield* Database.Service
  requests.length = 0
  responses = []
  currentModel = saneModel
  compactionSettings = { buffer: 3_000, keep: 0 }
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
      slug: sessionID,
      directory: "/project",
      title: "test",
      version: "test",
    })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
})

describe("SessionRunnerLLM compaction budget (issue 0052)", () => {
  it.effect.failing(
    "keeps the first provider call as the normal turn when the catalog output limit equals the context limit",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = zeroBudgetModel
        responses = [
          textTurn("text-summary", "## Objective\n- Preserve the task"),
          textTurn("text-turn", "Answer"),
        ]
        requests.length = 0

        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Short question" }), resume: false })
        yield* session.resume(sessionID)

        // The request is a single line, far below the 500k context limit, so the
        // first provider call must be the normal turn and no compaction may run.
        expect(requests).toHaveLength(1)
        expect(userTexts(requests[0]!)).toEqual(["Short question"])
        expect(yield* compactionStartedCount()).toBe(0)
        expect((yield* session.context(sessionID)).some((message) => message.type === "compaction")).toBe(false)
      }),
  )

  it.effect.failing(
    "does not compact a history estimated above 50k tokens under a 500k context limit",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = zeroBudgetModel
        compactionSettings = { buffer: 3_000, keep: 8_000 }
        responses = [
          textTurn("text-summary", "## Objective\n- Preserve the task"),
          textTurn("text-turn", "Answer"),
        ]
        requests.length = 0

        // ~220k characters is ~55k estimated tokens: above the 50k sample the
        // plan asks for, and still a tenth of the declared context limit.
        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "x".repeat(220_000) }), resume: false })
        yield* session.resume(sessionID)

        expect(requests).toHaveLength(1)
        const estimated = estimate(requests[0]!)
        expect(estimated).toBeGreaterThan(50_000)
        expect(estimated).toBeLessThan(60_000)
        expect(yield* compactionStartedCount()).toBe(0)
        expect((yield* session.context(sessionID)).some((message) => message.type === "compaction")).toBe(false)
      }),
  )

  it.effect(
    "keeps the first provider call as the normal turn when the model declares a meaningful output budget",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = saneModel
        responses = [textTurn("text-turn", "Answer")]
        requests.length = 0

        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Short question" }), resume: false })
        yield* session.resume(sessionID)

        // The same request as the failing case above, with a model whose output
        // limit leaves a real budget: the trigger stays closed.
        expect(requests).toHaveLength(1)
        expect(userTexts(requests[0]!)).toEqual(["Short question"])
        expect(estimate(requests[0]!)).toBeLessThan(1_000)
        expect(yield* compactionStartedCount()).toBe(0)
        expect((yield* session.context(sessionID)).some((message) => message.type === "compaction")).toBe(false)
      }),
  )
})
