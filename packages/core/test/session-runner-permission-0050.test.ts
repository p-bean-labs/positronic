import { describe, expect } from "bun:test"
import {
  LLMClient,
  LLMEvent,
  Model,
  type LLMClientShape,
  type LLMRequest,
} from "@opencode-ai/llm"
import * as OpenAIChat from "@opencode-ai/llm/protocols/openai-chat"
import { Database } from "@opencode-ai/core/database/database"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNodePlatform } from "@opencode-ai/core/effect/app-node-platform"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { EventV2 } from "@opencode-ai/core/event"
import { PermissionV2 } from "@opencode-ai/core/permission"
import { PermissionSaved } from "@opencode-ai/core/permission/saved"
import { Project } from "@opencode-ai/core/project"
import { ProjectTable } from "@opencode-ai/core/project/sql"
import { QuestionV2 } from "@opencode-ai/core/question"
import { AbsolutePath } from "@opencode-ai/core/schema"
import { SessionV2 } from "@opencode-ai/core/session"
import { SessionEvent } from "@opencode-ai/core/session/event"
import { SessionStatusEvent } from "@opencode-ai/schema/session-status-event"
import { Prompt } from "@opencode-ai/core/session/prompt"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { SessionPlacementGuard } from "@opencode-ai/core/session/placement-guard"
import { SessionExecution } from "@opencode-ai/core/session/execution"
import { SessionIdleBoundary } from "@opencode-ai/core/session/idle-boundary"
import { SessionRunCoordinator } from "@opencode-ai/core/session/run-coordinator"
import { SessionRunner } from "@opencode-ai/core/session/runner"
import * as SessionRunnerLLM from "@opencode-ai/core/session/runner/llm"
import { SessionRunnerModel } from "@opencode-ai/core/session/runner/model"
import { ToolRegistry } from "@opencode-ai/core/tool/registry"
import { ApplicationTools } from "@opencode-ai/core/tool/application-tools"
import { AgentV2 } from "@opencode-ai/core/agent"
import { Config } from "@opencode-ai/core/config"
import { ConfigCompaction } from "@opencode-ai/core/config/compaction"
import { Tool } from "@opencode-ai/core/tool/tool"
import { SessionTable } from "@opencode-ai/core/session/sql"
import { SystemContext } from "@opencode-ai/core/system-context"
import { SystemContextRegistry } from "@opencode-ai/core/system-context/registry"
import { SkillGuidance } from "@opencode-ai/core/skill/guidance"
import { ReferenceGuidance } from "@opencode-ai/core/reference/guidance"
import { Location } from "@opencode-ai/core/location"
import { Snapshot } from "@opencode-ai/core/snapshot"
import { Deferred, Effect, Fiber, Layer, Schema, Stream } from "effect"
import * as TestClock from "effect/testing/TestClock"
import { testEffect } from "./lib/effect"

// Regression for issue 0050: a V2 tool blocked inside PermissionV2.assert is
// interrupted by the runner settlement ceiling. The Core removes the pending
// request without publishing a terminal event, so the TUI keeps a stale
// "Permission required" prompt.
//
// The sibling runner suite mocks PermissionV2, so this file wires the real
// service and reproduces the incident against it.

