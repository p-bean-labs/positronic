export * as SessionCompaction from "./compaction"

import { LLM, LLMError, LLMEvent, Message, type LLMRequest, type Model } from "@opencode-ai/llm"
import { DateTime, Effect, Stream } from "effect"
import type { Config } from "../config"
import type { Database } from "../database/database"
import type { EventV2 } from "../event"
import { SessionEvent } from "./event"
import { SessionHistory } from "./history"
import { SessionMessage } from "./message"
import { SessionSchema } from "./schema"
import { SessionOperation } from "@opencode-ai/schema/session-operation"
import { SessionOperationStore } from "./operation"
import { SessionSummary } from "./summary"
import { Token } from "../util/token"

type DatabaseService = Database.Interface["db"]

const DEFAULT_BUFFER = 20_000
const DEFAULT_KEEP_TOKENS = 8_000
const TOOL_OUTPUT_MAX_CHARS = 2_000
const SUMMARY_OUTPUT_TOKENS = 4_096
const MANUAL_SUMMARY_OUTPUT_TOKENS = 8_192
/** The minimum time between two progress updates of one compaction. */
const PROGRESS_INTERVAL = 100
/** The maximum size of one progress update of one compaction. */
const PROGRESS_CHUNK = 4_000
const SUMMARY_UPDATE_INSTRUCTIONS = `The <prior-summary> summarizes everything that happened before the <conversation>. Construct a new summary that combines both. The <prior-summary> is discarded after this: anything you do not carry into the new summary is lost.

When combining:
- Carry forward objectives, constraints, user directives, decisions, and parallel workstreams from the <prior-summary> even when the <conversation> does not mention them. Drop only what is finished and no longer needed.
- The <conversation> is more recent than the <prior-summary>. Where they conflict, the conversation wins: state the corrected fact and drop the old claim.
- Add new progress, decisions, constraints, and context from the conversation.
- Move completed work from "Active" to "Completed".
- If a blocker has been resolved, update the summary to reflect that while keeping any details still needed to continue the work.
- Update "Objective" and "Next Move" to reflect the current work state.`

type Settings = {
  readonly auto: boolean
  readonly buffer: number
  readonly tokens: number
}

type Dependencies = {
  readonly events: EventV2.Interface
  readonly llm: {
    readonly stream: (request: LLMRequest) => Stream.Stream<LLMEvent, LLMError>
  }
  readonly config: readonly Config.Entry[]
  readonly db: DatabaseService
}

type Input = {
  readonly sessionID: SessionSchema.ID
  readonly model: Model
  /** Reader over the same window the request was built from. */
  readonly reader: SessionHistory.Reader
  readonly http: LLMRequest["http"]
  readonly output: number
  /** Estimated tokens of the request that was about to be sent. */
  readonly estimated: number
  /** When false, a summary that already came back is discarded instead of published. */
  readonly owns?: Effect.Effect<boolean>
  /** The admission of the operator intent, when the compaction carries one. */
  readonly operation?: SessionOperation.Admission
}

type Refusal = {
  readonly cause: "failed" | "invalid" | "unavailable"
  readonly detail: SessionOperation.FailureDetail
  readonly draft?: string
}

export type ManualOutcome = "compacted" | "empty" | "unavailable" | "ambiguous" | "failed" | "lost" | Refusal

const insufficientBudget = { cause: "unavailable", detail: "insufficient-budget" } as const

/** The request of one summary. */
type SummaryInput = {
  readonly sessionID: SessionSchema.ID
  readonly model: Model
  readonly http: LLMRequest["http"]
  readonly output: number
  readonly reason: "auto" | "manual"
  readonly selected: { readonly head: string; readonly recent: string }
  readonly previousSummary?: string
  readonly previousRecent?: string
  readonly owns?: Effect.Effect<boolean>
  readonly operation?: SessionOperation.Admission
}

