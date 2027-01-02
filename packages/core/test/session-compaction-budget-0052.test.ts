import { describe, expect, test } from "bun:test"
import { LLM, LLMClient, LLMEvent, Message, Model, type LLMClientShape, type LLMRequest } from "@opencode-ai/llm"
import * as AnthropicMessages from "@opencode-ai/llm/protocols/anthropic-messages"
import * as OpenAIChat from "@opencode-ai/llm/protocols/openai-chat"
import { OpenAICompatibleChat } from "@opencode-ai/llm/protocols/openai-compatible-chat"
import * as OpenAIResponses from "@opencode-ai/llm/protocols/openai-responses"
import { RequestExecutor } from "@opencode-ai/llm/route"
import { AgentV2 } from "@opencode-ai/core/agent"
import { Config } from "@opencode-ai/core/config"
import { ConfigCompaction } from "@opencode-ai/core/config/compaction"
import { Credential } from "@opencode-ai/core/credential"
import { Database } from "@opencode-ai/core/database/database"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNodePlatform } from "@opencode-ai/core/effect/app-node-platform"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { EventV2 } from "@opencode-ai/core/event"
import { EventTable } from "@opencode-ai/core/event/sql"
import { Location } from "@opencode-ai/core/location"
import { ModelV2 } from "@opencode-ai/core/model"
import { Project, ProjectV2 } from "@opencode-ai/core/project"
import { ProjectTable } from "@opencode-ai/core/project/sql"
import { ProviderV2 } from "@opencode-ai/core/provider"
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
import { route as chatgptRoute } from "@opencode-ai/core/session/runner/openai-chatgpt"
import { SessionStore } from "@opencode-ai/core/session/store"
import { SessionTable } from "@opencode-ai/core/session/sql"
import { SkillGuidance } from "@opencode-ai/core/skill/guidance"
import { Snapshot } from "@opencode-ai/core/snapshot"
import { SystemContext } from "@opencode-ai/core/system-context"
import { ToolRegistry } from "@opencode-ai/core/tool/registry"
import { Token } from "@opencode-ai/core/util/token"
import { DateTime, Deferred, Effect, Fiber, Layer, Stream } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/unstable/http"
import { eq } from "drizzle-orm"
import { testEffect } from "./lib/effect"

/**
 * Issue 0052: the V2 runner reserved the catalog OUTPUT limit for compaction,
 * so a model that declares the same limit for context and output (500k/500k,
 * as the xAI catalog does for Grok) got an input budget of zero and any
 * non-empty request triggered a compaction.
 *
 * The trigger now reserves the effective output of the turn — the existing
 * override when one reaches this path, the runner default of 32k otherwise,
 * capped by the valid model metadata and by the applicable window — and the
 * same value is serialized on the request body.
 */

const requests: LLMRequest[] = []
let responses: LLMEvent[][] = []
let hold: Deferred.Deferred<void> | undefined