const requests: LLMRequest[] = []
let response: LLMEvent[] = []
let responses: LLMEvent[][] | undefined
const client = Layer.succeed(
  LLMClient.Service,
  LLMClient.Service.of({
    prepare: () => Effect.die("unused"),
    stream: ((request: LLMRequest) => {
      requests.push(request)
      const events = Stream.fromIterable(responses === undefined ? response : (responses.shift() ?? []))
      return events
    }) as unknown as LLMClientShape["stream"],
    generate: () => Effect.die("unused"),
  }),
)
const model = Model.make({ id: "fake-model", provider: "fake", route: OpenAIChat.route })
const models = SessionRunnerModel.layerWith(() => Effect.succeed(model))
const systemContext = Layer.effectDiscard(
  SystemContextRegistry.Service.pipe(
    Effect.flatMap((registry) =>
      registry.register({
        key: SystemContext.Key.make("test/permission-0050"),
        load: Effect.succeed(SystemContext.empty),
      }),
    ),
  ),
).pipe(Layer.provideMerge(AppNodeBuilder.build(SystemContextRegistry.node)))
const skillGuidance = Layer.mock(SkillGuidance.Service, { load: () => Effect.succeed(SystemContext.empty) })
const referenceGuidance = Layer.mock(ReferenceGuidance.Service, { load: () => Effect.succeed(SystemContext.empty) })
const config = Layer.succeed(
  Config.Service,
  Config.Service.of({
    entries: () =>
      Effect.succeed([
        new Config.Document({
          type: "document",
          info: new Config.Info({
            compaction: new ConfigCompaction.Info({
              buffer: 3_000,
              keep: new ConfigCompaction.Keep({ tokens: 1_000 }),
            }),
          }),
        }),
      ]),
  }),
)
const idleBoundary = Layer.succeed(
  SessionIdleBoundary.Service,
  SessionIdleBoundary.Service.of({
    observe: () => Effect.succeed(false),
  }),
)
const runnerLayer = AppNodeBuilder.build(SessionRunnerLLM.node, [
  [Snapshot.node, Snapshot.noopLayer],
  [LayerNodePlatform.llmClient, client],
  [SessionRunnerModel.node, models],
  [SystemContextRegistry.node, systemContext],
  [Location.node, Location.boundNode({ directory: AbsolutePath.make("/project") })],
  [SkillGuidance.node, skillGuidance],
  [ReferenceGuidance.node, referenceGuidance],
  [Config.node, config],
  [SessionIdleBoundary.node, idleBoundary],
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
      QuestionV2.node,
      SessionProjector.node,
      ApplicationTools.node,
      AgentV2.node,
      ToolRegistry.node,
      ToolRegistry.toolsNode,
      SessionRunnerModel.node,
      SystemContextRegistry.node,
      SkillGuidance.node,
      ReferenceGuidance.node,
      Config.node,
      Snapshot.node,
      SessionRunnerLLM.node,
      SessionExecution.node,
      SessionPlacementGuard.node,
      SessionV2.node,
      // The real permission service. The runner suite mocks it, so the defect
      // is only reachable here.
      PermissionV2.node,
      PermissionSaved.node,
    ]),
    [
      [LayerNodePlatform.llmClient, client],
      [SessionRunnerModel.node, models],
      [SystemContextRegistry.node, systemContext],
      [Location.node, Location.boundNode({ directory: AbsolutePath.make("/project") })],
      [SkillGuidance.node, skillGuidance],
      [ReferenceGuidance.node, referenceGuidance],
      [Snapshot.node, Snapshot.noopLayer],
      [SessionExecution.node, execution],
      [SessionIdleBoundary.node, idleBoundary],
      [Config.node, config],
    ],
  ),
)
const sessionID = SessionV2.ID.make("ses_permission_0050")
const externalPath = "/outside/project/runbook.py"

// Ordered record of the events that matter for the incident.
let order: string[] = []
let canceled: { sessionID: string; requestID: string }[] = []

const statusType = (data: unknown) => (data as { readonly status?: { readonly type?: string } }).status?.type

const record = (event: EventV2.Payload) => {
  if (event.type === PermissionV2.Event.Canceled.type) {
    order.push(event.type)
    canceled.push(event.data as { sessionID: string; requestID: string })
    return
  }
  if (event.type.startsWith("permission.")) order.push(event.type)
  else if (event.type === SessionEvent.Tool.Failed.type) order.push("tool.failed")
  else if (event.type === SessionEvent.Tool.Success.type) order.push("tool.success")
  else if (event.type === SessionStatusEvent.Status.type) order.push(`status.${statusType(event.data)}`)
}

const setup = Effect.gen(function* () {
  const { db } = yield* Database.Service
  response = []
  responses = undefined
  requests.length = 0
  order = []
  canceled = []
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
      agent: "test",
    })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  const agents = yield* AgentV2.Service
  yield* agents.transform((editor) =>
    editor.update(AgentV2.ID.make("test"), (agent) => {
      agent.permissions = []
    }),
  )
})