/** JSON length of one value, matching `JSON.stringify(value).length`. */
const jsonLength = (value: unknown) => {
  const encoded = JSON.stringify(value)
  return encoded === undefined ? 4 : encoded.length
}

/** JSON length of an array, matching `JSON.stringify(array).length`. */
const arrayLength = (items: readonly unknown[]) =>
  items.length === 0 ? 2 : 2 + items.reduce<number>((total, item) => total + jsonLength(item), 0) + items.length - 1

/**
 * Estimate the tokens of a provider request without serializing it whole.
 *
 * The result matches `Token.estimate(JSON.stringify({system, messages, tools}))`,
 * but one element is serialized at a time, so the request is never held as a
 * second full copy of the context.
 */
export const estimateRequest = (request: {
  readonly system: readonly unknown[]
  readonly messages: readonly unknown[]
  readonly tools: readonly unknown[]
}) =>
  Token.estimateLength(
    10 + arrayLength(request.system) + 12 + arrayLength(request.messages) + 9 + arrayLength(request.tools) + 1,
  )

const truncate = (value: string) =>
  value.length <= TOOL_OUTPUT_MAX_CHARS ? value : `${value.slice(0, TOOL_OUTPUT_MAX_CHARS)}\n[truncated]`

export const serializeToolContent = (content: SessionMessage.ToolStateCompleted["content"]) =>
  content
    .map((item) =>
      item.type === "text" ? item.text : `[Attached ${item.mime}${item.name === undefined ? "" : `: ${item.name}`}]`,
    )
    .join("\n")

const serialize = (message: SessionMessage.Message) => {
  if (message.type === "user") {
    const files = message.files?.map((file) => `[Attached ${file.mime}: ${file.name ?? file.uri}]`) ?? []
    return [`[User]: ${message.text}`, ...files].join("\n")
  }
  if (message.type === "assistant") {
    return message.content
      .flatMap((part) => {
        if (part.type === "text") return [`[Assistant]: ${part.text}`]
        if (part.type === "reasoning") return part.text ? [`[Assistant reasoning]: ${part.text}`] : []
        const input = typeof part.state.input === "string" ? part.state.input : JSON.stringify(part.state.input)
        if (part.state.status === "completed")
          return [
            `[Assistant tool call]: ${part.name}(${input})`,
            `[Tool result]: ${truncate(serializeToolContent(part.state.content))}`,
          ]
        if (part.state.status === "error")
          return [`[Assistant tool call]: ${part.name}(${input})`, `[Tool error]: ${part.state.error.message}`]
        return [`[Assistant tool call]: ${part.name}(${input})`]
      })
      .join("\n")
  }
  if (message.type === "system") return `[System update]: ${message.text}`
  if (message.type === "synthetic") return `[Synthetic context]: ${message.text}`
  if (message.type === "shell") return `[Shell]: ${message.command}\n${truncate(message.output)}`
  return ""
}

const settings = (documents: readonly Config.Entry[]) => {
  const configured = documents
    .filter((entry): entry is Config.Document => entry.type === "document")
    .flatMap((entry) => (entry.info.compaction ? [entry.info.compaction] : []))
  return configured.reduce<Settings>(
    (result, current) => ({
      auto: current.auto ?? result.auto,
      buffer: current.buffer ?? result.buffer,
      tokens: current.keep?.tokens ?? result.tokens,
    }),
    { auto: true, buffer: DEFAULT_BUFFER, tokens: DEFAULT_KEEP_TOKENS },
  )
}

/**
 * The conversation the summary is built from.
 *
 * The window is read again through the same reader, so the summary sees the
 * same messages the request was built from without the request having to keep
 * them alive.
 */
const view = Effect.fnUntraced(function* (db: DatabaseService, reader: SessionHistory.Reader) {
  const conversation: string[] = []
  let summary: SessionMessage.Compaction | undefined
  yield* SessionHistory.forEachEntryPage(db, reader, SessionHistory.PageSize, (page) =>
    Effect.sync(() => {
      for (const entry of page) {
        if (entry.message.type === "compaction") {
          if (summary === undefined) summary = entry.message
          continue
        }
        const text = serialize(entry.message)
        if (text) conversation.push(text)
      }
    }),
  )
  return { conversation, summary }
})