const client = Layer.succeed(
  LLMClient.Service,
  LLMClient.Service.of({
    prepare: () => Effect.die("unused"),
    stream: ((request: LLMRequest) => {
      requests.push(request)
      const events = responses.shift() ?? []
      const gate = hold
      if (!gate) return Stream.fromIterable(events)
      return Stream.fromEffect(Deferred.await(gate)).pipe(Stream.flatMap(() => Stream.fromIterable(events)))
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

/** A catalog entry without an output limit: the runner default applies, capped by the window. */
const windowOnlyModel = Model.make({
  id: "window-only",
  provider: "fake",
  route: OpenAIChat.route.with({ limits: { context: 20_000 } }),
})

let currentModel = saneModel
const models = SessionRunnerModel.layerWith(() => Effect.succeed(currentModel))

/**
 * Compaction settings of one test.
 *
 * The runner reads the configuration entries once, when its layer is built, so
 * every case builds its own layer instead of mutating a shared value.
 *
 * The buffer is 3k because the default 20k buffer would also zero the budget of
 * the 20k control model, and the control then would no longer prove that the
 * trigger threshold works. The keep window decides which history is summarized,
 * not whether a compaction runs.
 */
type CompactionSettings = { readonly auto: boolean; readonly buffer: number; readonly keep: number }

const configLayer = (settings: CompactionSettings) =>
  Layer.succeed(
    Config.Service,
    Config.Service.of({
      entries: () =>
        Effect.succeed([
          new Config.Document({
            type: "document",
            info: new Config.Info({
              compaction: new ConfigCompaction.Info({
                auto: settings.auto,
                buffer: settings.buffer,
                keep: new ConfigCompaction.Keep({ tokens: settings.keep }),
              }),
            }),
          }),
        ]),
    }),
  )

const skillGuidance = Layer.mock(SkillGuidance.Service, { load: () => Effect.succeed(SystemContext.empty) })
const referenceGuidance = Layer.mock(ReferenceGuidance.Service, { load: () => Effect.succeed(SystemContext.empty) })

const withCompaction = (settings: CompactionSettings) => {
  const runnerLayer = AppNodeBuilder.build(SessionRunnerLLM.node, [
    [Snapshot.node, Snapshot.noopLayer],
    [LayerNodePlatform.llmClient, client],
    [SessionRunnerModel.node, models],
    [Location.node, Location.boundNode({ directory: AbsolutePath.make("/project") })],
    [SkillGuidance.node, skillGuidance],
    [ReferenceGuidance.node, referenceGuidance],
    [Config.node, configLayer(settings)],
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
  return testEffect(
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
        [Config.node, configLayer(settings)],
      ],
    ),
  )
}

const sessionID = SessionV2.ID.make("ses_compaction_budget_0052")

const textTurn = (id: string, text: string): LLMEvent[] => [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.textStart({ id }),
  LLMEvent.textDelta({ id, text }),
  LLMEvent.textEnd({ id }),
  LLMEvent.stepFinish({ index: 0, reason: "stop" }),
  LLMEvent.finish({ reason: "stop" }),
]

/** A provider summary that follows the template the manual path validates. */
const summaryTurn = (id: string, marker: string, detail = marker): LLMEvent[] =>
  textTurn(
    id,
    [
      "## Objective",
      `- Continue the work recorded by ${marker}`,
      "",
      "## Important Details",
      `- ${detail}`,
      "",
      "## Work State",
      "### Completed",
      `- ${marker}`,
      "",
      "### Active",
      "- (none)",
      "",
      "### Blocked",
      "- (none)",
      "",
      "## Next Move",
      "1. (none)",
      "",
      "## Relevant Files",
      "- (none)",
    ].join("\n"),
  )

const overflowTurn = (): LLMEvent[] => [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.providerError({ message: "prompt too long", classification: "context-overflow" }),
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
  hold = undefined
  currentModel = saneModel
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

/** Estimated threshold of the 500k/500k pair with the 3k buffer: 500k - max(32k, 3k). */
const THRESHOLD = 500_000 - SessionRunnerModel.DEFAULT_OUTPUT_TOKENS

/**
 * A window that crosses the threshold while keeping a real tail: the tail is
 * absorbed by the keep budget, the head stays outside it and is summarized.
 */
const headText = "HEAD_MARKER " + "h".repeat(60_000)
const tailText = "TAIL_MARKER " + "t".repeat(1_900_000)
const tailKeep = Token.estimate(tailText) + 1_000

describe("SessionRunnerLLM compaction budget (issue 0052)", () => {
  withCompaction({ auto: true, buffer: 3_000, keep: 0 }).effect(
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

  withCompaction({ auto: true, buffer: 3_000, keep: 8_000 }).effect(
    "does not compact a history estimated above 50k tokens under a 500k context limit",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = zeroBudgetModel
        responses = [
          textTurn("text-summary", "## Objective\n- Preserve the task"),
          textTurn("text-turn", "Answer"),
        ]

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

  withCompaction({ auto: true, buffer: 3_000, keep: 0 }).effect(
    "keeps the first provider call as the normal turn when the model declares a meaningful output budget",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = saneModel
        responses = [textTurn("text-turn", "Answer")]

        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Short question" }), resume: false })
        yield* session.resume(sessionID)

        // The same request as the case above, with a model whose output limit
        // leaves a real budget: the trigger stays closed.
        expect(requests).toHaveLength(1)
        expect(userTexts(requests[0]!)).toEqual(["Short question"])
        expect(estimate(requests[0]!)).toBeLessThan(1_000)
        expect(yield* compactionStartedCount()).toBe(0)
        expect((yield* session.context(sessionID)).some((message) => message.type === "compaction")).toBe(false)
      }),
  )

  withCompaction({ auto: true, buffer: 3_000, keep: 0 }).effect("sends the effective output on the turn request", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      currentModel = zeroBudgetModel
      responses = [textTurn("text-turn", "Answer")]

      yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Short question" }), resume: false })
      yield* session.resume(sessionID)

      // The 500k catalog output limit is neither reserved nor sent: the runner
      // default applies because no override reaches this path.
      expect(requests[0]!.generation?.maxTokens).toBe(SessionRunnerModel.DEFAULT_OUTPUT_TOKENS)
    }),
  )

  withCompaction({ auto: true, buffer: 3_000, keep: tailKeep }).effect(
    "compacts above the estimated threshold and rebuilds the turn with the summary and the tail",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = zeroBudgetModel
        responses = [
          textTurn("text-summary", "## Objective\n- Preserve the task"),
          textTurn("text-turn", "Answer"),
        ]

        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: headText }), resume: false })
        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: tailText }), resume: false })
        yield* session.resume(sessionID)

        expect(yield* compactionStartedCount()).toBe(1)
        expect(requests).toHaveLength(2)
        // The first call is the summarizer, and it keeps its own output limit.
        expect(userTexts(requests[0]!)[0]).toContain("<conversation>")
        expect(new Bun.CryptoHasher("sha256").update(userTexts(requests[0]!)[0]!).digest("hex")).toBe(
          "81c2cf984b0fed1eb3eabea7e95e82de3b792ac6e157eca91874d601e2b03bc6",
        )
        expect(requests[0]!.generation?.maxTokens).toBe(4_096)
        // The rebuilt turn carries the summary and the retained tail, not the summarized head.
        const rebuilt = userTexts(requests[1]!).join("\n")
        expect(rebuilt).toContain("<summary>")
        expect(rebuilt).toContain("TAIL_MARKER")
        expect(rebuilt).not.toContain("HEAD_MARKER")
        // The rebuilt window is still above the threshold, and the drain does not
        // start another estimated compaction: a cycle without progress.
        expect(estimate(requests[1]!)).toBeGreaterThan(THRESHOLD)
      }),
  )

  withCompaction({ auto: true, buffer: 3_000, keep: 0 }).effect(
    "suspends the estimated trigger when the reserve does not fit the window",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = windowOnlyModel
        responses = [
          textTurn("text-summary", "## Objective\n- Preserve the task"),
          textTurn("text-turn", "Answer"),
        ]

        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Short question" }), resume: false })
        yield* session.resume(sessionID)

        // No output limit is declared, so the runner default applies and is capped
        // by the 20k window: the reserve consumes the whole window and the
        // estimated trigger stays suspended for this combination.
        expect(requests).toHaveLength(1)
        expect(requests[0]!.generation?.maxTokens).toBe(20_000)
        expect(yield* compactionStartedCount()).toBe(0)
      }),
  )

  withCompaction({ auto: false, buffer: 3_000, keep: 8_000 }).effect(
    "keeps the estimated trigger closed when compaction.auto is false",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = zeroBudgetModel
        responses = [textTurn("text-turn", "Answer")]

        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: tailText }), resume: false })
        yield* session.resume(sessionID)

        expect(requests).toHaveLength(1)
        expect(estimate(requests[0]!)).toBeGreaterThan(THRESHOLD)
        expect(yield* compactionStartedCount()).toBe(0)
      }),
  )

  withCompaction({ auto: false, buffer: 3_000, keep: 0 }).effect(
    "preserves overflow recovery when compaction.auto is false",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        currentModel = zeroBudgetModel
        responses = [
          overflowTurn(),
          textTurn("text-summary", "## Objective\n- Recover overflow"),
          textTurn("text-turn", "Answer"),
        ]

        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Short question" }), resume: false })
        yield* session.resume(sessionID)

        expect(requests).toHaveLength(3)
        expect(yield* compactionStartedCount()).toBe(1)
        expect(requests[1]!.generation?.maxTokens).toBe(4_096)
        expect(new Bun.CryptoHasher("sha256").update(userTexts(requests[1]!)[0]!).digest("hex")).toBe(
          "653fa8c78afdde4e50cbc5805d452666c61a2bb54abfb76f4584a143d06df6db",
        )
        expect(userTexts(requests[2]!)[0]).toContain("<summary>\n## Objective\n- Recover overflow\n</summary>")
      }),
  )
})