// The tool captures the real permission service when it is registered and
// blocks inside PermissionV2.assert, exactly like the external read of the
// incident. Tool.Context does not expose services, so the service is closed
// over here.
const registerExternalRead = (permission: PermissionV2.Interface) =>
  Effect.gen(function* () {
    const registry = yield* ToolRegistry.Service
    yield* registry.register({
      external_read: Tool.make({
        description: "Read a file outside the project directory",
        input: Schema.Struct({ path: Schema.String }),
        output: Schema.Struct({ text: Schema.String }),
        toModelOutput: ({ output }) => [{ type: "text", text: output.text }],
        execute: (input, context) =>
          Effect.gen(function* () {
            yield* permission.assert({
              action: "external_directory",
              resources: [input.path],
              save: [input.path],
              sessionID: context.sessionID,
              agent: context.agent,
              source: { type: "tool", messageID: context.assistantMessageID, callID: context.toolCallID },
            })
            return { text: `read ${input.path}` }
          }).pipe(Effect.mapError(() => new Tool.Failure({ message: "Permission denied" }))),
      }),
    })
  })

const toolCallResponse = [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.toolCall({
    id: "call-external-read",
    name: "external_read",
    input: { path: externalPath },
  }),
  LLMEvent.stepFinish({ index: 0, reason: "tool-calls" }),
  LLMEvent.finish({ reason: "tool-calls" }),
]

const textResponse = [
  LLMEvent.stepStart({ index: 0 }),
  LLMEvent.textStart({ id: "text-after-external-read" }),
  LLMEvent.textDelta({ id: "text-after-external-read", text: "Done" }),
  LLMEvent.textEnd({ id: "text-after-external-read" }),
  LLMEvent.stepFinish({ index: 0, reason: "stop" }),
  LLMEvent.finish({ reason: "stop" }),
]