const select = (
  conversation: readonly string[],
  tokens: number,
): { readonly head: string; readonly recent: string } | undefined => {
  if (conversation.length === 0) return
  let total = 0
  let split = conversation.length
  for (let index = conversation.length - 1; index >= 0; index--) {
    const next = total + Token.estimate(conversation[index]!)
    if (next > tokens) break
    total = next
    split = index
  }
  return {
    head: conversation.slice(0, split).join("\n\n"),
    recent: conversation.slice(split).join("\n\n"),
  }
}

/**
 * Manual selection keeps a whole trailing message when the automatic tail
 * would otherwise absorb the entire conversation.
 * A single message is summarized whole and leaves an empty tail.
 */
export const selectManual = (conversation: readonly string[], tokens: number) => {
  const automatic = select(conversation, tokens)
  if (!automatic) return
  if (automatic.head.length > 0) return automatic
  if (conversation.length === 1) return { head: conversation[0]!, recent: "" }
  return {
    head: conversation.slice(0, -1).join("\n\n"),
    recent: conversation[conversation.length - 1]!,
  }
}

export const buildPrompt = (input: {
  readonly previousSummary?: string
  readonly context: readonly string[]
  readonly manual?: boolean
}) => {
  const conversation = `Here is the conversation so far:\n\n<conversation>\n${input.context.join("\n\n")}\n</conversation>`
  const guidance = input.manual ? SessionSummary.GUIDANCE : SessionSummary.TEMPLATE
  if (!input.previousSummary)
    return [
      conversation,
      "Create a new anchored summary from the conversation history in the <conversation> tags above so another coding agent can continue the work.",
      guidance,
    ].join("\n\n")
  return [
    conversation,
    `Here is the summary of the conversation before the <conversation> above:\n\n<prior-summary>\n${input.previousSummary}\n</prior-summary>`,
    input.manual ? SessionSummary.UPDATE_GUIDANCE : SUMMARY_UPDATE_INSTRUCTIONS,
    guidance,
  ].join("\n\n")
}

