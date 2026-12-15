import { ToolProgress } from "../../tool/progress"
export * as SessionRunnerLLM from "./llm"

import {
  LLM,
  LLMClient,
  LLMError,
  LLMEvent,
  Message,
  SystemPart,
  isContextOverflowFailure,
  type ProviderErrorEvent,
} from "@opencode-ai/llm"
import { Cause, DateTime, Duration, Effect, Exit, FiberSet, Layer, Option, Semaphore, Stream } from "effect"
import { AgentV2 } from "../../agent"
import { Config } from "../../config"
import { Database } from "../../database/database"
import { EventV2 } from "../../event"
import { Location } from "../../location"
import { ModelV2 } from "../../model"
import { PermissionV2 } from "../../permission"
import { ProviderV2 } from "../../provider"
import { QuestionV2 } from "../../question"
import { SystemContext } from "../../system-context/index"
import { SystemContextRegistry } from "../../system-context/registry"
import { SkillGuidance } from "../../skill/guidance"
import { ReferenceGuidance } from "../../reference/guidance"
import { ToolRegistry } from "../../tool/registry"
import { ToolOutputStore } from "../../tool-output-store"
import { SessionContextEpoch } from "../context-epoch"
import { SessionCompaction } from "../compaction"
import { SessionEvent } from "../event"
import { SessionStatusEvent } from "@opencode-ai/schema/session-status-event"
import { eq } from "drizzle-orm"
import { SessionHistory } from "../history"
import { SessionContextEpochTable } from "../sql"
import { SessionInput } from "../input"
import { SessionExecutionOrigin } from "../execution-origin"
import { DelegationGate } from "../delegation-gate"
import { SessionIdleBoundary } from "../idle-boundary"
import { SessionMessage } from "../message"
import { SessionSchema } from "../schema"
import { SessionStore } from "../store"
import { SessionTitle } from "../title"
import { type RunError, Service } from "./index"
import { SessionRunnerModel } from "./model"
import { createLLMEventPublisher, toFailure } from "./publish-llm-event"
import { SessionRunnerContext } from "./context"
import { MAX_STEPS_PROMPT } from "./max-steps"
import { Snapshot } from "../../snapshot"
import { makeLocationNode } from "../../effect/app-node"
import { llmClient } from "../../effect/app-node-platform"

/**
 * Runs one durable coding-agent Session until it settles.
 *
 * Keep this as orchestration over smaller collaborators rather than rebuilding the legacy
 * `SessionPrompt` monolith. Implement the unchecked items in small reviewed slices:
 *
 * - Session ownership and controls
 *   - [x] Coordinate one local active drain per Session; explicit resumes join and prompt wakeups coalesce.
 *   - [ ] Replace local ownership with durable multi-node ownership when clustered.
 *   - [ ] Mark busy, retrying, idle, interrupted, or terminal-failure status durably.
 *   - [ ] Honor interruption and reject stale work after runtime attachment replacement.
 *   - [x] Honor optional agent step limits.
 *   - [ ] Bound provider retries and repeated identical tool calls.
 *
 * - Runtime context assembly
 *   - Track V1 runtime-context parity canonically in `specs/v2/session.md`.
 *
 * - One provider turn
 *   - [x] Translate every projected V2 Session message variant into canonical
 *     `@opencode-ai/llm` messages.
 *   - [ ] Resolve policy-filtered built-in, MCP, plugin, and structured-output tool definitions.
 *   - [x] Stream exactly one `llm.stream(request)` provider turn.
 *   - [x] Persist assistant text and usage events incrementally as they arrive.
 *   - [ ] Persist snapshots, patches, and retry notices incrementally as they arrive.
 *   - [x] Persist reasoning, provider errors, and tool-call events incrementally as they arrive.
 *
 * - Tool settlement and continuation
 *   - [x] Durably record each tool call before side effects begin.
 *   - [x] Authorize and execute recorded local calls through a core-owned registry hook.
 *   - [x] Persist typed success, failure, and provider-executed tool outcomes.
 *   - [x] Start each recorded local call eagerly and await all settlements before continuation.
 *   - [ ] Add scoped runtime context, progress updates, attachment normalization,
 *     plugins, and cancellation settlement.
 *   - [x] Reload projected history and start the next explicit provider turn after local tool results.
 *   - [x] Continue for durable user steering accepted during an active provider turn.
 *   - [ ] Continue for compaction or another continuation condition when required.
 *
 * - Post-run maintenance
 *   - [ ] Settle final status and expose durable output events to replayable consumers.
 *   - [ ] Coalesce streamed deltas and add covering projected-history indexes.
 *   - [x] Update default title from the first eligible promoted input (deterministic, local).
 *   - [ ] Update summaries, compaction state, and cleanup in bounded background work.
 *
 * Use `llm.stream(request)` for each provider turn. Keep tool execution and continuation here.
 * Durable continuation recovery remains a separate future slice with an explicit retry policy.
 *
 * The current slice loads V2 history, translates it, resolves a model through a core service, and persists one
 * provider turn. Registry definitions are advertised, local tool calls are settled durably, and an
 * explicit loop starts the next provider turn after local settlement. Configured agent step limits bound the loop.
 */