describe("SessionRunnerModel.outputTokens", () => {
  test("applies the runner default when no override reaches the turn", () => {
    expect(SessionRunnerModel.outputTokens(zeroBudgetModel)).toBe(32_000)
  })

  test("caps the default by the declared output limit and by the window", () => {
    expect(SessionRunnerModel.outputTokens(saneModel)).toBe(1_000)
    expect(SessionRunnerModel.outputTokens(windowOnlyModel)).toBe(20_000)
  })

  test("honors an existing generation override and keeps the model caps", () => {
    const override = Model.make({
      id: "override",
      provider: "fake",
      route: OpenAIChat.route.with({
        limits: { context: 500_000, output: 500_000 },
        generation: { maxTokens: 8_000 },
      }),
    })
    const capped = Model.make({
      id: "capped",
      provider: "fake",
      route: OpenAIChat.route.with({
        limits: { context: 500_000, output: 2_000 },
        generation: { maxTokens: 8_000 },
      }),
    })

    expect(SessionRunnerModel.outputTokens(override)).toBe(8_000)
    expect(SessionRunnerModel.outputTokens(capped)).toBe(2_000)
  })

  test("ignores an invalid output limit", () => {
    const invalid = Model.make({
      id: "invalid",
      provider: "fake",
      route: OpenAIChat.route.with({ limits: { context: 100_000, output: 0 } }),
    })

    expect(SessionRunnerModel.outputTokens(invalid)).toBe(32_000)
  })
})