describe("PermissionV2 request removal on tool timeout (issue 0050)", () => {
  // The settlement ceiling interrupts the tool blocked inside
  // PermissionV2.assert. The request must leave the authoritative list with a
  // terminal cancellation that names the session and the request, so the TUI
  // can drop the stale prompt without waiting for a reply that never comes.
  it.effect(
    "publishes a terminal permission event when the tool times out inside PermissionV2.assert",
    () =>
      Effect.gen(function* () {
        yield* setup
        const session = yield* SessionV2.Service
        const events = yield* EventV2.Service
        const permission = yield* PermissionV2.Service
        const saved = yield* PermissionSaved.Service
        const asked = yield* Deferred.make<PermissionV2.Request>()
        const unsubscribe = yield* events.listen((event) =>
          Effect.suspend(() => {
            record(event)
            if (event.type !== PermissionV2.Event.Asked.type) return Effect.void
            return Deferred.succeed(asked, event.data as PermissionV2.Request).pipe(Effect.asVoid)
          }),
        )
        yield* Effect.addFinalizer(() => unsubscribe)
        yield* registerExternalRead(permission)

        yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Read the external runbook" }), resume: false })
        responses = [toolCallResponse]
        const run = yield* session.resume(sessionID).pipe(Effect.forkChild)
        const request = yield* Deferred.await(asked)

        // The request is pending on the server while the tool waits.
        expect(yield* permission.list()).toEqual([request])
        expect(yield* permission.get(request.id)).toEqual(request)

        yield* TestClock.adjust(SessionRunnerLLM.toolSettlementTimeout())
        yield* Fiber.join(run)

        // The tool ends in the timeout failure, before the session goes idle.
        expect(order).toContain("tool.failed")
        expect(order.indexOf("tool.failed")).toBeLessThan(order.indexOf("status.idle"))

        // The request leaves the list, and the cancellation is the only
        // terminal outcome published for it.
        expect(yield* permission.list()).toEqual([])
        expect(yield* permission.get(request.id)).toBeUndefined()
        const terminal = order.filter((type) => type.startsWith("permission.") && type !== PermissionV2.Event.Asked.type)
        expect(terminal).toEqual([PermissionV2.Event.Canceled.type])
        expect(canceled).toEqual([{ sessionID, requestID: request.id }])
        expect(order.indexOf(PermissionV2.Event.Canceled.type)).toBeLessThan(order.indexOf("status.idle"))

        // A late confirmation finds nothing and cannot persist a rule.
        const reply = yield* permission.reply({ requestID: request.id, reply: "always" }).pipe(Effect.flip)
        expect(reply).toBeInstanceOf(PermissionV2.NotFoundError)
        expect(yield* saved.list({ projectID: Project.ID.global })).toEqual([])
        expect(order.filter((type) => type === PermissionV2.Event.Canceled.type)).toHaveLength(1)
      }),
  )

  it.effect("publishes a terminal event and releases the tool when the request is replied", () =>
    Effect.gen(function* () {
      yield* setup
      const session = yield* SessionV2.Service
      const events = yield* EventV2.Service
      const permission = yield* PermissionV2.Service
      const asked = yield* Deferred.make<PermissionV2.Request>()
      const unsubscribe = yield* events.listen((event) =>
        Effect.suspend(() => {
          record(event)
          if (event.type !== PermissionV2.Event.Asked.type) return Effect.void
          return Deferred.succeed(asked, event.data as PermissionV2.Request).pipe(Effect.asVoid)
        }),
      )
      yield* Effect.addFinalizer(() => unsubscribe)
      yield* registerExternalRead(permission)

      yield* session.prompt({ sessionID, prompt: Prompt.make({ text: "Read the external runbook" }), resume: false })
      responses = [toolCallResponse, textResponse]
      const run = yield* session.resume(sessionID).pipe(Effect.forkChild)
      const request = yield* Deferred.await(asked)

      expect(yield* permission.list()).toEqual([request])
      yield* permission.reply({ requestID: request.id, reply: "once" })
      yield* Fiber.join(run)

      expect(yield* permission.list()).toEqual([])
      expect(yield* permission.get(request.id)).toBeUndefined()
      expect(order).toContain(PermissionV2.Event.Asked.type)
      expect(order).toContain(PermissionV2.Event.Replied.type)
      expect(order.indexOf(PermissionV2.Event.Replied.type)).toBeLessThan(order.indexOf("tool.success"))
      expect(yield* session.context(sessionID)).toMatchObject([
        { type: "user", text: "Read the external runbook" },
        {
          type: "assistant",
          finish: "tool-calls",
          content: [{ type: "tool", id: "call-external-read", state: { status: "completed" } }],
        },
        { type: "assistant", finish: "stop", content: [{ type: "text", text: "Done" }] },
      ])
    }),
  )

  // The same cancellation happens at the Core level when the awaiting fiber
  // is interrupted on its own, without the runner.
  it.effect("publishes a terminal permission event when the awaiting fiber is interrupted", () =>
    Effect.gen(function* () {
      yield* setup
      const events = yield* EventV2.Service
      const permission = yield* PermissionV2.Service
      const asked = yield* Deferred.make<PermissionV2.Request>()
      const unsubscribe = yield* events.listen((event) =>
        Effect.suspend(() => {
          record(event)
          if (event.type !== PermissionV2.Event.Asked.type) return Effect.void
          return Deferred.succeed(asked, event.data as PermissionV2.Request).pipe(Effect.asVoid)
        }),
      )
      yield* Effect.addFinalizer(() => unsubscribe)

      const fiber = yield* permission
        .assert({
          action: "external_directory",
          resources: [externalPath],
          sessionID,
          agent: AgentV2.ID.make("test"),
        })
        .pipe(Effect.forkScoped)
      const request = yield* Deferred.await(asked)
      expect(yield* permission.list()).toEqual([request])

      // The interruption of the awaiting fiber cancels the request.
      yield* Fiber.interrupt(fiber)
      expect(yield* permission.list()).toEqual([])
      expect(yield* permission.get(request.id)).toBeUndefined()
      const reply = yield* permission.reply({ requestID: request.id, reply: "once" }).pipe(Effect.flip)
      expect(reply).toBeInstanceOf(PermissionV2.NotFoundError)

      const terminal = order.filter((type) => type.startsWith("permission.") && type !== PermissionV2.Event.Asked.type)
      expect(terminal).toEqual([PermissionV2.Event.Canceled.type])
      expect(canceled).toEqual([{ sessionID, requestID: request.id }])
    }),
  )
})