// Same ceiling as the shell tool. A local call that never returns has to
// fail durably so this drain can release admission for the next prompt.
const toolSettlementCeilingMillis = 2 * 60 * 1_000

// Fixture-only override. The native TUI fixture shortens the ceiling so a
// stalled tool fails durably in seconds instead of two minutes. Production
// never sets it, the ceiling stays authoritative everywhere else, and the
// override can only shorten it: a value outside the range keeps the ceiling,
// so a tool that never returns always fails durably.
export function toolSettlementTimeout() {
  const raw = process.env["POSITRONIC_FIXTURE_TOOL_SETTLEMENT_TIMEOUT_MS"]
  if (!raw) return Duration.millis(toolSettlementCeilingMillis)
  const milliseconds = Number(raw)
  if (!Number.isInteger(milliseconds) || milliseconds <= 0 || milliseconds >= toolSettlementCeilingMillis)
    return Duration.millis(toolSettlementCeilingMillis)
  return Duration.millis(milliseconds)
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const events = yield* EventV2.Service
    const llm = yield* LLMClient.Service
    const agents = yield* AgentV2.Service
    const tools = yield* ToolRegistry.Service
    const models = yield* SessionRunnerModel.Service
    const store = yield* SessionStore.Service
    const location = yield* Location.Service
    const systemContext = yield* SystemContextRegistry.Service
    const skillGuidance = yield* SkillGuidance.Service
    const referenceGuidance = yield* ReferenceGuidance.Service
    const config = yield* Config.Service
    const snapshots = yield* Snapshot.Service
    const db = (yield* Database.Service).db
    const idleBoundary = yield* SessionIdleBoundary.Service
    const compaction = SessionCompaction.make({ events, llm, config: yield* config.entries(), db })
    const getSession = Effect.fn("SessionRunner.getSession")(function* (sessionID: SessionSchema.ID) {
      const session = yield* store.get(sessionID)
      if (!session) return yield* Effect.die(`Session not found: ${sessionID}`)
      return session
    })

    const getContext = Effect.fn("SessionRunner.getContext")(function* (sessionID: SessionSchema.ID) {
      return yield* store.context(sessionID)
    })
    const failInterruptedTools = Effect.fn("SessionRunner.failInterruptedTools")(function* (
      sessionID: SessionSchema.ID,
    ) {
      for (const message of yield* getContext(sessionID)) {
        if (message.type !== "assistant") continue
        for (const tool of message.content) {
          if (tool.type !== "tool" || (tool.state.status !== "pending" && tool.state.status !== "running")) continue
          yield* events.publish(SessionEvent.Tool.Failed, {
            sessionID,
            timestamp: yield* DateTime.now,
            assistantMessageID: message.id,
            callID: tool.id,
            error: { type: "unknown", message: "Tool execution interrupted" },
            provider: {
              executed: tool.provider?.executed === true,
              ...(tool.provider?.metadata === undefined ? {} : { metadata: tool.provider.metadata }),
            },
          })
        }
      }
    })

    const awaitToolFibers = (fibers: FiberSet.FiberSet<void, ToolOutputStore.Error>) =>
      Effect.raceFirst(FiberSet.join(fibers), FiberSet.awaitEmpty(fibers))

    // Match V1: declining a user prompt halts the loop instead of becoming model-facing tool output.
    const isUserDeclined = (cause: Cause.Cause<unknown>) =>
      cause.reasons.some(
        (reason) =>
          Cause.isDieReason(reason) &&
          (reason.defect instanceof PermissionV2.DeclinedError || reason.defect instanceof QuestionV2.RejectedError),
      )

    type TurnTransition =
      // Automatic compaction completed; rebuild the request from compacted history.
      | { readonly _tag: "ContinueAfterCompaction"; readonly step: number }
      // Overflow compaction completed; rebuild once through the path without overflow recovery.
      | { readonly _tag: "ContinueAfterOverflowCompaction"; readonly step: number }

    class TurnTransitionError extends Error {
      constructor(readonly transition: TurnTransition) {
        super()
      }
    }

    const continueAfterCompaction = (step: number) => new TurnTransitionError({ _tag: "ContinueAfterCompaction", step })
    const continueAfterOverflowCompaction = (step: number) =>
      new TurnTransitionError({ _tag: "ContinueAfterOverflowCompaction", step })

    const loadSystemContext = (agent: AgentV2.Selection) =>
      Effect.all([systemContext.load(), skillGuidance.load(agent), referenceGuidance.load()], {
        concurrency: "unbounded",
      }).pipe(Effect.map(SystemContext.combine))

    // Deterministic local title from the first eligible promoted input. The
    // projector only applies it while the title is still the creation default,
    // so manual renames win and replay never undoes them. Title work must never
    // block admission or the conversation run.
    const updateDefaultTitle = (session: SessionSchema.Info, promoted: readonly SessionInput.Admitted[]) =>
      Effect.gen(function* () {
        if (session.parentID) return
        const title = promoted
          .map((input) => SessionTitle.suggest(input.prompt))
          .find((suggested) => suggested !== undefined)
        if (!title || !SessionTitle.isDefaultTitle(session.title)) return
        yield* events.publish(SessionEvent.TitleUpdated, {
          sessionID: session.id,
          timestamp: yield* DateTime.now,
          title,
        })
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("failed to update default session title", { error: Cause.squash(cause) }),
        ),
      )

    const runTurnAttemptCore = Effect.fn("SessionRunner.runTurn")(function* (
      sessionID: SessionSchema.ID,
      promotion: SessionInput.Delivery | undefined,
      step: number,
      recoverOverflow?: typeof compaction.compactAfterOverflow,
      state?: { preparing: boolean; inputIDs: SessionMessage.ID[] },
      preventive: boolean = true,
    ) {
      const session = yield* getSession(sessionID)
      if (session.location.directory !== location.directory || session.location.workspaceID !== location.workspaceID)
        return yield* Effect.interrupt
      const selected = promotion
        ? yield* SessionInput.pendingForTurn(db, session.id, promotion, yield* EventV2.latestSequence(db, session.id))
        : []
      if (state) state.inputIDs = selected
      if (state && !state.inputIDs.length) {
        const inputID = yield* SessionInput.latestPromoted(db, session.id)
        if (inputID) state.inputIDs = [inputID]
      }
      const agent = yield* agents.select(session.agent)
      const initialized = yield* SessionContextEpoch.initialize(db, loadSystemContext(agent), session.id)
      const toolFibers = yield* FiberSet.make<void, ToolOutputStore.Error>()
      let needsContinuation = false
      let currentStep = step
      let promotedChain = false
      const parent = session.parentID ? yield* store.get(session.parentID) : undefined
      const parentAgent = parent?.agent ? yield* agents.get(parent.agent) : undefined
      const delegationRules = {
        parent: parentAgent?.permissions ?? [],
        child: agent.info?.permissions ?? [],
        location: [],
      }
      const delegationOpen = yield* DelegationGate.promote(session.id, delegationRules)
      if (promotion && delegationOpen) {
        const promoted = yield* SessionInput.promoteSelected(db, events, session.id, selected)
        if (promoted.length > 0) {
          promotedChain = true
          if (state) state.inputIDs = promoted.map((input) => input.id)
          currentStep = 1
          yield* updateDefaultTitle(session, promoted)
        }
      }
      const originInputs = yield* Effect.forEach(state?.inputIDs ?? [], (id) => SessionInput.find(db, id))
      const executionOrigin = SessionExecutionOrigin.fromInputs(
        originInputs.filter((input): input is NonNullable<typeof input> => input !== undefined),
      )
      const system =
        initialized ?? (yield* SessionContextEpoch.prepare(db, events, loadSystemContext(agent), session.id))
      const model = yield* models.resolve(session)
      // The reader is opened per provider turn: it fixes the compaction boundary
      // and the upper sequence, so the pages read here describe the same window
      // as the single read they replace and stay consistent while the turn runs.
      const reader = yield* SessionHistory.openReader(db, session.id, system.baselineSeq)
      const context = yield* SessionRunnerContext.build(db, reader, model)
      const turnContext = yield* systemContext.loadTurn({
        sessionID: session.id,
        directory: session.location.directory,
        text: context.lastUserText,
        permissions: agent.info?.permissions ?? [],
      })
      const isLastStep = agent.info?.steps !== undefined && currentStep >= agent.info.steps
      const delegationScope = yield* DelegationGate.scope(session.id)
      const toolMaterialization = isLastStep
        ? undefined
        : yield* tools.materialize(delegationScope ?? agent.info?.permissions, { verifiableOnly: delegationScope !== undefined })
      const promptCacheKey = /^ses_[0-9a-f]{64}$/.test(session.id) ? session.id.slice(4) : session.id
      const http = {
        headers: {
          "x-session-affinity": session.id,
          "X-Session-Id": session.id,
          ...(session.parentID ? { "x-parent-session-id": session.parentID } : {}),
        },
      }
      const systemParts = [agent.info?.system, system.baseline, ...turnContext]
        .filter((part): part is string => part !== undefined && part.length > 0)
        .map(SystemPart.make)
      const messages = [...context.messages, ...(isLastStep ? [Message.assistant(MAX_STEPS_PROMPT)] : [])]
      const definitions = toolMaterialization?.definitions ?? []
      // The catalog output limit alone is not a usable reserve: a model that declares the same limit
      // for context and output would leave the input no room. The effective output also bounds the
      // request body, so the reserve the trigger computes is the limit the provider actually receives.
      const output = SessionRunnerModel.outputTokens(model)
      // The request is sized before it is built, so a request that would be
      // compacted is never assembled.
      const estimated = SessionCompaction.estimateRequest({ system: systemParts, messages, tools: definitions })
      if (
        preventive &&
        (yield* compaction.compactIfNeeded({
          sessionID: session.id,
          model,
          reader,
          http,
          output,
          estimated,
        }))
      )
        return yield* Effect.die(continueAfterCompaction(currentStep))
      const request = LLM.request({
        model,
        http,
        providerOptions: { openai: { promptCacheKey } },
        system: systemParts,
        messages,
        tools: definitions,
        toolChoice: isLastStep ? "none" : undefined,
        generation: { maxTokens: output },
      })
      const startSnapshot = yield* snapshots.capture()
      const publisher = createLLMEventPublisher(events, {
        sessionID: session.id,
        agent: agent.id,
        ...(context.lastUserMessageID ? { parentID: context.lastUserMessageID } : {}),
        ...(executionOrigin?.origin ? { origin: executionOrigin.origin } : {}),
        model: {
          id: ModelV2.ID.make(model.id),
          providerID: ProviderV2.ID.make(model.provider),
          ...(session.model?.variant === undefined ? {} : { variant: session.model.variant }),
        },
        snapshot: startSnapshot,
      })
      const withPublication = Semaphore.makeUnsafe(1).withPermit
      const publish = (event: LLMEvent, outputPaths: ReadonlyArray<string> = []) =>
        withPublication(publisher.publish(event, outputPaths))
      if (state) state.preparing = false
      let overflowFailure: ProviderErrorEvent | undefined
      const providerStream = llm.stream(request).pipe(
        Stream.runForEach((event) =>
          Effect.gen(function* () {
            if (overflowFailure || publisher.hasProviderError()) return
            if (LLMEvent.is.providerError(event)) {
              if (isContextOverflowFailure(event) && !publisher.hasAssistantStarted()) {
                overflowFailure = event
                return
              }
            }
            yield* publish(event)
            if (event.type !== "tool-call" || event.providerExecuted) return
            if (!toolMaterialization) {
              yield* withPublication(publisher.failUnsettledTools("Tools are disabled after the maximum agent steps"))
              return
            }
            needsContinuation = true
            const assistantMessageID = yield* publisher.assistantMessageID(event.id)
            yield* Effect.uninterruptibleMask((restore) =>
              restore(
                toolMaterialization.settle({
                  sessionID: session.id,
                  agent: agent.id,
                  assistantMessageID,
                  call: event,
                }).pipe(
                  Effect.provideService(SessionExecutionOrigin.Current, executionOrigin),
                  Effect.provideService(ToolProgress, (checkpoint) => withPublication(Effect.gen(function* () {
                    yield* events.publish(SessionEvent.Tool.Progress, {
                      ...checkpoint,
                      sessionID: session.id,
                      timestamp: yield* DateTime.now,
                      assistantMessageID,
                      callID: event.id,
                      ...(executionOrigin?.origin ? { origin: executionOrigin.origin } : {}),
                    })
                  }))),
                ),
              ).pipe(
                Effect.flatMap((settlement) =>
                  publish(
                    LLMEvent.toolResult({
                      id: event.id,
                      name: event.name,
                      result: settlement.result,
                      output: settlement.output,
                    }),
                    settlement.outputPaths ?? [],
                  ),
                ),
              ),
            ).pipe(FiberSet.run(toolFibers))
          }),
        ),
        Effect.ensuring(withPublication(publisher.flush())),
      )

      return yield* Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const stream = yield* restore(providerStream).pipe(Effect.exit)
          const failure =
            stream._tag === "Failure" ? Option.getOrUndefined(Cause.findErrorOption(stream.cause)) : undefined
          if (
            recoverOverflow &&
            !publisher.hasAssistantStarted() &&
            isContextOverflowFailure(overflowFailure ?? failure) &&
            (yield* restore(recoverOverflow({ sessionID: session.id, model, reader, http, output, estimated })))
          )
            return yield* Effect.die(continueAfterOverflowCompaction(currentStep))
          if (overflowFailure) yield* publish(overflowFailure)
          const llmFailure = failure instanceof LLMError ? failure : undefined
          if (llmFailure && !publisher.hasProviderError()) {
            yield* withPublication(publisher.failUnsettledTools("Provider did not return a tool result", true))
            yield* withPublication(publisher.failAssistant(toFailure(llmFailure)))
          }
          if (stream._tag === "Failure" && Cause.hasInterrupts(stream.cause)) yield* FiberSet.clear(toolFibers)
          const waited = yield* restore(
            awaitToolFibers(toolFibers).pipe(Effect.timeoutOption(toolSettlementTimeout())),
          ).pipe(Effect.exit)
          if (waited._tag === "Success" && waited.value._tag === "None") {
            yield* FiberSet.clear(toolFibers)
            yield* withPublication(publisher.failUnsettledTools("Tool execution timed out"))
            yield* withPublication(publisher.failAssistant({ type: "unknown", message: "Tool execution timed out" }))
            return { needsContinuation: false, step: currentStep, origin: executionOrigin, promoted: promotedChain }
          }
          const settled = waited._tag === "Failure" ? waited : Exit.succeed(undefined)
          if (settled._tag === "Failure" && isUserDeclined(settled.cause)) {
            yield* FiberSet.clear(toolFibers)
            yield* withPublication(publisher.failUnsettledTools("Tool execution interrupted"))
            return yield* Effect.interrupt
          }
          if (
            (stream._tag === "Failure" && Cause.hasInterrupts(stream.cause)) ||
            (settled._tag === "Failure" && Cause.hasInterrupts(settled.cause))
          ) {
            yield* FiberSet.clear(toolFibers)
            yield* withPublication(publisher.failUnsettledTools("Tool execution interrupted"))
            if (publisher.hasActiveAssistant())
              yield* withPublication(publisher.failAssistant({ type: "unknown", message: "Provider turn interrupted" }))
          }
          if (settled._tag === "Failure" && !Cause.hasInterrupts(settled.cause)) {
            const failure = Cause.squash(settled.cause)
            const message = failure instanceof Error ? failure.message : String(failure)
            yield* withPublication(publisher.failUnsettledTools(`Tool execution failed: ${message}`))
          }
          const stepSettlement = publisher.stepSettlement()
          if (stepSettlement && !publisher.hasProviderError()) {
            const endSnapshot = yield* snapshots.capture()
            const files =
              startSnapshot && endSnapshot
                ? yield* snapshots
                    .files({ from: startSnapshot, to: endSnapshot })
                    .pipe(Effect.catch(() => Effect.succeed(undefined)))
                : undefined
            yield* withPublication(
              events.publish(SessionEvent.Step.Ended, {
                sessionID: session.id,
                timestamp: yield* DateTime.now,
                assistantMessageID: yield* publisher.startAssistant(),
                finish: stepSettlement.finish,
                cost: 0,
                tokens: stepSettlement.tokens,
                snapshot: endSnapshot,
                files,
              }),
            )
          }
          if (publisher.hasProviderError())
            yield* withPublication(publisher.failUnsettledTools("Tool execution interrupted"))
          if (stream._tag === "Success" && !publisher.hasProviderError())
            yield* withPublication(publisher.failUnsettledTools("Provider did not return a tool result", true))
          if (stream._tag === "Failure") return yield* Effect.failCause(stream.cause)
          if (settled._tag === "Failure" && Cause.hasInterrupts(settled.cause))
            return yield* Effect.failCause(settled.cause)
          return {
            needsContinuation: !publisher.hasProviderError() && needsContinuation,
            step: currentStep,
            origin: executionOrigin,
            promoted: promotedChain,
          }
        }),
      )
    }, Effect.scoped)
    const runTurnAttempt = (
      sessionID: SessionSchema.ID,
      promotion: SessionInput.Delivery | undefined,
      step: number,
      recoverOverflow?: typeof compaction.compactAfterOverflow,
      preventive: boolean = true,
    ) => {
      const state: { preparing: boolean; inputIDs: SessionMessage.ID[] } = { preparing: true, inputIDs: [] }
      return runTurnAttemptCore(sessionID, promotion, step, recoverOverflow, state, preventive).pipe(
        Effect.tapCause((cause) => {
          if (!state.preparing || !state.inputIDs.length || Cause.hasInterrupts(cause)) return Effect.void
          const failure = Cause.squash(cause)
          if (failure instanceof TurnTransitionError) return Effect.void
          const code = failure instanceof SessionRunnerModel.ModelUnavailableError ? "model-unavailable"
            : failure instanceof SessionRunnerModel.VariantUnavailableError ? "variant-unavailable"
            : failure instanceof SessionRunnerModel.UnsupportedApiError ? "unsupported-api"
            : failure instanceof SessionRunnerModel.ModelNotSelectedError ? "model-not-selected"
            : "preparation-failed"
          const message = code === "model-unavailable" ? "The selected model is unavailable. Choose another available model."
            : code === "variant-unavailable" ? "The selected model variant is unavailable. Choose another variant or model."
            : code === "unsupported-api" ? "The selected model does not support this chat. Choose another model."
            : code === "model-not-selected" ? "No model is available. Connect a provider and select a model."
            : "Unable to prepare this turn. Check the session configuration and try again."
          return Effect.gen(function* () {
            yield* events.publish(SessionEvent.PreparationFailed, {
              sessionID, timestamp: yield* DateTime.now, messageID: SessionMessage.ID.create(), inputIDs: state.inputIDs, code, message,
            })
          })
        }),
      )
    }
    type TurnResult = {
      readonly needsContinuation: boolean
      readonly step: number
      readonly origin: SessionExecutionOrigin.ContextValue | undefined
      readonly promoted: boolean
    }
    type RunTurn = (
      sessionID: SessionSchema.ID,
      promotion: SessionInput.Delivery | undefined,
      step: number,
    ) => Effect.Effect<TurnResult, RunError>

    const runAfterOverflowCompaction: RunTurn = Effect.fnUntraced(function* (sessionID, promotion, step) {
      return yield* runTurnAttempt(sessionID, promotion, step).pipe(
        Effect.catchDefect(
          Effect.fnUntraced(function* (defect) {
            if (!(defect instanceof TurnTransitionError)) return yield* Effect.die(defect)
            if (defect.transition._tag === "ContinueAfterOverflowCompaction")
              return yield* Effect.die("Post-compaction provider attempt cannot recover another overflow")
            yield* Effect.yieldNow
            return yield* runAfterOverflowCompaction(sessionID, undefined, defect.transition.step)
          }),
        ),
      )
    })

    // A turn that already rebuilt itself through an estimated compaction does not run the
    // estimated trigger again in the same drain: repeating it could only cycle without progress.
    // Provider-reported overflow recovery stays available.
    const runTurnAfterCompaction: RunTurn = Effect.fnUntraced(function* (sessionID, promotion, step) {
      return yield* runTurnAttempt(sessionID, promotion, step, compaction.compactAfterOverflow, false).pipe(
        Effect.catchDefect(
          Effect.fnUntraced(function* (defect) {
            if (!(defect instanceof TurnTransitionError)) return yield* Effect.die(defect)
            if (defect.transition._tag === "ContinueAfterOverflowCompaction")
              return yield* Effect.die("Post-compaction provider attempt cannot recover another overflow")
            return yield* Effect.die("Post-compaction provider attempt cannot start another estimated compaction")
          }),
        ),
      )
    })

    const runTurn: RunTurn = Effect.fnUntraced(function* (sessionID, promotion, step) {
      return yield* runTurnAttempt(sessionID, promotion, step, compaction.compactAfterOverflow).pipe(
        Effect.catchDefect(
          Effect.fnUntraced(function* (defect) {
            if (!(defect instanceof TurnTransitionError)) return yield* Effect.die(defect)
            yield* Effect.yieldNow
            if (defect.transition._tag === "ContinueAfterOverflowCompaction")
              return yield* runAfterOverflowCompaction(sessionID, undefined, defect.transition.step)
            return yield* runTurnAfterCompaction(sessionID, undefined, defect.transition.step)
          }),
        ),
      )
    })

    const run = Effect.fn("SessionRunner.run")(function* (input: {
      readonly sessionID: SessionSchema.ID
      readonly force: boolean
    }) {
      const hasSteer = yield* SessionInput.hasPending(db, input.sessionID, "steer")
      const hasQueue = hasSteer ? false : yield* SessionInput.hasPending(db, input.sessionID, "queue")
      if (!input.force && !hasSteer && !hasQueue) return
      if (!(yield* DelegationGate.continueDrain(input.sessionID))) return
      yield* DelegationGate.noteStarted(input.sessionID)
      yield* events.publish(SessionStatusEvent.Status, {
        sessionID: input.sessionID,
        status: { type: "busy" },
      })
      yield* Effect.onExit(
        Effect.gen(function* () {
          yield* failInterruptedTools(input.sessionID)
          let promotion: SessionInput.Delivery | undefined = hasSteer ? "steer" : hasQueue ? "queue" : undefined
          let shouldRun = input.force || hasSteer || hasQueue
          let lastOrigin: SessionExecutionOrigin.ContextValue | undefined
          while (shouldRun) {
            let needsContinuation = true
            let step = 1
            while (needsContinuation) {
              const result = yield* runTurn(input.sessionID, promotion, step)
              if (result.promoted) lastOrigin = result.origin
              needsContinuation = result.needsContinuation
              step = result.step + 1
              promotion = "steer"
              if (!needsContinuation) needsContinuation = yield* SessionInput.hasPending(db, input.sessionID, "steer")
            }
            const steered = yield* SessionInput.hasPending(db, input.sessionID, "steer")
            const queued = steered ? false : yield* SessionInput.hasPending(db, input.sessionID, "queue")
            if (steered || queued) {
              shouldRun = true
              promotion = steered ? "steer" : "queue"
              continue
            }
            const admitted = yield* idleBoundary.observe({
              sessionID: input.sessionID,
              ...(lastOrigin ? { origin: lastOrigin } : {}),
            })
            if (!admitted) {
              shouldRun = false
              continue
            }
            const steeredAfter = yield* SessionInput.hasPending(db, input.sessionID, "steer")
            const queuedAfter = steeredAfter ? false : yield* SessionInput.hasPending(db, input.sessionID, "queue")
            shouldRun = steeredAfter || queuedAfter
            promotion = steeredAfter ? "steer" : "queue"
          }
        }),
        (exit) =>
          DelegationGate.noteSettled(input.sessionID, {
            interrupted: Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause),
          }).pipe(
            Effect.andThen(
              events.publish(SessionStatusEvent.Status, {
                sessionID: input.sessionID,
                status: { type: "idle" },
              }),
            ),
          ),
      )
    })

    return Service.of({
      run: (input) =>
        Effect.acquireUseRelease(
          systemContext.setActivity({ sessionID: input.sessionID, active: true }),
          () => run(input),
          () => systemContext.setActivity({ sessionID: input.sessionID, active: false }),
        ),
      compact: (input) =>
        Effect.gen(function* () {
          const session = yield* store.get(input.sessionID)
          if (!session) return "ambiguous" as const
          if (
            session.location.directory !== location.directory ||
            session.location.workspaceID !== location.workspaceID
          )
            return "ambiguous" as const
          const resolved = yield* models.resolve(session).pipe(Effect.option)
          if (resolved._tag === "None") return "unavailable" as const
          const epoch = yield* db
            .select({ baselineSeq: SessionContextEpochTable.baseline_seq })
            .from(SessionContextEpochTable)
            .where(eq(SessionContextEpochTable.session_id, session.id))
            .get()
            .pipe(Effect.orDie)
          const reader = yield* SessionHistory.openReader(db, session.id, epoch?.baselineSeq ?? 0)
          return yield* SessionCompaction.make({
            events,
            llm,
            config: yield* config.entries(),
            db,
          }).compactManual({
            sessionID: session.id,
            model: resolved.value,
            reader,
            http: {
              headers: {
                "x-session-affinity": session.id,
                "X-Session-Id": session.id,
              },
            },
            output: SessionRunnerModel.outputTokens(resolved.value),
            estimated: 0,
            owns: input.owns,
            ...(input.operation ? { operation: input.operation } : {}),
          }).pipe(Effect.catchTag("Session.MessageDecodeError", () => Effect.succeed("ambiguous" as const)))
        }),
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [
    EventV2.node,
    llmClient,
    AgentV2.node,
    ToolRegistry.node,
    SessionRunnerModel.node,
    SessionStore.node,
    Location.node,
    SystemContextRegistry.node,
    SkillGuidance.node,
    ReferenceGuidance.node,
    Config.node,
    Snapshot.node,
    Database.node,
    SessionIdleBoundary.node,
  ],
})