describe("effective output serialization", () => {
  const xaiModel = Model.make({
    id: "grok-4.7",
    provider: "xai",
    route: OpenAIResponses.route.with({
      endpoint: { baseURL: "https://api.x.ai/v1" },
      limits: { context: 500_000, output: 500_000 },
    }),
  })
  const anthropicModel = Model.make({
    id: "claude-opus-4-7",
    provider: "anthropic",
    route: AnthropicMessages.route.with({ limits: { context: 200_000, output: 64_000 } }),
  })

  test("xAI Responses carries the effective output as max_output_tokens", async () => {
    const prepared = await Effect.runPromise(
      LLMClient.prepare<{ max_output_tokens?: number }>(
        LLM.request({
          model: xaiModel,
          messages: [Message.user("Hello")],
          generation: { maxTokens: SessionRunnerModel.outputTokens(xaiModel) },
        }),
      ),
    )

    expect(prepared.body.max_output_tokens).toBe(32_000)
  })

  test("Anthropic Messages carries the effective output as max_tokens", async () => {
    const prepared = await Effect.runPromise(
      LLMClient.prepare<{ max_tokens?: number }>(
        LLM.request({
          model: anthropicModel,
          messages: [Message.user("Hello")],
          generation: { maxTokens: SessionRunnerModel.outputTokens(anthropicModel) },
        }),
      ),
    )

    expect(prepared.body.max_tokens).toBe(32_000)
  })

  test("the ChatGPT OAuth adaptation drops max_output_tokens and keeps the accepted body", async () => {
    const credential: Credential.OAuth = {
      type: "oauth",
      methodID: "chatgpt-browser" as Credential.OAuth["methodID"],
      refresh: "refresh-token",
      access: "access-token",
      expires: 0,
    }
    const body = await Effect.runPromise(
      chatgptRoute(credential).body.from(
        LLM.request({
          model: Model.make({ id: "gpt-5.2", provider: "openai", route: chatgptRoute(credential) }),
          system: "You are a coding agent.",
          messages: [Message.user("Hello")],
          generation: { maxTokens: 32_000 },
        }),
      ),
    )

    // The transport rejects the field, so the local reserve stays a heuristic on this route.
    expect(Object.hasOwn(body, "max_output_tokens")).toBe(false)
    expect(body.instructions).toContain("You are a coding agent.")
    expect(body.store).toBe(false)
  })
})