export const make = (dependencies: Dependencies) => {
  const config = settings(dependencies.config)
  /**
   * The run of the provider that writes the summary.
   *
   * The progress of the provider is transient. It is published in bounded
   * updates, so the stream does not carry one event per token, and every
   * update carries the revision of the operation and the number of
   * characters published so far. A client ignores a duplicate and notices a
   * gap with those two numbers.
   */
  const summarize = Effect.fnUntraced(function* (
    input: SummaryInput,
    messageID: SessionMessage.ID,
    prompt: string,
    summaryOutput: number,
  ) {
    const chunks: string[] = []
    let failed = false
    let filtered = false
    let toolCall = false
    let truncated = false
    let completed = false
    let published = ""
    let pending = ""
    let revision = 0
    let lastPublished = 0

    const publishProgress = Effect.fnUntraced(function* (text: string) {
      revision += 1
      published += text
      if (input.operation)
        SessionOperationStore.track(input.operation.id, {
          revision,
          offset: published.length,
          text: published,
        })
      yield* dependencies.events.publish(SessionEvent.Compaction.Delta, {
        sessionID: input.sessionID,
        messageID,
        timestamp: yield* DateTime.now,
        text,
        revision,
        offset: published.length,
        ...(input.operation ? { operation: input.operation } : {}),
      })
    })

    const flushProgress = Effect.fnUntraced(function* (limit: number) {
      if (pending.length === 0) return
      const chunk = pending.slice(0, limit)
      pending = pending.slice(chunk.length)
      yield* publishProgress(chunk)
    })

    const streamError = yield* dependencies.llm
      .stream(
        LLM.request({
          model: input.model,
          // Defaults and variant overlays must not replace the manual budget or
          // reintroduce an output field removed by a protocol adapter.
          http:
            input.reason === "manual"
              ? { ...input.http, bodyOverlayOmit: ["max_tokens", "max_completion_tokens", "max_output_tokens"] }
              : input.http,
          messages: [Message.user(prompt)],
          tools: [],
          generation: { maxTokens: summaryOutput },
        }),
      )
      .pipe(
        Stream.runForEach((event) => {
          if (LLMEvent.is.providerError(event)) failed = true
          if (LLMEvent.is.toolCall(event) || LLMEvent.is.toolInputStart(event)) toolCall = true
          if (LLMEvent.is.finish(event)) {
            failed ||= event.reason === "error" && input.reason === "manual"
            filtered ||= event.reason === "content-filter"
            toolCall ||= event.reason === "tool-calls"
            truncated ||= event.reason === "length"
            completed ||= !event.incomplete && (event.reason === "stop" || event.reason === "unknown")
          }
          if (!LLMEvent.is.textDelta(event)) return Effect.void
          chunks.push(event.text)
          if (input.reason !== "manual") return Effect.void
          pending += event.text
          // The frequency and the size of an update are bounded, so a fast
          // provider does not flood the stream and a slow one still shows
          // its progress.
          if (Date.now() - lastPublished < PROGRESS_INTERVAL && pending.length <= PROGRESS_CHUNK) return Effect.void
          lastPublished = Date.now()
          return flushProgress(PROGRESS_CHUNK)
        }),
        Effect.as(undefined),
        Effect.catchTag("LLM.Error", (error) => Effect.succeed(error)),
      )
    // The run is over, so the rest of the text leaves in full.
    while (pending.length > 0) yield* flushProgress(PROGRESS_CHUNK)
    if (failed || (streamError && (!streamError.streamReadFailure || input.reason === "auto"))) return "failed" as const
    if (input.reason === "manual") {
      if (filtered) return { cause: "failed", detail: "content-filter" } as const
      if (toolCall) return { cause: "failed", detail: "tool-calls" } as const
      if (truncated) {
        if (input.owns && !(yield* input.owns)) return "lost" as const
        return { cause: "failed", detail: "truncated", draft: chunks.join("") } as const
      }
      if (!completed) return { cause: "failed", detail: "incomplete" } as const
    }
    const text = chunks.join("")
    const summary = input.reason === "manual" ? SessionSummary.usableText(text) : text.trim()
    if (!summary) {
      if (input.reason === "manual") return { cause: "invalid", detail: "unusable-summary" } as const
      return "failed" as const
    }
    // The commit point. The ownership is read right before the publication
    // and the publication cannot be interrupted, so an owner that lost the
    // session cannot publish a boundary and a late interruption cannot undo
    // a boundary that was already committed.
    return yield* Effect.uninterruptible(
      Effect.gen(function* () {
        if (input.owns && !(yield* input.owns)) return "lost" as const
        yield* dependencies.events.publish(SessionEvent.Compaction.Ended, {
          sessionID: input.sessionID,
          messageID,
          timestamp: yield* DateTime.now,
          reason: input.reason,
          text: summary,
          recent: input.selected.recent,
          ...(input.operation ? { operation: input.operation } : {}),
        })
        return "ok" as const
      }),
    )
  })
  const requestSummary = Effect.fn("SessionCompaction.requestSummary")(function* (input: SummaryInput) {
    const routeContext = input.model.route.defaults.limits?.context
    const modelContext = input.model.defaults?.limits?.context
    const context =
      input.reason === "manual" && modelContext !== undefined
        ? Math.min(modelContext, routeContext ?? modelContext)
        : routeContext
    if (context === undefined || context <= 0 || (input.reason === "manual" && !Number.isFinite(context)))
      return input.reason === "manual" ? insufficientBudget : ("unavailable" as const)
    const prompt = buildPrompt({
      previousSummary: input.previousSummary,
      manual: input.reason === "manual",
      context: [input.previousRecent ?? "", input.selected.head].filter(Boolean),
    })
    const headroom = context - Token.estimate(prompt)
    const minimum =
      input.reason === "manual"
        ? Math.min(input.output, SUMMARY_OUTPUT_TOKENS)
        : Math.min(input.output || SUMMARY_OUTPUT_TOKENS, SUMMARY_OUTPUT_TOKENS)
    if (headroom < minimum || (input.reason === "manual" && !(minimum > 0)))
      return input.reason === "manual" ? insufficientBudget : ("unavailable" as const)
    const summaryOutput =
      input.reason === "manual" ? Math.min(MANUAL_SUMMARY_OUTPUT_TOKENS, input.output, Math.floor(headroom)) : minimum
    const messageID = SessionMessage.ID.create()
    yield* dependencies.events.publish(SessionEvent.Compaction.Started, {
      sessionID: input.sessionID,
      messageID,
      timestamp: yield* DateTime.now,
      reason: input.reason,
      ...(input.operation ? { operation: input.operation } : {}),
    })
    // The progress of the provider lives only while the run is alive, so the
    // release happens whatever the outcome and a finished operation never
    // serves a stale draft.
    return yield* Effect.ensuring(
      summarize(input, messageID, prompt, summaryOutput),
      Effect.sync(() => {
        if (input.operation) SessionOperationStore.release(input.operation.id)
      }),
    )
  })
  const compact = Effect.fn("SessionCompaction.compact")(function* (input: Input) {
    const window = yield* view(dependencies.db, input.reader)
    const selected = select(window.conversation, config.tokens)
    const previousSummary = window.summary
    if (!selected || (selected.head.length === 0 && previousSummary === undefined)) return false
    const outcome = yield* requestSummary({
      sessionID: input.sessionID,
      model: input.model,
      http: input.http,
      output: input.output,
      reason: "auto",
      selected,
      previousSummary: previousSummary?.summary,
      previousRecent: previousSummary?.recent,
      owns: input.owns,
    })
    return outcome === "ok"
  })
  const compactManual = Effect.fn("SessionCompaction.compactManual")(function* (input: Input) {
    const window = yield* view(dependencies.db, input.reader)
    if (window.conversation.length === 0) return "empty" as const
    const selected = selectManual(window.conversation, config.tokens)
    if (!selected || selected.head.length === 0) return "empty" as const
    const outcome = yield* requestSummary({
      sessionID: input.sessionID,
      model: input.model,
      http: input.http,
      output: input.output,
      reason: "manual",
      selected,
      previousSummary: window.summary?.summary,
      previousRecent: window.summary?.recent,
      owns: input.owns,
      ...(input.operation ? { operation: input.operation } : {}),
    })
    if (outcome === "ok") return "compacted" as const
    return outcome
  })
  const compactAfterOverflow = Effect.fn("SessionCompaction.compactAfterOverflow")(function* (input: Input) {
    return yield* compact(input)
  })
  const compactIfNeeded = Effect.fn("SessionCompaction.compactIfNeeded")(function* (input: Input) {
    if (!config.auto) return false
    const context = input.model.route.defaults.limits?.context
    // An unknown window cannot size a reserve, so the estimated trigger stays closed for this
    // combination and only provider-reported overflow recovery remains.
    if (context === undefined || context <= 0) return false
    const available = context - Math.max(input.output, config.buffer)
    if (available <= 0) {
      yield* Effect.logWarning("compaction trigger suspended: the output reserve does not fit the context window", {
        sessionID: input.sessionID,
        model: input.model.id,
        context,
        output: input.output,
        buffer: config.buffer,
      })
      return false
    }
    if (input.estimated <= available) return false
    return yield* compact(input)
  })
  return {
    compactIfNeeded,
    compactAfterOverflow,
    compactManual,
  }
}