describe("manual V2 compaction (issue 0049)", () => {
  const head = "LARGE_HEAD " + "h".repeat(44_800)
  const expectedPrompt = SessionCompaction.buildPrompt({ context: [`[User]: ${head}`], manual: true })
  const promptTokens = Token.estimate(expectedPrompt)
  for (const scenario of [
    { name: "wide window", context: 100_000, output: 10_000, expected: 8_192 },
    { name: "generation override", context: 100_000, output: 10_000, override: 7_000, expected: 7_000 },
    { name: "low model output", context: promptTokens + 2_048, output: 2_048, expected: 2_048 },
    { name: "intermediate room", context: promptTokens + 6_000, output: 10_000, expected: 6_000 },
    { name: "exact minimum", context: promptTokens + 4_096, output: 10_000, expected: 4_096 },
    { name: "one token below minimum", context: promptTokens + 4_095, output: 10_000, expected: undefined },
    { name: "unknown window", context: undefined, output: 10_000, expected: undefined },
  ]) {
    withCompaction({ auto: false, buffer: 3_000, keep: 50 }).effect(
      `budgets the full manual prompt: ${scenario.name}`,
      () =>
        Effect.gen(function* () {
          yield* setup
          const session = yield* SessionV2.Service
          const largeFact = "SUMMARY_END_MARKER " + "s".repeat(17_200) + " END_OF_LARGE_FACT"
          responses = [
            textTurn("answer", "RETAINED_TAIL"),
            summaryTurn("summary", "retained fact", scenario.expected === 6_000 ? largeFact : undefined),
            textTurn("next", "Answer"),
          ]
          yield* session.prompt({ sessionID, prompt: Prompt.make({ text: head }), resume: false })
          yield* session.resume(sessionID)
          currentModel = OpenAIChat.route
            .with({
              limits: { context: scenario.context, output: scenario.output },
              generation: { maxTokens: scenario.override },
            })
            .model({ id: "budget-fixture" })
          if (scenario.expected === undefined) {
            expect(yield* session.compact({ sessionID }).pipe(Effect.flip)).toMatchObject({ reason: "unavailable" })
            expect(requests).toHaveLength(1)
            expect(yield* compactionStartedCount()).toBe(0)
            return
          }
          yield* session.compact({ sessionID })
          expect(requests).toHaveLength(2)
          expect(requests[1]!.generation?.maxTokens).toBe(scenario.expected)
          expect(userTexts(requests[1]!)).toEqual([expectedPrompt])
          expect((yield* session.context(sessionID)).find((message) => message.type === "compaction")).toMatchObject({
            recent: "[Assistant]: RETAINED_TAIL",
          })
          if (scenario.expected === 6_000) {
            yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Continue now" }), resume: false })
            yield* session.resume(sessionID)
            expect(requests).toHaveLength(3)
            const next = userTexts(requests[2]!).join("\n")
            expect(next).toContain("END_OF_LARGE_FACT")
            expect(next).toContain("RETAINED_TAIL")
            expect(next).toContain("Continue now")
            expect(next).not.toContain("LARGE_HEAD")
            expect(estimate(requests[2]!) + requests[2]!.generation!.maxTokens!).toBeLessThanOrEqual(scenario.context!)
          }
        }),
    )
  }

  withCompaction({ auto: false, buffer: 3_000, keep: 50 }).effect(
    "sends the manual budget through HTTP while preserving resolved reasoning options",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        responses = [textTurn("answer", "RETAINED_TAIL")]
        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: head }), resume: false })
        yield* session.resume(sessionID)

        const catalog = ModelV2.Info.make({
          id: ModelV2.ID.make("fixture"),
          providerID: ProviderV2.ID.openai,
          name: "Fixture",
          api: { type: "aisdk", package: "@ai-sdk/openai", id: ModelV2.ID.make("fixture") },
          capabilities: { tools: true, input: ["text"], output: ["text"] },
          request: { body: { max_output_tokens: 123 }, headers: {} },
          variants: [
            {
              id: ModelV2.VariantID.make("high"),
              body: { max_output_tokens: 456, reasoning: { effort: "high" } },
              headers: {},
            },
          ],
          time: { released: 0 },
          cost: [],
          status: "active",
          enabled: true,
          limit: { context: 100_000, output: 10_000 },
        })
        const selected = SessionV2.Info.make({
          id: sessionID,
          projectID: ProjectV2.ID.global,
          title: "Fixture",
          model: { id: catalog.id, providerID: catalog.providerID, variant: ModelV2.VariantID.make("high") },
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: DateTime.makeUnsafe(0), updated: DateTime.makeUnsafe(0) },
          location: { directory: AbsolutePath.make("/project") },
        })
        const responsesModel = yield* SessionRunnerModel.resolve(selected, catalog)
        const oauthModel = yield* SessionRunnerModel.resolve(selected, catalog, {
          type: "oauth",
          methodID: "chatgpt-browser" as Credential.OAuth["methodID"],
          refresh: "fixture-refresh",
          access: "fixture-access",
          expires: 0,
        })
        const limits = catalog.limit
        const compatibleModel = OpenAICompatibleChat.route
          .with({
            endpoint: { baseURL: "https://fixture.invalid/v1" },
            provider: "fixture",
            limits,
            http: { body: { max_tokens: 123, max_completion_tokens: 456, reasoning_effort: "high" } },
          })
          .model({ id: "fixture" })
        const anthropicModel = AnthropicMessages.route
          .with({
            limits,
            providerOptions: { anthropic: { thinking: { type: "enabled", budgetTokens: 2_048 } } },
          })
          .model({ id: "fixture" })

        for (const model of [compatibleModel, anthropicModel, responsesModel, oauthModel]) {
          currentModel = model
          responses = [[LLMEvent.providerError({ message: "fixture rejection" })]]
          expect(yield* session.compact({ sessionID }).pipe(Effect.flip)).toMatchObject({ reason: "failed" })
        }

        const bodies: unknown[] = []
        const http = Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make((request) =>
            Effect.gen(function* () {
              const web = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
              bodies.push(yield* Effect.promise(() => web.json()))
              return HttpClientResponse.fromWeb(request, new Response("{}", { status: 400 }))
            }),
          ),
        )
        const runtime = LLMClient.layer.pipe(Layer.provide(RequestExecutor.layer), Layer.provide(http))
        for (const request of requests.slice(1)) {
          expect(request.generation?.maxTokens).toBe(8_192)
          yield* LLMClient.stream(request).pipe(Stream.runDrain, Effect.ignore, Effect.provide(runtime))
        }
        expect(bodies).toHaveLength(4)
        expect(bodies[0]).toMatchObject({ max_tokens: 8_192, reasoning_effort: "high" })
        expect(bodies[0]).not.toHaveProperty("max_completion_tokens")
        expect(bodies[1]).toMatchObject({ max_tokens: 8_192, thinking: { type: "enabled", budget_tokens: 2_048 } })
        expect(bodies[2]).toMatchObject({ max_output_tokens: 8_192, reasoning: { effort: "high" } })
        expect(bodies[3]).toMatchObject({ store: false, reasoning: { effort: "high" } })
        expect(bodies[3]).not.toHaveProperty("max_output_tokens")
      }),
  )

  withCompaction({ auto: false, buffer: 3_000, keep: 8_000 }).effect(
    "summarizes a short conversation, refuses an unchanged window, and preserves the boundary when the provider fails",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        responses = [
          textTurn("text-turn", "Answer"),
          summaryTurn("text-summary", "SUMMARY_MARKER of the older turn"),
          textTurn("text-next", "next"),
        ]
        yield* session.prompt({
          sessionID,
          prompt: Prompt.make({ text: "OLDER_MARKER please remember" }),
          resume: false,
        })
        yield* session.prompt({
          sessionID,
          prompt: Prompt.make({ text: "LATEST_MARKER continue" }),
          resume: false,
        })
        yield* session.resume(sessionID)

        yield* session.compact({ sessionID })
        const summary = userTexts(requests[1]!).join("\n")
        expect(summary).toContain("OLDER_MARKER")
        expect(summary).toContain("LATEST_MARKER")
        const boundary = (yield* session.context(sessionID)).find((message) => message.type === "compaction")
        expect(boundary).toMatchObject({ reason: "manual" })
        if (boundary?.type === "compaction") {
          expect(boundary.summary).toContain("SUMMARY_MARKER of the older turn")
          expect(boundary.recent).toContain("[Assistant]: Answer")
        }

        const refused = yield* session.compact({ sessionID }).pipe(Effect.flip)
        expect(refused).toMatchObject({ _tag: "Session.CompactRejectedError", reason: "empty" })
        expect(requests).toHaveLength(2)

        yield* session.prompt({
          sessionID,
          prompt: Prompt.make({ text: "NEW_MARKER after the boundary" }),
          resume: false,
        })
        yield* session.resume(sessionID)
        const next = userTexts(requests.at(-1)!).join("\n")
        expect(next).toContain("SUMMARY_MARKER of the older turn")
        expect(next).toContain("[Assistant]: Answer")
        expect(next).toContain("NEW_MARKER after the boundary")
        expect((yield* session.context(sessionID)).filter((message) => message.type === "compaction")).toHaveLength(1)
      }),
  )

  withCompaction({ auto: false, buffer: 3_000, keep: 8_000 }).effect(
    "keeps the last boundary when the summary provider fails",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        responses = [
          textTurn("text-turn", "Answer"),
          [LLMEvent.providerError({ message: "summary failed", classification: "context-overflow" })],
        ]
        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "remember this" }), resume: false })
        yield* session.resume(sessionID)
        const failed = yield* session.compact({ sessionID }).pipe(Effect.flip)
        expect(failed).toBeInstanceOf(SessionV2.CompactRejectedError)
        if (failed instanceof SessionV2.CompactRejectedError) expect(failed.reason).toBe("failed")
        expect((yield* session.context(sessionID)).some((message) => message.type === "compaction")).toBe(false)
        expect(requests).toHaveLength(2)
      }),
  )

  withCompaction({ auto: false, buffer: 3_000, keep: 8_000 }).effect(
    "cancels a manual summary without publishing a boundary and then accepts a prompt",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        responses = [textTurn("text-turn", "Answer"), textTurn("text-summary", "should not publish")]
        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "remember this" }), resume: false })
        yield* session.resume(sessionID)
        hold = yield* Deferred.make<void>()
        const compacting = yield* session.compact({ sessionID }).pipe(Effect.forkChild)
        for (let attempt = 0; attempt < 30 && requests.length < 2; attempt++) yield* Effect.yieldNow
        expect(requests.length).toBeGreaterThanOrEqual(2)
        yield* session.interrupt(sessionID)
        const canceled = yield* Fiber.join(compacting).pipe(Effect.flip)
        expect(canceled).toMatchObject({ reason: "canceled" })
        expect((yield* session.context(sessionID)).some((message) => message.type === "compaction")).toBe(false)
        hold = undefined
        responses = [textTurn("text-next", "next")]
        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "still here" }), resume: false })
        yield* session.resume(sessionID)
        expect(userTexts(requests.at(-1)!).join("\n")).toContain("still here")
      }),
  )
})
