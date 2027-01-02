import type {
  Message,
  Agent,
  Provider,
  Session,
  Part,
  ToolPart,
  AssistantMessage,
  Config,
  Todo,
  Command,
  PermissionRequest,
  QuestionRequest,
  LspStatus,
  McpStatus,
  McpResource,
  FormatterStatus,
  SessionStatus,
  ProviderListResponse,
  ProviderAuthMethod,
  VcsInfo,
  SnapshotFileDiff,
  ConsoleState,
  SessionFailure,
} from "@opencode-ai/sdk/v2"
import { createStore, produce, reconcile } from "solid-js/store"
import { useProject } from "./project"
import { useEvent } from "./event"
import { useSDK } from "./sdk"
import { useTuiStartup } from "./runtime"
import { createSimpleContext } from "./helper"
import { useExit } from "./exit"
import { useArgs } from "./args"
import { batch, createEffect, createSignal, onCleanup, onMount, untrack } from "solid-js"
import { sessionListFilter } from "../component/session-list-target"
import path from "path"
import { useKV } from "./kv"
import { usePermission } from "./permission"
import { operationFromStructured } from "../util/operation"
import { toolDisplayMetadata } from "../util/tool-display"
import {
  compactionIndex,
  compactionProgress,
  compactionReceiptCause,
  mergeCompaction,
  type CompactionCause,
  type CompactionRow,
  type CompactionState,
  type TranscriptRow,
} from "../util/compaction"
import { CompactionReconcile } from "../util/compaction-reconcile"

type PendingQuestion = QuestionRequest & { source?: "v2" }

const emptyConsoleState: ConsoleState = {
  consoleManagedProviders: [],
  switchableOrgCount: 0,
}

export function replyPermission(
  client: {
    permission: {
      reply: (input: {
        requestID: string
        reply: "once" | "always" | "reject"
        message?: string
        directory?: string
        workspace?: string
      }) => Promise<unknown>
    }
    v2: {
      session: {
        permission: {
          reply: (input: {
            sessionID: string
            requestID: string
            reply: "once" | "always" | "reject"
            message?: string
          }) => Promise<unknown>
        }
      }
    }
  },
  input: {
    request: PermissionRequest
    reply: "once" | "always" | "reject"
    message?: string
    directory?: string
    workspace?: string
  },
) {
  if (input.request.id.startsWith("per_")) {
    return client.v2.session.permission.reply({
      sessionID: input.request.sessionID,
      requestID: input.request.id,
      reply: input.reply,
      message: input.message,
    })
  }
  return client.permission.reply({
    requestID: input.request.id,
    reply: input.reply,
    message: input.message,
    directory: input.directory,
    workspace: input.workspace,
  })
}

function search<T>(items: T[], target: string, key: (item: T) => string) {
  let left = 0
  let right = items.length - 1
  while (left <= right) {
    const middle = Math.floor((left + right) / 2)
    const value = key(items[middle])
    if (value === target) return { found: true, index: middle }
    if (value < target) left = middle + 1
    else right = middle - 1
  }
  return { found: false, index: left }
}

function compareMessage(a: TranscriptRow, b: TranscriptRow) {
  return a.time.created - b.time.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

export function adaptV2Message(sessionID: string, input: unknown): { info: TranscriptRow; parts: Part[] } | undefined {
  if (!input || typeof input !== "object") return undefined
  const value = input as Record<string, unknown>
  if (value.type === "compaction") return adaptV2Compaction(sessionID, value)
  if (value.type !== "user" && value.type !== "assistant") return undefined
  const time = value.time
  if (!time || typeof time !== "object") return undefined
  const failure = value.error ? toLegacyError(value.error as SessionFailure) : undefined
  const info =
    value.type === "user"
      ? {
          id: value.id,
          sessionID,
          role: "user",
          time,
          agent: value.agent ?? "",
          model: value.model ?? { providerID: "", modelID: "" },
          tools: value.tools ?? {},
        }
      : {
          id: value.id,
          sessionID,
          role: "assistant",
          time,
          parentID: typeof value.parentID === "string" ? value.parentID : "",
          modelID: modelID(value.model),
          providerID: providerID(value.model),
          mode: typeof value.mode === "string" ? value.mode : typeof value.agent === "string" ? value.agent : "",
          agent: value.agent ?? "",
          path: { cwd: "", root: "" },
          cost: value.cost ?? 0,
          tokens: value.tokens ?? { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          ...(typeof value.finish === "string" ? { finish: value.finish } : {}),
          ...(failure ? { error: failure } : {}),
        }
  const parts: Part[] = []
  if (typeof value.id !== "string") return undefined
  if (value.type === "user" && typeof value.text === "string") {
    parts.push({ id: `prt_v2_${value.id}`, sessionID, messageID: value.id, type: "text", text: value.text })
  }
  const created = epoch((time as { created?: unknown }).created, 0)
  if (value.type === "assistant" && Array.isArray(value.content)) {
    for (const item of value.content) {
      if (!item || typeof item !== "object" || typeof item.id !== "string") continue
      if (item.type === "text" && typeof item.text === "string")
        parts.push({ id: item.id, sessionID, messageID: value.id, type: "text", text: item.text })
      if (item.type === "reasoning" && typeof item.text === "string") {
        parts.push({
          id: item.id,
          sessionID,
          messageID: value.id,
          type: "reasoning",
          text: item.text,
          time: {
            start: epoch(item.time?.created, created),
            end: item.time?.completed === undefined ? undefined : epoch(item.time.completed, created),
          },
        })
      }
      if (item.type === "tool") {
        const part = legacyToolPart(sessionID, value.id, item, created)
        if (part) parts.push(part)
      }
    }
  }
  return { info: info as unknown as Message, parts }
}

/**
 * A compaction of the V2 message list.
 *
 * The boundary is a line of its own. It is not a turn of the conversation, so
 * it never becomes a user message nor an assistant message.
 */
function adaptV2Compaction(
  sessionID: string,
  value: Record<string, unknown>,
): { info: CompactionRow; parts: Part[] } | undefined {
  if (typeof value.id !== "string") return undefined
  const time = value.time
  if (!time || typeof time !== "object") return undefined
  const created = epoch((time as { created?: unknown }).created, 0)
  const reason = value.reason === "auto" ? "auto" : "manual"
  return {
    info: {
      id: value.id,
      sessionID,
      role: "compaction",
      reason,
      state: "completed",
      summary: typeof value.summary === "string" ? value.summary : "",
      recent: typeof value.recent === "string" ? value.recent : "",
      messageID: value.id,
      time: { created, updated: created, completed: created },
    },
    parts: [
      {
        id: `prt_compaction_${value.id}`,
        sessionID,
        messageID: value.id,
        type: "compaction",
        auto: reason === "auto",
      },
    ],
  }
}

function mergeSessionMessages(
  sessionID: string,
  legacy: { info: TranscriptRow; parts: Part[] }[],
  v2: unknown[],
) {
  const byID = new Map(legacy.map((message) => [message.info.id, message]))
  for (const message of v2) {
    const adapted = adaptV2Message(sessionID, message)
    if (!adapted) continue
    const existing = byID.get(adapted.info.id)
    if (!existing) {
      byID.set(adapted.info.id, adapted)
      continue
    }
    const info = existing.info.role === "user" && adapted.info.role === "user"
      ? { ...adapted.info, agent: existing.info.agent, model: existing.info.model }
      : adapted.info
    byID.set(info.id, { info, parts: existing.parts })
  }
  return [...byID.values()]
}

function adaptV2Permission(input: {
  id: string
  sessionID: string
  action: string
  resources?: string[]
  save?: string[]
  metadata?: Record<string, unknown>
  source?: { type: string; messageID?: string; callID?: string }
}): PermissionRequest {
  return {
    id: input.id,
    sessionID: input.sessionID,
    permission: input.action,
    patterns: input.resources ?? [],
    always: input.save ?? [],
    metadata: input.metadata ?? {},
    tool:
      input.source?.type === "tool" && input.source.messageID && input.source.callID
        ? { messageID: input.source.messageID, callID: input.source.callID }
        : undefined,
  }
}

function modelRecord(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {}
}

function modelID(value: unknown) {
  const model = modelRecord(value)
  if (typeof model.modelID === "string") return model.modelID
  if (typeof model.id === "string") return model.id
  return ""
}

function providerID(value: unknown) {
  const model = modelRecord(value)
  return typeof model.providerID === "string" ? model.providerID : ""
}

function millis(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string") {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  if (value && typeof value === "object" && "epochMillis" in value) {
    const epochMillis = (value as { epochMillis?: unknown }).epochMillis
    if (typeof epochMillis === "number" && Number.isFinite(epochMillis)) return epochMillis
  }
  return 0
}

function epoch(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string") {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  if (value && typeof value === "object" && "epochMillis" in value) {
    const epochMillis = (value as { epochMillis?: unknown }).epochMillis
    if (typeof epochMillis === "number" && Number.isFinite(epochMillis)) return epochMillis
  }
  return fallback
}

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function toolOutput(state: Record<string, unknown>) {
  if (!Array.isArray(state.content)) return typeof state.result === "string" ? state.result : ""
  const text = state.content.flatMap((item) =>
    item && typeof item === "object" && item.type === "text" && typeof item.text === "string" ? [item.text] : [],
  )
  if (text.length > 0) return text.join("\n")
  return typeof state.result === "string" ? state.result : ""
}

function legacyToolPart(sessionID: string, messageID: string, item: Record<string, unknown>, created: number): ToolPart | undefined {
  if (typeof item.id !== "string" || typeof item.name !== "string") return
  const state = record(item.state)
  const status = state.status
  const time = record(item.time)
  const start = epoch(time.ran, epoch(time.created, created)) ?? created
  const end = epoch(time.completed, start) ?? start
  const input = { ...record(state.input) }
  // The session renderer prints read/write/edit from filePath.
  if (typeof input.path === "string" && typeof input.filePath !== "string") input.filePath = input.path
  // A call that started an operation outliving it reports the handle of that
  // operation, so the history can tell the state of the call from the state
  // of the work it started.
  const structured = toolDisplayMetadata(state)
  const operation = operationFromStructured(item.name, structured)
  const output = toolOutput(state)
  const metadata = {
    ...structured,
    ...(output && typeof structured.output !== "string" ? { output } : {}),
    ...(operation ? { operation } : {}),
  }
  const base = { id: item.id, sessionID, messageID, type: "tool" as const, callID: item.id, tool: item.name }
  if (status === "pending") {
    return { ...base, state: { status: "pending", input, raw: typeof state.input === "string" ? state.input : "" } }
  }
  if (status === "running") {
    return { ...base, state: { status: "running", input, metadata, time: { start } } }
  }
  if (status === "completed") {
    return {
      ...base,
      state: {
        status: "completed",
        input,
        output,
        title: item.name,
        metadata,
        time: { start, end },
      },
    }
  }
  if (status === "error") {
    const error = state.error
    const message =
      typeof error === "string"
        ? error
        : error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string"
          ? (error as { message: string }).message
          : "Tool failed"
    return { ...base, state: { status: "error", input, error: message, metadata, time: { start, end } } }
  }
  return
}

type HistorySource<Row> = { cursor?: string; skip: number; root?: { rows: Row[]; next?: string } }
type HistoryCursor = { legacy?: HistorySource<HistoryMessage>; v2?: HistorySource<unknown> }
type HistoryMessage = { info: TranscriptRow; parts: Part[] }

const firstHistoryPage: HistoryCursor = { legacy: { skip: 0 }, v2: { skip: 0 } }
const transcriptCacheLimit = 5

const emptyTokens = () => ({ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } })

// The default renderer understands the legacy assistant error union. Map the
// sanitized V2 failure onto it so classified provider errors stay visible.
function toLegacyError(error: SessionFailure): AssistantMessage["error"] {
  if (error.type === "unknown") return { name: "UnknownError", data: { message: error.message } }
  const status = "status" in error ? error.status : undefined
  const statusCode = typeof status === "number" ? status : undefined
  return {
    name: "APIError",
    data: {
      message: error.message,
      ...(statusCode === undefined ? {} : { statusCode }),
      isRetryable: false,
    },
  }
}

export const {
  context: SyncContext,
  use: useSync,
  provider: SyncProvider,
} = createSimpleContext({
  name: "Sync",
  init: () => {
    const startup = useTuiStartup()
    const kv = useKV()
    const permission = usePermission()
    const [store, setStore] = createStore<{
      status: "loading" | "partial" | "complete"
      provider: Provider[]
      provider_default: Record<string, string>
      provider_next: ProviderListResponse
      console_state: ConsoleState
      capabilities: {
        experimentalBackgroundSubagents: boolean
      }
      provider_auth: Record<string, ProviderAuthMethod[]>
      agent: Agent[]
      command: Command[]
      permission: {
        [sessionID: string]: PermissionRequest[]
      }
      question: {
        [sessionID: string]: QuestionRequest[]
      }
      config: Config
      session: Session[]
      execution_revision: Record<string, number>
      session_status: {
        [sessionID: string]: SessionStatus
      }
      session_diff: {
        [sessionID: string]: SnapshotFileDiff[]
      }
      todo: {
        [sessionID: string]: Todo[]
      }
      message: {
        [sessionID: string]: TranscriptRow[]
      }
      part: {
        [messageID: string]: Part[]
      }
      lsp: LspStatus[]
      mcp: {
        [key: string]: McpStatus
      }
      mcp_resource: {
        [key: string]: McpResource
      }
      formatter: FormatterStatus[]
      vcs: VcsInfo | undefined
    }>({
      provider_next: {
        all: [],
        default: {},
        connected: [],
      },
      console_state: emptyConsoleState,
      capabilities: {
        experimentalBackgroundSubagents: false,
      },
      provider_auth: {},
      config: {},
      status: "loading",
      agent: [],
      permission: {},
      question: {},
      command: [],
      provider: [],
      provider_default: {},
      session: [],
      session_status: {},
      execution_revision: {},
      session_diff: {},
      todo: {},
      message: {},
      part: {},
      lsp: [],
      mcp: {},
      mcp_resource: {},
      formatter: [],
      vcs: undefined,
    })

    const event = useEvent()
    const project = useProject()
    const sdk = useSDK()

    const fullSyncedSessions = new Set<string>()
    const deletedSessions = new Set<string>()
    const [deletedRevision, bumpDeletedRevision] = createSignal(0)
    const todoRevisions = new Map<string, number>()
    const questionRevisions = new Map<string, number>()
    const seenEvents = new Set<string>()
    let connectionRevision = 0
    let connected = false
    let viewRevision = 0
    let active: { sessionID: string; pending: () => string[] } | undefined
    let reconnectTimer: Timer | undefined
    let reconnecting = false
    let reconcileAgain = false
    const [reconciliation, setReconciliation] = createSignal<"current" | "syncing" | "stale">("current")
    const readGuard = (sessionID: string) => {
      const generation = sdk.generation()
      const connection = connectionRevision
      const scope = project.workspace.revision()
      const session = result.session.get(sessionID)
      const directory = session?.directory
      const sessionWorkspace = session?.workspaceID
      const subdirectory = session?.path
      const archived = session?.time.archived
      return () => {
        const current = result.session.get(sessionID)
        return !sdk.signal.aborted && !deletedSessions.has(sessionID) &&
          generation === sdk.generation() && connection === connectionRevision &&
          scope === project.workspace.revision() &&
          (!session || (current?.directory === directory && current?.workspaceID === sessionWorkspace &&
            current?.path === subdirectory && current?.time.archived === archived))
      }
    }
    const sessionMessageWindow = 30
    const sessionSourcePageSize = Math.ceil(sessionMessageWindow / 2)
    const syncingSessions = new Map<string, { task: Promise<void>; valid: () => boolean }>()
    const syncingDiffs = new Map<string, Promise<void>>()
    const tailCursors = new Map<string, HistoryCursor>()
    const tailNeedsRefresh = new Set<string>()
    const cachedTranscripts = new Map<string, object>()
    const [cacheRevision, bumpCacheRevision] = createSignal(0)
    const [reading, setReading] = createSignal<{ sessionID: string; messages: HistoryMessage[] }>()
    let historyPages: HistoryCursor[] = []
    let olderCursor: HistoryCursor | undefined
    let historyRead: Promise<boolean | undefined> | undefined
    let historyChanges: { sessionID: string; messages: Set<string>; removed: boolean; abort: AbortController } | undefined

    function cancelHistoryRead() {
      historyChanges?.abort.abort()
      historyRead = undefined
      historyChanges = undefined
    }

    function clearReading(sessionID?: string) {
      if (sessionID !== undefined && untrack(reading)?.sessionID !== sessionID) return
      setReading(undefined)
      historyPages = []
      olderCursor = undefined
      cancelHistoryRead()
    }

    function protectedTranscript(sessionID: string) {
      const status = store.session_status[sessionID]?.type
      return active?.sessionID === sessionID || (status && status !== "idle") ||
        !!store.permission[sessionID]?.length || !!store.question[sessionID]?.length
    }

    function retainTranscript(sessionID: string) {
      const token = cachedTranscripts.get(sessionID) ?? {}
      cachedTranscripts.delete(sessionID)
      cachedTranscripts.set(sessionID, token)
      bumpCacheRevision((revision) => revision + 1)
      return token
    }

    function trimTranscripts() {
      const eligible = [...cachedTranscripts.keys()].filter((id) => !protectedTranscript(id))
      const excess = cachedTranscripts.size - transcriptCacheLimit
      for (const id of eligible.slice(0, Math.max(0, excess))) releaseTranscript(id)
    }

    // Runtime status and pending requests can make a previously protected entry eligible.
    createEffect(() => {
      cacheRevision()
      trimTranscripts()
    })

    async function readHistoryPage(sessionID: string, cursor: HistoryCursor, signal: AbortSignal) {
      const [legacy, v2] = await Promise.all([
        cursor.legacy && !cursor.legacy.root && sdk.client.session.messages(
          { sessionID, limit: sessionSourcePageSize, before: cursor.legacy.cursor },
          { signal, throwOnError: true },
        ),
        cursor.v2 && !cursor.v2.root && sdk.client.v2.session.messages(
          { sessionID, limit: sessionSourcePageSize, cursor: cursor.v2.cursor },
          { signal, throwOnError: true },
        ),
      ])
      if (legacy && !Array.isArray(legacy.data)) throw new Error("Invalid legacy session messages response")
      if (v2 && !Array.isArray(v2.data?.data)) throw new Error("Invalid V2 session messages response")
      const legacyRows = (cursor.legacy?.root?.rows ?? (legacy ? legacy.data : undefined) ?? [])
        .toSorted((a, b) => compareMessage(b.info, a.info))
      const rawV2 = cursor.v2?.root?.rows ?? (v2 ? v2.data?.data : undefined) ?? []
      const v2Rows = rawV2.flatMap((row) => {
        const message = adaptV2Message(sessionID, row)
        return message ? [{ row, info: message.info }] : []
      }).sort((a, b) => compareMessage(b.info, a.info))
      const legacyNext = cursor.legacy?.root?.next ??
        (legacy ? legacy.response.headers.get("x-next-cursor") ?? undefined : undefined)
      const v2Next = cursor.v2?.root?.next ?? (v2 ? v2.data.cursor?.next : undefined)
      const legacyRemaining = legacyRows.slice(cursor.legacy?.skip)
      const v2Remaining = v2Rows.slice(cursor.v2?.skip)

      // A source with more rows bounds what can be displayed in chronological order.
      // Keep the unused portion addressable by its original cursor and offset.
      const frontier = [
        legacyNext ? legacyRemaining.at(-1)?.info : undefined,
        v2Next ? v2Remaining.at(-1)?.info : undefined,
      ].flatMap((message) => message ? [message] : []).sort(compareMessage).at(-1)
      const eligible = ({ info }: { info: TranscriptRow }) => !frontier || compareMessage(info, frontier) >= 0
      const legacyPage = legacyRemaining.filter(eligible)
      const v2Page = v2Remaining.filter(eligible)
      const advance = <Row,>(
        source: HistorySource<Row> | undefined,
        next: string | undefined,
        consumed: number,
        remaining: number,
        rows: Row[],
      ): HistorySource<Row> | undefined => {
        if (!source) return
        if (consumed < remaining) {
          // Cursor-less requests move with incoming messages. Keep their unused rows
          // until consumed so a concurrent append cannot shift the older boundary.
          if (!source.cursor && !source.root) {
            return { root: { rows: rows.slice(source.skip + consumed), next }, skip: 0 }
          }
          return { ...source, skip: source.skip + consumed }
        }
        if (next && next !== source.cursor) return { cursor: next, skip: 0 }
      }
      const next = {
        legacy: advance(cursor.legacy, legacyNext, legacyPage.length, legacyRemaining.length, legacyRows),
        v2: advance(cursor.v2, v2Next, v2Page.length, v2Remaining.length, v2Rows.map((item) => item.row)),
      }
      return {
        messages: mergeSessionMessages(sessionID, legacyPage, v2Page.map((item) => item.row))
          .sort((a, b) => compareMessage(a.info, b.info)),
        next: next.legacy || next.v2 ? next : undefined,
      }
    }
    const hydratingSessions = new Map<string, { messages: Set<string>; parts: Set<string>; missedUpdate: boolean }>()
    const sessionRevisions = new Map<string, number>()
    const permissionRevisions = new Map<string, number>()
    const permissionRefreshes = new Map<string, Promise<void>>()
    const permissionScopes = new Map<string, { directory: string; workspace: string | undefined; generation: number }>()
    const [listDirectory, setListDirectory] = createSignal<string | undefined>()
    const [loadedDirectory, setLoadedDirectory] = createSignal<string | undefined>()
    let sessionListCache:
      | {
          workspace: string | undefined
          directory: string | undefined
          sessions: Session[]
          revisions: Map<string, number>
        }
      | undefined
    const diffRevisions = new Map<string, number>()
    const workspaceRequests = new Map<string, Promise<void>>()
    const workspaceRequestRevisions = new Map<string, number>()
    const workspaceLoaded = new Set<string>()
    const workspaceValues = new Map<string, unknown>()
    let bootstrapRevision = 0
    const markSessionChanged = (sessionID: string) => {
      sessionRevisions.set(sessionID, (sessionRevisions.get(sessionID) ?? 0) + 1)
    }
    const permissionKey = (request: Pick<PermissionRequest, "id" | "sessionID">) => `${request.sessionID}:${request.id}`
    const markPermissionChanged = (sessionID: string) => {
      permissionRevisions.set(sessionID, (permissionRevisions.get(sessionID) ?? 0) + 1)
      return permissionRevisions.get(sessionID)!
    }
    const touchMessage = (sessionID: string, messageID: string) => {
      if (historyChanges?.sessionID === sessionID) historyChanges.messages.add(messageID)
      hydratingSessions.get(sessionID)?.messages.add(messageID)
    }
    const touchPart = (sessionID: string, partID: string, messageID: string) => {
      if (historyChanges?.sessionID === sessionID) historyChanges.messages.add(messageID)
      hydratingSessions.get(sessionID)?.parts.add(partID)
    }

    const missedUpdate = (sessionID: string) => {
      if (!cachedTranscripts.has(sessionID)) return
      const hydration = hydratingSessions.get(sessionID)
      if (hydration) hydration.missedUpdate = true
    }

    // The default session renderer consumes the legacy-shaped message/part
    // stores below. V2 sessions never emit the legacy `message.*` events, so
    // the `session.next.*` cases further down upsert the same shapes live,
    // mirroring what `adaptV2Message` produces during hydration.
    function acceptTranscriptEvent(sessionID: string) {
      if (result.session.unavailable(sessionID)) return false
      if (cachedTranscripts.has(sessionID)) return true
      if (cachedTranscripts.size >= transcriptCacheLimit && !protectedTranscript(sessionID)) return false
      retainTranscript(sessionID)
      trimTranscripts()
      return true
    }

    const upsertMessage = (info: Message) => {
      if (!acceptTranscriptEvent(info.sessionID)) return
      touchMessage(info.sessionID, info.id)
      const messages = store.message[info.sessionID] ?? []
      const index = messages.findIndex((item) => item.id === info.id)
      if (index !== -1) {
        setStore("message", info.sessionID, index, reconcile(info))
        return
      }
      if (tailCursors.has(info.sessionID) && messages[0] && compareMessage(info, messages[0]) < 0) return
      setStore("message", info.sessionID, [...messages, info].sort(compareMessage))
      const updated = store.message[info.sessionID]
      if (updated.length > sessionMessageWindow) {
        tailNeedsRefresh.add(info.sessionID)
        const oldest = updated[0]
        batch(() => {
          setStore(
            "message",
            info.sessionID,
            produce((draft) => {
              draft.shift()
            }),
          )
          setStore(
            "part",
            produce((draft) => {
              delete draft[oldest.id]
            }),
          )
        })
      }
    }

    /**
     * The line of one compaction.
     *
     * The line carries the identity of the operator intent and the identity
     * of the boundary it publishes. Both reach the same line, so the operator
     * never sees the same compaction twice.
     */
    const upsertCompaction = (row: CompactionRow) => {
      if (!acceptTranscriptEvent(row.sessionID)) return
      touchMessage(row.sessionID, row.id)
      const messages = store.message[row.sessionID] ?? []
      const index = compactionIndex(messages, row)
      if (index !== -1) {
        const current = messages[index]
        if (current.role !== "compaction") return
        setStore("message", row.sessionID, index, reconcile(mergeCompaction(current, row)))
        return
      }
      setStore("message", row.sessionID, [...messages, row].sort(compareMessage))
    }

    /** Removes the line of one operation. */
    const removeCompaction = (input: { sessionID: string; operationID: string }) => {
      const messages = store.message[input.sessionID] ?? []
      const index = compactionIndex(messages, {
        id: input.operationID,
        operationID: input.operationID,
      })
      if (index === -1) return
      setStore(
        "message",
        input.sessionID,
        produce((draft) => {
          draft.splice(index, 1)
        }),
      )
    }

    /**
     * Applies the outcome the authority reported for one operation.
     *
     * The receipt is the authority of the outcome. A receipt that is absent
     * in a session that exists allows a retry with the same identity, and a
     * read that said nothing about the operation leaves the line waiting.
     */
    const applyCompactionOutcome = (
      input: { sessionID: string; operationID: string },
      outcome: CompactionReconcile.Outcome,
      boundary?: CompactionRow,
    ) => {
      const now = Date.now()
      const base = {
        id: input.operationID,
        sessionID: input.sessionID,
        role: "compaction" as const,
        reason: "manual" as const,
        operationID: input.operationID,
      }
      if (outcome.type === "session-gone") {
        removeCompaction(input)
        return
      }
      if (outcome.type === "unknown") {
        upsertCompaction({ ...base, state: "pending", time: { created: now, updated: now } })
        return
      }
      if (outcome.type === "absent") {
        upsertCompaction({
          ...base,
          state: "pending",
          retryable: true,
          time: { created: now, updated: now },
        })
        return
      }
      if (outcome.type === "completed") {
        // The boundary carries the accepted summary, and the receipt names it.
        // The line reaches its conclusion with the summary it published, in a
        // single change, so the transcript never shows a conclusion without
        // the text that concluded it.
        upsertCompaction({
          ...base,
          state: "completed",
          ...(outcome.messageID ? { messageID: outcome.messageID } : {}),
          ...(boundary?.summary ? { summary: boundary.summary } : {}),
          ...(boundary?.recent ? { recent: boundary.recent } : {}),
          time: { created: now, updated: now, completed: now },
        })
        return
      }
      if (outcome.type === "failed" || outcome.type === "cancelled") {
        upsertCompaction({
          ...base,
          state: outcome.type,
          cause: outcome.cause,
          ...(outcome.type === "failed" ? { draftAvailable: !!outcome.draft } : {}),
          time: { created: now, updated: now, completed: now },
        })
        return
      }
      // The run is alive. The authority holds the text it published so far,
      // so the draft of the line resumes from that snapshot.
      upsertCompaction({
        ...base,
        state: "running",
        ...(outcome.text !== undefined ? { draft: outcome.text } : {}),
        ...(outcome.revision !== undefined ? { revision: outcome.revision } : {}),
        ...(outcome.offset !== undefined ? { offset: outcome.offset } : {}),
        time: { created: now, updated: now },
      })
    }

    /**
     * Reads the boundary of one operation.
     *
     * The boundary carries the accepted summary, and it is the same line the
     * receipt names.
     */
    const readBoundary = async (sessionID: string, messageID: string) => {
      try {
        const result = await sdk.client.v2.session.message({ sessionID, messageID })
        const adapted = result.data?.data ? adaptV2Message(sessionID, result.data.data) : undefined
        return adapted?.info.role === "compaction" ? adapted.info : undefined
      } catch (error) {
        console.debug("TUI could not read the boundary of the compaction", {
          sessionID,
          messageID,
          error: String(error),
        })
        return undefined
      }
    }

    /**
     * Reads the receipt of one operation and applies it to the line.
     *
     * The read is the only way the client learns the outcome of an intent
     * whose response it lost. A read that fails says nothing about the
     * operation, so the line keeps waiting and the request is never resent
     * on its own.
     */
    const reconcileCompaction = async (input: { sessionID: string; operationID: string }) => {
      let outcome: CompactionReconcile.Outcome = { type: "unknown" }
      try {
        const result = await sdk.client.v2.session.operation({
          sessionID: input.sessionID,
          operationID: input.operationID,
        })
        outcome = CompactionReconcile.classify({
          status: result.response.status,
          receipt: result.data?.data,
          error: result.error,
        })
      } catch (error) {
        console.debug("TUI could not read the compaction receipt", {
          sessionID: input.sessionID,
          operationID: input.operationID,
          error: String(error),
        })
      }
      // A completed operation names the boundary it published. The boundary
      // carries the accepted summary, and it is the line the receipt names.
      if (outcome.type === "completed" && outcome.messageID) {
        const boundary = await readBoundary(input.sessionID, outcome.messageID)
        applyCompactionOutcome(input, outcome, boundary)
        return outcome
      }
      applyCompactionOutcome(input, outcome)
      return outcome
    }

    const upsertPart = (part: Part) => {
      if (historyChanges?.sessionID === part.sessionID) historyChanges.messages.add(part.messageID)
      if (!store.message[part.sessionID]?.some((message) => message.id === part.messageID)) {
        missedUpdate(part.sessionID)
        return
      }
      touchPart(part.sessionID, part.id, part.messageID)
      const parts = store.part[part.messageID]
      if (!parts) {
        setStore("part", part.messageID, [part])
        return
      }
      const result = search(parts, part.id, (item) => item.id)
      if (result.found) {
        const previous = parts[result.index]
        if (previous.type === "tool" && part.type === "tool" &&
          (previous.state.status === "completed" || previous.state.status === "error") &&
          (part.state.status === "pending" || part.state.status === "running")) return
        setStore("part", part.messageID, result.index, reconcile(part))
        return
      }
      setStore(
        "part",
        part.messageID,
        produce((draft) => {
          draft.splice(result.index, 0, part)
        }),
      )
    }

    function sessionListQuery(): { scope?: "project"; path?: string; directory?: string } {
      const directory = listDirectory()
      if (directory) return sessionListFilter(directory)
      if (!kv.get("session_directory_filter_enabled", true)) return { scope: "project" }
      if (!project.data.instance.path.worktree || !project.data.instance.path.directory) return { scope: "project" }
      return {
        path: path
          .relative(path.resolve(project.data.instance.path.worktree), project.data.instance.path.directory)
          .replaceAll("\\", "/"),
      }
    }

    function listSessions(workspace = project.workspace.current()) {
      return sdk.client.session
        .list({
          start: Date.now() - 30 * 24 * 60 * 60 * 1000,
          projection: "light",
          ...sessionListQuery(),
          workspace,
        })
        .then((x) => (x.data ?? []).toSorted((a, b) => a.id.localeCompare(b.id)))
    }

    function applySessionList(sessions: Session[], revisions: Map<string, number>) {
      const current = new Map(store.session.map((session) => [session.id, session]))
      const listed = new Map(sessions.map((session) => [session.id, session]))
      for (const [sessionID, revision] of sessionRevisions) {
        if (revisions.get(sessionID) === revision) continue
        const updated = current.get(sessionID)
        if (updated) listed.set(sessionID, updated)
        else listed.delete(sessionID)
      }
      for (const session of sessions) {
        if ((sessionRevisions.get(session.id) ?? 0) !== (revisions.get(session.id) ?? 0)) continue
        const existing = current.get(session.id)
        if (existing) listed.set(session.id, { ...existing, ...session })
      }
      for (const [sessionID, revision] of sessionRevisions) {
        if (revisions.get(sessionID) === revision || listed.has(sessionID)) continue
        const updated = current.get(sessionID)
        if (updated) listed.set(sessionID, updated)
      }
      setStore("session", reconcile([...listed.values()].toSorted((a, b) => a.id.localeCompare(b.id))))
    }

    function loadWorkspaceData<T>(
      name: string,
      request: (workspace: string | undefined) => Promise<T>,
      apply: (value: T) => void,
      force = false,
    ) {
      const workspace = project.workspace.current()
      const key = `${name}:${workspace ?? ""}`
      if (!force && workspaceLoaded.has(key)) {
        apply(workspaceValues.get(key) as T)
        return Promise.resolve()
      }
      const pending = workspaceRequests.get(key)
      if (!force && pending) return pending
      const generation = sdk.generation()
      const scope = project.workspace.revision()
      const revision = (workspaceRequestRevisions.get(key) ?? 0) + 1
      workspaceRequestRevisions.set(key, revision)
      const task = request(workspace)
        .then((value) => {
          if (sdk.signal.aborted || generation !== sdk.generation() || scope !== project.workspace.revision() ||
              workspaceRequestRevisions.get(key) !== revision) return
          workspaceValues.set(key, value)
          apply(value)
          workspaceLoaded.add(key)
        })
        .finally(() => {
          if (workspaceRequests.get(key) === task) workspaceRequests.delete(key)
        })
      workspaceRequests.set(key, task)
      return task
    }

    function loadSessionDiff(sessionID: string) {
      const pending = syncingDiffs.get(sessionID)
      if (pending) return pending
      const messageID = store.message[sessionID]?.findLast((message) => message.role === "user")?.id
      if (!messageID) return Promise.resolve()
      const revision = diffRevisions.get(sessionID) ?? 0
      const task = sdk.client.session
        .diff({ sessionID, messageID }, { throwOnError: true })
        .then((response) => {
          if ((diffRevisions.get(sessionID) ?? 0) !== revision || !response.data) return
          setStore("session_diff", sessionID, response.data)
        })
        .finally(() => {
          if (syncingDiffs.get(sessionID) === task) syncingDiffs.delete(sessionID)
        })
      syncingDiffs.set(sessionID, task)
      return task
    }

    function loadSessionList(force = false) {
      const workspace = project.workspace.current()
      const directory = listDirectory()
      const key = `session-list:${workspace ?? ""}:${directory ?? ""}`
      const cached = sessionListCache
      if (!force && cached && cached.workspace === workspace && cached.directory === directory) {
        applySessionList(cached.sessions, cached.revisions)
        setLoadedDirectory(directory)
        return Promise.resolve()
      }
      const pending = workspaceRequests.get(key)
      if (!force && pending) return pending
      const revisions = new Map(sessionRevisions)
      const revision = (workspaceRequestRevisions.get(key) ?? 0) + 1
      workspaceRequestRevisions.set(key, revision)
      const task = listSessions(workspace)
        .then((sessions) => {
          if (project.workspace.current() !== workspace || listDirectory() !== directory) return
          if (workspaceRequestRevisions.get(key) !== revision) return
          sessionListCache = { workspace, directory, sessions, revisions }
          setLoadedDirectory(directory)
          applySessionList(sessions, revisions)
        })
        .finally(() => {
          if (workspaceRequests.get(key) === task) workspaceRequests.delete(key)
        })
      workspaceRequests.set(key, task)
      return task
    }

    function rememberPermission(request: PermissionRequest, directory: string, workspace: string | undefined) {
      if (permission.mode === "auto") {
        void replyPermission(sdk.client, { request, reply: "once", directory, workspace })
        return
      }
      const requests = store.permission[request.sessionID]
      const generation = markPermissionChanged(request.sessionID)
      permissionScopes.set(permissionKey(request), { directory, workspace, generation })
      if (!requests) {
        setStore("permission", request.sessionID, [request])
        return
      }
      const match = search(requests, request.id, (r) => r.id)
      if (match.found) {
        setStore("permission", request.sessionID, match.index, reconcile(request))
        return
      }
      setStore(
        "permission",
        request.sessionID,
        produce((draft) => {
          draft.splice(match.index, 0, request)
        }),
      )
    }

    function refreshPermissions(sessionIDs: string[], force = false) {
      const targets = [...new Set(sessionIDs)]
      if (targets.length === 0) return Promise.resolve()
      const first = result.session.get(targets[0])
      const workspace = first ? first.workspaceID : project.workspace.current()
      const directory = first?.directory
      const guards = targets.map(readGuard)
      const key = JSON.stringify([connectionRevision, sdk.generation(), workspace, directory, targets])
      const pending = permissionRefreshes.get(key)
      // A forced read must not join a read that started before the state it
      // has to observe.
      if (pending && !force) return pending
      const signal = sdk.readSignal()
      const revisions = new Map(targets.map((sessionID) => [sessionID, permissionRevisions.get(sessionID) ?? 0]))
      const task = Promise.all([
        sdk.client.permission.list({ directory, workspace }, { signal, throwOnError: true }),
        ...targets.map((sessionID) => sdk.client.v2.session.permission.list({ sessionID }, { signal, throwOnError: true })),
      ])
        .then(([legacy, ...v2]) => {
          sdk.flushEvents()
          for (const [index, sessionID] of targets.entries()) {
            if (!guards[index]()) continue
            if ((permissionRevisions.get(sessionID) ?? 0) !== revisions.get(sessionID)) continue
            const requests = [
              ...(legacy.data ?? []).filter((request) => request.sessionID === sessionID),
              ...(v2[index].data?.data ?? []).map(adaptV2Permission),
            ].toSorted((a, b) => a.id.localeCompare(b.id))
            for (const request of store.permission[sessionID] ?? []) permissionScopes.delete(permissionKey(request))
            for (const request of requests) {
              permissionScopes.set(permissionKey(request), {
                directory: result.session.get(sessionID)?.directory ?? directory ?? sdk.directory ?? "",
                workspace,
                generation: revisions.get(sessionID) ?? 0,
              })
            }
            setStore("permission", sessionID, reconcile(requests))
          }
        })
        .finally(() => {
          if (permissionRefreshes.get(key) === task) permissionRefreshes.delete(key)
        })
      permissionRefreshes.set(key, task)
      return task
    }

    async function refreshQuestions(sessionIDs: string[]) {
      if (sessionIDs.length === 0) return
      const first = result.session.get(sessionIDs[0])
      const reads = sessionIDs.map((sessionID) => ({
        sessionID,
        valid: readGuard(sessionID),
        revision: questionRevisions.get(sessionID),
      }))
      const signal = sdk.readSignal()
      const [legacy, ...v2] = await Promise.all([
        sdk.client.question.list(
          { directory: first?.directory, workspace: first?.workspaceID },
          { signal, throwOnError: true },
        ),
        ...sessionIDs.map((sessionID) => sdk.client.v2.session.question.list({ sessionID }, { signal, throwOnError: true })),
      ])
      sdk.flushEvents()
      if (!Array.isArray(legacy.data)) throw new Error("Invalid question response")
      for (const [index, read] of reads.entries()) {
        if (!read.valid() || questionRevisions.get(read.sessionID) !== read.revision) continue
        const requests: PendingQuestion[] = [
          ...legacy.data.filter((request) => request.sessionID === read.sessionID),
          ...(v2[index].data?.data ?? []).map((request) => ({ ...request, source: "v2" as const })),
        ]
        setStore("question", read.sessionID, reconcile(requests.toSorted((a, b) => a.id.localeCompare(b.id))))
      }
    }

    const pendingRefreshes = new Map<string, Promise<void>>()

    function refreshPending(sessionIDs: string[]) {
      const scopes = new Map<string, string[]>()
      for (const sessionID of new Set(sessionIDs)) {
        if (deletedSessions.has(sessionID)) continue
        const session = result.session.get(sessionID)
        const scope = JSON.stringify([session?.directory, session?.workspaceID])
        const entries = scopes.get(scope) ?? []
        entries.push(sessionID)
        scopes.set(scope, entries)
      }
      const key = JSON.stringify([sdk.generation(), connectionRevision, project.workspace.revision(), [...scopes]])
      const existing = pendingRefreshes.get(key)
      if (existing) return existing
      const guards = new Map(sessionIDs.map((sessionID) => [sessionID, readGuard(sessionID)]))
      const task = (async () => {
        const errors: unknown[] = []
        for (const entries of scopes.values()) {
          for (let index = 0; index < entries.length; index += 4) {
            const targets = entries.slice(index, index + 4).filter((id) => guards.get(id)?.())
            if (!targets.length) continue
            const results = await Promise.allSettled([refreshPermissions(targets), refreshQuestions(targets)])
            for (const outcome of results) if (outcome.status === "rejected") errors.push(outcome.reason)
          }
        }
        if (errors.length) throw new AggregateError(errors, "Could not refresh pending requests")
      })().finally(() => pendingRefreshes.delete(key))
      pendingRefreshes.set(key, task)
      return task
    }

    function invalidateHistory(sessionID: string) {
      fullSyncedSessions.delete(sessionID)
      syncingSessions.delete(sessionID)
      hydratingSessions.delete(sessionID)
      tailCursors.delete(sessionID)
      tailNeedsRefresh.delete(sessionID)
    }

    function releaseTranscript(sessionID: string) {
      if (cachedTranscripts.delete(sessionID)) bumpCacheRevision((revision) => revision + 1)
      invalidateHistory(sessionID)
      clearReading(sessionID)
      setStore(produce((draft) => {
        for (const message of draft.message[sessionID] ?? []) delete draft.part[message.id]
        delete draft.message[sessionID]
      }))
    }

    function forgetSession(sessionID: string) {
      deletedSessions.add(sessionID)
      bumpDeletedRevision((revision) => revision + 1)
      releaseTranscript(sessionID)
      questionRevisions.delete(sessionID)
      todoRevisions.delete(sessionID)
      permissionRevisions.delete(sessionID)
      diffRevisions.delete(sessionID)
      for (const key of permissionScopes.keys()) {
        if (key.startsWith(`${sessionID}:`)) permissionScopes.delete(key)
      }
      setStore(
        produce((draft) => {
          delete draft.permission[sessionID]
          delete draft.question[sessionID]
          delete draft.todo[sessionID]
          delete draft.session_diff[sessionID]
          delete draft.session_status[sessionID]
          delete draft.execution_revision[sessionID]
        }),
      )
    }

    const unsubscribe = event.subscribe((event, { directory, workspace }) => {
      if (event.id) {
        if (seenEvents.has(event.id)) return
        seenEvents.add(event.id)
        if (seenEvents.size > 8192) seenEvents.delete(seenEvents.values().next().value!)
      }
      const properties = event.properties
      if (properties && "sessionID" in properties && typeof properties.sessionID === "string" &&
          deletedSessions.has(properties.sessionID)) return
      switch (event.type) {
        case "server.connected": {
          const initial = !connected && sdk.generation() === 0
          connected = true
          if (!initial) resetConnectionReads()
          break
        }
        case "server.instance.disposed":
          if (directory === (active ? result.session.get(active.sessionID)?.directory : project.instance.directory()))
            resetConnectionReads()
          break
        case "global.disposed":
          resetConnectionReads()
          break
        case "permission.v2.replied":
        case "permission.replied": {
          markPermissionChanged(event.properties.sessionID)
          const requests = store.permission[event.properties.sessionID]
          if (!requests) break
          const match = search(requests, event.properties.requestID, (r) => r.id)
          if (!match.found) break
          permissionScopes.delete(`${event.properties.sessionID}:${event.properties.requestID}`)
          setStore(
            "permission",
            event.properties.sessionID,
            produce((draft) => {
              draft.splice(match.index, 1)
            }),
          )
          break
        }

        case "permission.v2.canceled": {
          // The request left the authoritative list without a decision. Drop
          // only this pair, and invalidate the reads that started before it so
          // a snapshot cannot recreate the prompt.
          markPermissionChanged(event.properties.sessionID)
          permissionScopes.delete(`${event.properties.sessionID}:${event.properties.requestID}`)
          const requests = store.permission[event.properties.sessionID]
          if (!requests) break
          const match = search(requests, event.properties.requestID, (r) => r.id)
          if (!match.found) break
          setStore(
            "permission",
            event.properties.sessionID,
            produce((draft) => {
              draft.splice(match.index, 1)
            }),
          )
          break
        }

        case "permission.v2.asked": {
          const data = event.properties
          rememberPermission(
            {
              id: data.id,
              sessionID: data.sessionID,
              permission: data.action,
              patterns: data.resources,
              always: data.save ?? [],
              metadata: data.metadata ?? {},
              tool:
                data.source?.type === "tool"
                  ? { messageID: data.source.messageID, callID: data.source.callID }
                  : undefined,
            },
            directory,
            workspace,
          )
          break
        }

        case "permission.asked": {
          rememberPermission(event.properties, directory, workspace)
          break
        }

        case "question.v2.replied":
        case "question.v2.rejected":
        case "question.replied":
        case "question.rejected": {
          const sessionID = event.properties.sessionID
          questionRevisions.set(sessionID, (questionRevisions.get(sessionID) ?? 0) + 1)
          const requests = store.question[event.properties.sessionID]
          if (!requests) break
          const match = search(requests, event.properties.requestID, (r) => r.id)
          if (!match.found) break
          setStore(
            "question",
            event.properties.sessionID,
            produce((draft) => {
              draft.splice(match.index, 1)
            }),
          )
          break
        }

        case "question.v2.asked":
        case "question.asked": {
          const request: PendingQuestion = event.type === "question.v2.asked"
            ? { ...event.properties, source: "v2" }
            : event.properties
          questionRevisions.set(request.sessionID, (questionRevisions.get(request.sessionID) ?? 0) + 1)
          const requests = store.question[request.sessionID]
          if (!requests) {
            setStore("question", request.sessionID, [request])
            break
          }
          const match = search(requests, request.id, (r) => r.id)
          if (match.found) {
            setStore("question", request.sessionID, match.index, reconcile(request))
            break
          }
          setStore(
            "question",
            request.sessionID,
            produce((draft) => {
              draft.splice(match.index, 0, request)
            }),
          )
          break
        }

        case "todo.updated":
          todoRevisions.set(event.properties.sessionID, (todoRevisions.get(event.properties.sessionID) ?? 0) + 1)
          setStore("todo", event.properties.sessionID, event.properties.todos)
          break

        case "session.diff":
          diffRevisions.set(event.properties.sessionID, (diffRevisions.get(event.properties.sessionID) ?? 0) + 1)
          setStore("session_diff", event.properties.sessionID, event.properties.diff)
          break

        case "session.deleted": {
          markSessionChanged(event.properties.info.id)
          forgetSession(event.properties.info.id)
          const result = search(store.session, event.properties.info.id, (s) => s.id)
          if (result.found) {
            setStore(
              "session",
              produce((draft) => {
                draft.splice(result.index, 1)
              }),
            )
          }
          break
        }
        case "session.updated": {
          if (deletedSessions.has(event.properties.info.id)) break
          markSessionChanged(event.properties.info.id)
          const result = search(store.session, event.properties.info.id, (s) => s.id)
          if (result.found) {
            const current = store.session[result.index]
            if (current.directory !== event.properties.info.directory ||
                current.workspaceID !== event.properties.info.workspaceID || current.path !== event.properties.info.path) {
              releaseTranscript(current.id)
              if (active?.sessionID === current.id) scheduleReconciliation()
            }
            setStore("session", result.index, reconcile(event.properties.info))
            if (event.properties.info.time.archived !== undefined) releaseTranscript(current.id)
            break
          }
          setStore(
            "session",
            produce((draft) => {
              draft.splice(result.index, 0, event.properties.info)
            }),
          )
          break
        }

        case "session.next.moved": {
          releaseTranscript(event.properties.sessionID)
          if (active?.sessionID === event.properties.sessionID) scheduleReconciliation()
          markSessionChanged(event.properties.sessionID)
          const result = search(store.session, event.properties.sessionID, (s) => s.id)
          if (!result.found) break
          setStore(
            "session",
            result.index,
            produce((session) => {
              session.directory = event.properties.location.directory
              session.path = event.properties.subdirectory
              session.workspaceID = event.properties.location.workspaceID
              session.time.updated = event.properties.timestamp
            }),
          )
          break
        }

        case "session.next.title.updated": {
          markSessionChanged(event.properties.sessionID)
          const result = search(store.session, event.properties.sessionID, (s) => s.id)
          if (!result.found) break
          setStore(
            "session",
            result.index,
            produce((session) => {
              session.title = event.properties.title
            }),
          )
          break
        }

        case "session.next.prompted": {
          const props = event.properties
          upsertMessage({
            id: props.messageID,
            sessionID: props.sessionID,
            role: "user",
            time: { created: millis(props.timestamp) },
            agent: "",
            model: { providerID: "", modelID: "" },
            tools: {},
          })
          if (props.prompt.text) {
            upsertPart({
              id: `prt_v2_${props.messageID}`,
              sessionID: props.sessionID,
              messageID: props.messageID,
              type: "text",
              text: props.prompt.text,
            })
          }
          break
        }

        case "session.next.preparation.failed": {
          const props = event.properties
          const lastUser = (store.message[props.sessionID] ?? []).findLast((message) => message.role === "user")
          upsertMessage({
            id: props.messageID,
            sessionID: props.sessionID,
            role: "assistant",
            time: { created: props.timestamp, completed: props.timestamp },
            error: { name: "UnknownError", data: { message: props.message } },
            parentID: lastUser?.id ?? "",
            modelID: lastUser?.model?.modelID ?? "",
            providerID: lastUser?.model?.providerID ?? "",
            mode: "",
            agent: lastUser?.agent ?? "",
            path: { cwd: "", root: "" },
            cost: 0,
            tokens: emptyTokens(),
          })
          break
        }

        case "session.next.step.started": {
          const props = event.properties
          const parentID = "parentID" in props && typeof props.parentID === "string" ? props.parentID : ""
          const mode = "mode" in props && typeof props.mode === "string" && props.mode ? props.mode : props.agent
          upsertMessage({
            id: props.assistantMessageID,
            sessionID: props.sessionID,
            role: "assistant",
            time: { created: millis(props.timestamp) },
            parentID,
            modelID: props.model.id,
            providerID: props.model.providerID,
            mode,
            agent: props.agent,
            path: { cwd: "", root: "" },
            cost: 0,
            tokens: emptyTokens(),
          })
          break
        }

        case "session.next.step.ended": {
          const props = event.properties
          const messages = store.message[props.sessionID]
          const index = messages?.findIndex((item) => item.id === props.assistantMessageID) ?? -1
          if (index === -1) {
            missedUpdate(props.sessionID)
            break
          }
          touchMessage(props.sessionID, props.assistantMessageID)
          setStore(
            "message",
            props.sessionID,
            index,
            produce((draft: TranscriptRow) => {
              if (draft.role !== "assistant") return
              draft.time.completed = millis(props.timestamp)
              draft.finish = props.finish
              draft.cost = props.cost
              draft.tokens = { ...props.tokens }
            }),
          )
          break
        }

        case "session.next.step.failed": {
          const props = event.properties
          const messages = store.message[props.sessionID]
          const index = messages?.findIndex((item) => item.id === props.assistantMessageID) ?? -1
          if (index === -1) {
            missedUpdate(props.sessionID)
            break
          }
          touchMessage(props.sessionID, props.assistantMessageID)
          setStore(
            "message",
            props.sessionID,
            index,
            produce((draft: TranscriptRow) => {
              if (draft.role !== "assistant") return
              draft.time.completed = props.timestamp
              draft.error = toLegacyError(props.error)
            }),
          )
          break
        }

        case "session.next.text.started": {
          const props = event.properties
          if (store.part[props.assistantMessageID]?.some((part) => part.id === props.textID)) break
          upsertPart({
            id: props.textID,
            sessionID: props.sessionID,
            messageID: props.assistantMessageID,
            type: "text",
            text: "",
          })
          break
        }

        case "session.next.text.delta": {
          const props = event.properties
          const parts = store.part[props.assistantMessageID]
          const index = parts?.findIndex((part) => part.id === props.textID) ?? -1
          if (index === -1) {
            missedUpdate(props.sessionID)
            break
          }
          touchPart(props.sessionID, props.textID, props.assistantMessageID)
          setStore(
            "part",
            props.assistantMessageID,
            index,
            produce((draft: Part) => {
              if (draft.type === "text") draft.text += props.delta
            }),
          )
          break
        }

        case "session.next.text.ended": {
          const props = event.properties
          upsertPart({
            id: props.textID,
            sessionID: props.sessionID,
            messageID: props.assistantMessageID,
            type: "text",
            text: props.text,
          })
          break
        }

        case "session.next.reasoning.started": {
          const props = event.properties
          if (store.part[props.assistantMessageID]?.some((part) => part.id === props.reasoningID)) break
          upsertPart({
            id: props.reasoningID,
            sessionID: props.sessionID,
            messageID: props.assistantMessageID,
            type: "reasoning",
            text: "",
            time: { start: millis(props.timestamp) },
          })
          break
        }

        case "session.next.reasoning.delta": {
          const props = event.properties
          const parts = store.part[props.assistantMessageID]
          const index = parts?.findIndex((part) => part.id === props.reasoningID) ?? -1
          if (index === -1) {
            missedUpdate(props.sessionID)
            break
          }
          touchPart(props.sessionID, props.reasoningID, props.assistantMessageID)
          setStore(
            "part",
            props.assistantMessageID,
            index,
            produce((draft: Part) => {
              if (draft.type === "reasoning") draft.text += props.delta
            }),
          )
          break
        }

        case "session.next.reasoning.ended": {
          const props = event.properties
          const parts = store.part[props.assistantMessageID]
          const index = parts?.findIndex((part) => part.id === props.reasoningID) ?? -1
          if (index === -1) {
            upsertPart({
              id: props.reasoningID,
              sessionID: props.sessionID,
              messageID: props.assistantMessageID,
              type: "reasoning",
              text: props.text,
              time: { start: millis(props.timestamp), end: millis(props.timestamp) },
            })
            break
          }
          touchPart(props.sessionID, props.reasoningID, props.assistantMessageID)
          setStore(
            "part",
            props.assistantMessageID,
            index,
            produce((draft: Part) => {
              if (draft.type !== "reasoning") return
              draft.text = props.text
              draft.time = { start: draft.time?.start ?? millis(props.timestamp), end: millis(props.timestamp) }
            }),
          )
          break
        }

        case "session.next.compaction.started": {
          const props = event.properties
          upsertCompaction({
            id: props.operation?.id ?? props.messageID,
            sessionID: props.sessionID,
            role: "compaction",
            reason: props.reason,
            state: "running",
            operationID: props.operation?.id,
            messageID: props.messageID,
            time: { created: millis(props.timestamp), updated: millis(props.timestamp) },
          })
          break
        }

        case "session.next.compaction.delta": {
          const props = event.properties
          const messages = store.message[props.sessionID] ?? []
          // The update carries the identity of the intent when the
          // authority knows it, so the update reaches the line of the
          // operator and the line of the boundary alike.
          const operationID = props.operation?.id
          const index = compactionIndex(messages, {
            id: operationID ?? props.messageID,
            messageID: props.messageID,
            ...(operationID ? { operationID } : {}),
          })
          if (index === -1) {
            // The start of the compaction was not observed. A revision above
            // the first one means the run began before this client saw it, so
            // the draft lost the text that came before it and the authority is
            // asked for the whole text instead of a partial that starts in the
            // middle.
            if (operationID && props.revision !== undefined && props.revision > 1) {
              void reconcileCompaction({ sessionID: props.sessionID, operationID })
              break
            }
            // The line still belongs to the boundary the provider is writing.
            upsertCompaction({
              id: operationID ?? props.messageID,
              sessionID: props.sessionID,
              role: "compaction",
              reason: "manual",
              state: "running",
              messageID: props.messageID,
              ...(operationID ? { operationID } : {}),
              draft: props.text,
              ...(props.revision !== undefined ? { revision: props.revision } : {}),
              ...(props.offset !== undefined ? { offset: props.offset } : {}),
              time: { created: millis(props.timestamp), updated: millis(props.timestamp) },
            })
            break
          }
          const current = messages[index]
          if (current.role !== "compaction") break
          const progress = compactionProgress(current, {
            ...(props.revision !== undefined ? { revision: props.revision } : {}),
            ...(props.offset !== undefined ? { offset: props.offset } : {}),
            text: props.text,
          })
          if (!progress.applied) {
            // A duplicate carries a revision the line already applied. A gap
            // means the draft lost an update, and the authority holds the
            // whole text of the run.
            if (progress.gap && current.operationID)
              void reconcileCompaction({ sessionID: props.sessionID, operationID: current.operationID })
            break
          }
          touchMessage(props.sessionID, current.id)
          setStore(
            "message",
            props.sessionID,
            index,
            reconcile(
              mergeCompaction(current, {
                ...progress.row,
                time: { created: current.time.created, updated: millis(props.timestamp) },
              }),
            ),
          )
          break
        }

        case "session.next.compaction.ended": {
          const props = event.properties
          upsertCompaction({
            id: props.operation?.id ?? props.messageID,
            sessionID: props.sessionID,
            role: "compaction",
            reason: props.reason,
            state: "completed",
            operationID: props.operation?.id,
            messageID: props.messageID,
            summary: props.text,
            recent: props.recent,
            time: { created: millis(props.timestamp), updated: millis(props.timestamp), completed: millis(props.timestamp) },
          })
          break
        }

        case "session.next.compaction.failed": {
          const props = event.properties
          upsertCompaction({
            id: props.operation.id,
            sessionID: props.sessionID,
            role: "compaction",
            reason: props.operation.params.reason,
            state: "failed",
            cause: compactionReceiptCause(props.cause, props.detail),
            operationID: props.operation.id,
            time: { created: millis(props.timestamp), updated: millis(props.timestamp), completed: millis(props.timestamp) },
          })
          break
        }

        case "session.next.compaction.cancelled": {
          const props = event.properties
          upsertCompaction({
            id: props.operation.id,
            sessionID: props.sessionID,
            role: "compaction",
            reason: props.operation.params.reason,
            state: "cancelled",
            cause: "canceled",
            operationID: props.operation.id,
            time: { created: millis(props.timestamp), updated: millis(props.timestamp), completed: millis(props.timestamp) },
          })
          break
        }

        case "session.next.revert.staged":
        case "session.next.revert.cleared": {
          const props = event.properties
          markSessionChanged(props.sessionID)
          const result = search(store.session, props.sessionID, (session) => session.id)
          if (result.found) {
            const revert = "revert" in props ? props.revert : undefined
            setStore("session", result.index, "revert", revert)
          }
          break
        }

        case "session.next.tool.input.started":
        case "session.next.tool.input.ended":
        case "session.next.tool.called":
        case "session.next.tool.progress":
        case "session.next.tool.success":
        case "session.next.tool.failed": {
          const props = event.properties
          const previous = store.part[props.assistantMessageID]?.find((part) => part.id === props.callID)
          if (previous && previous.type !== "tool") break
          if (previous?.state.status === "completed" || previous?.state.status === "error") break
          const time = millis(props.timestamp)
          const start = previous?.state.status === "running" ? previous.state.time.start : time
          const base = { id: props.callID, time: { created: start, ran: start, completed: time } }
          const part = (() => {
            switch (event.type) {
              case "session.next.tool.input.started":
                if (previous) return
                return legacyToolPart(props.sessionID, props.assistantMessageID, {
                  ...base, name: event.properties.name, state: { status: "pending", input: "" },
                }, start)
              case "session.next.tool.input.ended":
                if (previous?.state.status !== "pending") return
                return legacyToolPart(props.sessionID, props.assistantMessageID, {
                  ...base, name: previous.tool, state: { status: "pending", input: event.properties.text },
                }, start)
              case "session.next.tool.called":
                if (previous?.state.status === "running") return
                return legacyToolPart(props.sessionID, props.assistantMessageID, {
                  ...base, name: event.properties.tool, state: { status: "running", input: event.properties.input },
                }, start)
              case "session.next.tool.progress":
              case "session.next.tool.success":
              case "session.next.tool.failed": {
                if (!previous || (event.type === "session.next.tool.progress" && previous.state.status !== "running")) return
                const progress = event.properties
                const status = event.type === "session.next.tool.progress" ? "running"
                  : event.type === "session.next.tool.success" ? "completed" : "error"
                return legacyToolPart(props.sessionID, props.assistantMessageID, {
                  ...base, name: previous.tool, state: {
                    status, input: previous.state.input, content: progress.content,
                    structured: progress.structured ?? (previous.state.status === "running" ? previous.state.metadata : undefined),
                    ...("error" in progress ? { error: progress.error } : {}),
                    ...("result" in progress ? { result: progress.result } : {}),
                  },
                }, start)
              }
            }
          })()
          if (part) upsertPart(part)
          else if (!previous) missedUpdate(props.sessionID)
          break
        }

        case "session.status": {
          const { sessionID, status } = event.properties
          if (store.session_status[sessionID]?.type !== status.type) {
            setStore("execution_revision", sessionID, (revision) => (revision ?? 0) + 1)
          }
          setStore("session_status", sessionID, status)
          break
        }

        case "message.updated": {
          upsertMessage(event.properties.info)
          break
        }
        case "message.removed": {
          touchMessage(event.properties.sessionID, event.properties.messageID)
          if (historyChanges?.sessionID === event.properties.sessionID) historyChanges.removed = true
          const page = untrack(reading)
          if (page?.sessionID === event.properties.sessionID && page.messages.some((item) => item.info.id === event.properties.messageID)) {
            historyPages = []
            olderCursor = undefined
            setReading({ ...page, messages: page.messages.filter((item) => item.info.id !== event.properties.messageID) })
          }
          const messages = store.message[event.properties.sessionID]
          const index = messages?.findIndex((message) => message.id === event.properties.messageID)
          if (index !== undefined && index !== -1) {
            tailNeedsRefresh.add(event.properties.sessionID)
            setStore(
              "message",
              event.properties.sessionID,
              produce((draft) => {
                draft.splice(index, 1)
              }),
            )
            setStore("part", event.properties.messageID, undefined!)
          }
          break
        }
        case "message.part.updated": {
          upsertPart(event.properties.part)
          break
        }

        case "message.part.delta": {
          const parts = store.part[event.properties.messageID]
          const result = search(parts ?? [], event.properties.partID, (part) => part.id)
          if (!result.found) {
            missedUpdate(event.properties.sessionID)
            break
          }
          touchPart(event.properties.sessionID, event.properties.partID, event.properties.messageID)
          setStore(
            "part",
            event.properties.messageID,
            produce((draft) => {
              const part = draft[result.index]
              const field = event.properties.field as keyof typeof part
              const existing = part[field] as string | undefined
              ;(part[field] as string) = (existing ?? "") + event.properties.delta
            }),
          )
          break
        }

        case "message.part.removed": {
          touchPart(event.properties.sessionID, event.properties.partID, event.properties.messageID)
          const parts = store.part[event.properties.messageID]
          const result = search(parts ?? [], event.properties.partID, (part) => part.id)
          if (result.found) {
            setStore(
              "part",
              event.properties.messageID,
              produce((draft) => {
                draft.splice(result.index, 1)
              }),
            )
          }
          break
        }

        case "lsp.updated": {
          void result.load.lsp(true)
          break
        }

        case "vcs.branch.updated": {
          if (workspace === project.workspace.current()) {
            const key = `vcs:${workspace ?? ""}`
            workspaceRequestRevisions.set(key, (workspaceRequestRevisions.get(key) ?? 0) + 1)
            workspaceLoaded.add(key)
            const vcs = { branch: event.properties.branch }
            workspaceValues.set(key, vcs)
            setStore("vcs", vcs)
          }
          break
        }
      }
    })

    const exit = useExit()
    const args = useArgs()

    async function bootstrap(input: { fatal?: boolean } = {}) {
      const fatal = input.fatal ?? true
      const revision = ++bootstrapRevision
      const workspace = project.workspace.current()
      const projectPromise = project.sync()
      const sessionRevisionsAtStart = new Map(sessionRevisions)
      const sessionListPromise = args.continue ? projectPromise.then(() => listSessions(workspace)) : undefined
      const providersPromise = sdk.client.config.providers({ workspace }, { throwOnError: true })
      const providerListPromise = sdk.client.provider.list({ workspace }, { throwOnError: true })
      const capabilitiesPromise = sdk.client.experimental.capabilities
        .get({ workspace }, { throwOnError: true })
        .then((x) => x.data)
        .catch(() => undefined)
      const agentsPromise = sdk.client.app.agents({ workspace }, { throwOnError: true })
      const configPromise = sdk.client.config.get({ workspace }, { throwOnError: true })
      try {
        const [providers, providerList, capabilities, agents, config, , sessions] = await Promise.all([
          providersPromise,
          providerListPromise,
          capabilitiesPromise,
          agentsPromise,
          configPromise,
          projectPromise,
          ...(sessionListPromise ? [sessionListPromise] : []),
        ])
        if (revision !== bootstrapRevision || project.workspace.current() !== workspace) return
        batch(() => {
          setStore("provider", reconcile(providers.data!.providers))
          setStore("provider_default", reconcile(providers.data!.default))
          setStore("provider_next", reconcile(providerList.data!))
          setStore("capabilities", "experimentalBackgroundSubagents", capabilities?.backgroundSubagents === true)
          setStore("agent", reconcile(agents.data ?? []))
          setStore("config", reconcile(config.data!))
          if (sessions) {
            sessionListCache = {
              workspace,
              directory: listDirectory(),
              sessions,
              revisions: sessionRevisionsAtStart,
            }
            setLoadedDirectory(listDirectory())
            applySessionList(sessions, sessionRevisionsAtStart)
          }
          setStore("status", "complete")
        })
      } catch (e) {
        if (revision !== bootstrapRevision || project.workspace.current() !== workspace) return
        console.error("tui bootstrap failed", {
          error: e instanceof Error ? e.message : String(e),
          name: e instanceof Error ? e.name : undefined,
          stack: e instanceof Error ? e.stack : undefined,
        })
        if (fatal) {
          exit(e)
          return
        }
        throw e
      }
    }

    onMount(() => {
      void bootstrap()
    })

    const result = {
      data: store,
      reconciliation,
      transportStatus() {
        if (sdk.connection() === "connecting") return "Connecting…"
        if (sdk.connection() === "reconnecting") return "Reconnecting…"
        if (reconciliation() === "syncing") return "Refreshing session…"
        if (reconciliation() === "stale") return "Session may be out of date"
      },
      set: setStore,
      load: {
        consoleState(force = false) {
          return loadWorkspaceData(
            "console",
            (workspace) =>
              sdk.client.experimental.console
                .get({ workspace }, { throwOnError: true })
                .then((response) => response.data ?? emptyConsoleState)
                .catch(() => emptyConsoleState),
            (value) => setStore("console_state", reconcile(value)),
            force,
          )
        },
        command(force = false) {
          return loadWorkspaceData(
            "command",
            (workspace) => sdk.client.command.list({ workspace }).then((response) => response.data ?? []),
            (value) => setStore("command", reconcile(value)),
            force,
          )
        },
        lsp(force = false) {
          return loadWorkspaceData(
            "lsp",
            (workspace) => sdk.client.lsp.status({ workspace }).then((response) => response.data ?? []),
            (value) => setStore("lsp", reconcile(value)),
            force,
          )
        },
        mcp(force = false) {
          return loadWorkspaceData(
            "mcp",
            (workspace) => sdk.client.mcp.status({ workspace }).then((response) => response.data ?? {}),
            (value) => setStore("mcp", reconcile(value)),
            force,
          )
        },
        mcpResource(force = false) {
          return loadWorkspaceData(
            "mcp-resource",
            (workspace) => sdk.client.experimental.resource.list({ workspace }).then((response) => response.data ?? {}),
            (value) => setStore("mcp_resource", reconcile(value)),
            force,
          )
        },
        formatter(force = false) {
          return loadWorkspaceData(
            "formatter",
            (workspace) => sdk.client.formatter.status({ workspace }).then((response) => response.data ?? []),
            (value) => setStore("formatter", reconcile(value)),
            force,
          )
        },
        sessionStatus(force = false) {
          return loadWorkspaceData(
            "session-status",
            async (workspace) => {
              const revision = { ...store.execution_revision }
              const [legacy, v2] = await Promise.all([
                sdk.client.session.status({ workspace }, { throwOnError: true }),
                sdk.client.v2.session.active({ throwOnError: true }).catch(() => undefined),
              ])
              const statuses: Record<string, SessionStatus> = { ...legacy.data }
              for (const sessionID of Object.keys(v2?.data?.data ?? {})) {
                statuses[sessionID] ??= { type: "busy" }
              }
              // Legacy status is a full snapshot and omits idle sessions. A failed
              // v2 read must not keep those sessions busy. A newer status event is
              // protected by execution_revision.
              return { revision, statuses }
            },
            ({ revision, statuses }) => {
              setStore(produce((draft) => {
                const ids = new Set([...Object.keys(draft.session_status), ...Object.keys(statuses)])
                for (const sessionID of ids) {
                  if (revision[sessionID] !== draft.execution_revision[sessionID]) continue
                  const next = statuses[sessionID]
                  if (next) draft.session_status[sessionID] = next
                  else delete draft.session_status[sessionID]
                }
              }))
            },
            force,
          )
        },
        providerAuth(force = false) {
          return loadWorkspaceData(
            "provider-auth",
            (workspace) => sdk.client.provider.auth({ workspace }).then((response) => response.data ?? {}),
            (value) => setStore("provider_auth", reconcile(value)),
            force,
          )
        },
        vcs(force = false) {
          return loadWorkspaceData(
            "vcs",
            (workspace) => sdk.client.vcs.get({ workspace }).then((response) => response.data),
            (value) => setStore("vcs", reconcile(value)),
            force,
          )
        },
      },
      get status() {
        return store.status
      },
      get ready() {
        if (startup.skipInitialLoading) return true
        return store.status !== "loading"
      },
      get path() {
        return project.instance.path()
      },
      session: {
        get(sessionID: string) {
          const match = search(store.session, sessionID, (s) => s.id)
          if (match.found) return store.session[match.index]
          return undefined
        },
        query() {
          return sessionListQuery()
        },
        setListDirectory(directory: string | undefined) {
          if (listDirectory() === directory) return
          setListDirectory(directory)
          void loadSessionList(true)
        },
        loadedDirectory() {
          return loadedDirectory()
        },
        load() {
          return loadSessionList()
        },
        async refresh() {
          await loadSessionList(true)
        },
        status(sessionID: string) {
          const session = result.session.get(sessionID)
          if (!session) return "idle"
          if (session.time.compacting) return "compacting"
          const messages = store.message[sessionID] ?? []
          const last = messages.at(-1)
          if (!last) return "idle"
          if (last.role === "user") return "working"
          return last.time.completed ? "idle" : "working"
        },
        /**
         * The line of one compaction of a session.
         *
         * The client owns the intent before the authority admits it, so the
         * line appears with the identity the operator sent. Every update
         * carries that identity, so an update of another session or of
         * another attempt never reaches this line.
         */
        compaction: {
          intent(input: { sessionID: string; operationID: string }) {
            const now = Date.now()
            upsertCompaction({
              id: input.operationID,
              sessionID: input.sessionID,
              role: "compaction",
              reason: "manual",
              state: "intent",
              operationID: input.operationID,
              time: { created: now, updated: now },
            })
          },
          outcome(input: {
            sessionID: string
            operationID: string
            state: CompactionState
            cause?: CompactionCause
          }) {
            const now = Date.now()
            upsertCompaction({
              id: input.operationID,
              sessionID: input.sessionID,
              role: "compaction",
              reason: "manual",
              state: input.state,
              cause: input.cause,
              operationID: input.operationID,
              time: { created: now, updated: now, completed: now },
            })
          },
          remove(input: { sessionID: string; operationID: string }) {
            removeCompaction(input)
          },
          /**
           * Reads the receipt of one operation and applies it to the line.
           *
           * The client asks for the receipt of the intent it sent when the
           * response of the request was lost, and the authority answers with
           * the outcome it recorded.
           */
          async reconcile(input: { sessionID: string; operationID: string }) {
            return reconcileCompaction(input)
          },
        },
        deleted(sessionID: string) {
          deletedRevision()
          return deletedSessions.has(sessionID)
        },
        unavailable(sessionID: string) {
          return result.session.deleted(sessionID) || result.session.get(sessionID)?.time.archived !== undefined
        },
        missing(sessionID: string) {
          markSessionChanged(sessionID)
          forgetSession(sessionID)
          setStore("session", (sessions) => sessions.filter((item) => item.id !== sessionID))
        },
        recover(sessionID: string) {
          if (active?.sessionID !== sessionID) return
          setReconciliation("stale")
          scheduleReconciliation(3000)
        },
        activate(sessionID: string, pending: () => string[]) {
          const view = { sessionID, pending }
          viewRevision++
          active = view
          clearReading()
          if (cachedTranscripts.has(sessionID)) retainTranscript(sessionID)
          trimTranscripts()
          if (untrack(reconciliation) !== "current") scheduleReconciliation()
          return () => {
            if (active !== view) return
            viewRevision++
            active = undefined
            clearReading()
            trimTranscripts()
          }
        },
        async sync(sessionID: string) {
          if (deletedSessions.has(sessionID) || fullSyncedSessions.has(sessionID)) return
          const token = retainTranscript(sessionID)
          trimTranscripts()
          const guard = readGuard(sessionID)
          const view = active?.sessionID === sessionID ? viewRevision : undefined
          const valid = () => cachedTranscripts.get(sessionID) === token && guard() &&
            (view === undefined || view === viewRevision)
          const todoRevision = todoRevisions.get(sessionID)
          const syncing = syncingSessions.get(sessionID)
          if (syncing?.valid()) return syncing.task
          const tracker = { messages: new Set<string>(), parts: new Set<string>(), missedUpdate: false }
          hydratingSessions.set(sessionID, tracker)
          const sessionRevision = sessionRevisions.get(sessionID) ?? 0
          const task = (async () => {
            const signal = sdk.readSignal()
            const [session, history, todo] = await Promise.allSettled([
              sdk.client.session.get({ sessionID }, { signal }),
              readHistoryPage(sessionID, firstHistoryPage, signal),
              sdk.client.session.todo({ sessionID }, { signal }),
            ])
            sdk.flushEvents()
            if (!valid()) return
            if (session.status === "fulfilled" && session.value.response.status === 404) {
              result.session.missing(sessionID)
              return
            }
            if (session.status === "rejected") throw session.reason
            if (history.status === "rejected") throw history.reason
            if (!session.value.data) throw new Error("Invalid session response")
            if (session.value.data.time.archived !== undefined) {
              setStore("session", (sessions) => [...sessions.filter((item) => item.id !== sessionID), session.value.data!]
                .sort((a, b) => a.id.localeCompare(b.id)))
              releaseTranscript(sessionID)
              return
            }
            const combinedMessages = history.value.messages
            setStore(
              produce((draft) => {
                const match = search(draft.session, sessionID, (s) => s.id)
                const currentSession = match.found ? draft.session[match.index] : undefined
                const sessionInfo =
                  (sessionRevisions.get(sessionID) ?? 0) !== sessionRevision && currentSession
                    ? currentSession
                    : session.value.data!
                if (match.found) draft.session[match.index] = sessionInfo
                if (!match.found) {
                  // A list captured before hydration must preserve this entry.
                  markSessionChanged(sessionID)
                  draft.session.splice(match.index, 0, session.value.data!)
                }
                if (todo.status === "fulfilled" && todo.value.data && todoRevisions.get(sessionID) === todoRevision)
                  draft.todo[sessionID] = todo.value.data
                const currentMessages = draft.message[sessionID] ?? []
                const infos = combinedMessages.flatMap((message) => {
                  const current = currentMessages.find(
                    (item) =>
                      item.id === message.info.id ||
                      (message.info.role === "compaction" &&
                        item.role === "compaction" &&
                        item.messageID !== undefined &&
                        item.messageID === message.info.messageID),
                  )
                  if (tracker.messages.has(message.info.id)) return current ? [current] : []
                  // A compaction line keeps the identity of the intent that
                  // produced it. The paginated boundary and the receipt of the
                  // same conclusion are one line, and the identity of the
                  // intent is the one the operator sent.
                  if (message.info.role === "compaction" && current?.role === "compaction")
                    return [
                      {
                        ...mergeCompaction(current, message.info),
                        operationID: current.operationID ?? message.info.operationID,
                      },
                    ]
                  return [message.info]
                })
                infos.push(
                  ...currentMessages.filter(
                    (message) => (tracker.messages.has(message.id) ||
                      (message.role === "compaction" && message.state !== "completed")) &&
                      !infos.some((item) => item.id === message.id),
                  ),
                )
                infos.sort(compareMessage)
                const removed = infos.slice(0, -sessionMessageWindow)
                const visible = infos.slice(-sessionMessageWindow)
                const visibleIDs = new Set(visible.map((message) => message.id))
                for (const message of combinedMessages) {
                  if (!visibleIDs.has(message.info.id)) {
                    delete draft.part[message.info.id]
                    continue
                  }
                  const currentParts = draft.part[message.info.id] ?? []
                  const parts = message.parts.flatMap((part) => {
                    const current = currentParts.find((item) => item.id === part.id)
                    if (tracker.parts.has(part.id)) return current ? [current] : []
                    if (
                      current &&
                      (part.type === "text" || part.type === "reasoning") &&
                      (current.type === "text" || current.type === "reasoning") &&
                      part.text.length === 0 &&
                      current.text.length > 0
                    ) {
                      return [current]
                    }
                    return [part]
                  })
                  parts.push(
                    ...currentParts.filter(
                      (part) => tracker.parts.has(part.id) && !parts.some((item) => item.id === part.id),
                    ),
                  )
                  draft.part[message.info.id] = parts
                }
                for (const message of [...currentMessages, ...removed]) {
                  if (!visibleIDs.has(message.id)) delete draft.part[message.id]
                }
                draft.message[sessionID] = visible
              }),
            )
            tailNeedsRefresh.delete(sessionID)
            if (history.value.next) tailCursors.set(sessionID, history.value.next)
            else tailCursors.delete(sessionID)
            // An incremental event can arrive before its message or tool exists locally.
            if (tracker.missedUpdate && active?.sessionID === sessionID) {
              scheduleReconciliation(250)
              return
            }
            fullSyncedSessions.add(sessionID)
          })().finally(() => {
            if (syncingSessions.get(sessionID)?.task === task) syncingSessions.delete(sessionID)
            if (hydratingSessions.get(sessionID) === tracker) hydratingSessions.delete(sessionID)
          })
          syncingSessions.set(sessionID, { task, valid })
          return task
        },
        diff(sessionID: string) {
          return loadSessionDiff(sessionID)
        },
        history(sessionID: string) {
          const page = reading()
          return page?.sessionID === sessionID ? page.messages : undefined
        },
        async previous(sessionID: string) {
          if (!untrack(reading) && tailNeedsRefresh.has(sessionID) && !await result.session.latest(sessionID)) return
          const cursor = untrack(reading)?.sessionID === sessionID ? olderCursor : tailCursors.get(sessionID)
          return cursor ? navigateHistory(sessionID, cursor, "older") : Promise.resolve(false)
        },
        newer(sessionID: string) {
          if (untrack(reading)?.sessionID !== sessionID) return Promise.resolve(false)
          const cursor = historyPages.at(-2)
          return cursor ? navigateHistory(sessionID, cursor, "newer") : result.session.latest(sessionID)
        },
        async latest(sessionID: string) {
          const view = viewRevision
          const valid = readGuard(sessionID)
          if (sdk.connection() === "reconnecting" || result.session.unavailable(sessionID)) return
          cancelHistoryRead()
          if (untrack(reading)?.sessionID === sessionID || tailNeedsRefresh.has(sessionID)) fullSyncedSessions.delete(sessionID)
          await result.session.sync(sessionID)
          if (view !== viewRevision || !valid() || !store.message[sessionID]) return
          clearReading(sessionID)
          return true
        },
        async transcript(sessionID: string) {
          const messages = new Map<string, HistoryMessage>()
          const view = viewRevision
          const valid = readGuard(sessionID)
          const signal = sdk.readSignal()
          let cursor: HistoryCursor | undefined = firstHistoryPage
          while (cursor) {
            const page = await readHistoryPage(sessionID, cursor, signal)
            sdk.flushEvents()
            if (!valid() || view !== viewRevision) throw new Error("The session changed while reading its transcript")
            for (const message of page.messages) {
              if (!messages.has(message.info.id)) messages.set(message.info.id, message)
            }
            cursor = page.next
          }
          return [...messages.values()].sort((a, b) => compareMessage(a.info, b.info))
        },
      },
      pending: { refresh: refreshPending },
      permission: {
        refresh(sessionIDs: string[]) {
          return refreshPermissions(sessionIDs)
        },
        // Reconciles against the server after a confirmation found the request
        // gone. The revision bump drops every read that started earlier.
        reconcile(sessionIDs: string[]) {
          for (const sessionID of sessionIDs) markPermissionChanged(sessionID)
          return refreshPermissions(sessionIDs, true)
        },
        scope(request: PermissionRequest) {
          return permissionScopes.get(permissionKey(request))
        },
      },
      bootstrap,
    }

    function navigateHistory(sessionID: string, cursor: HistoryCursor, direction: "older" | "newer") {
      if (historyRead) return historyRead
      if (sdk.connection() === "reconnecting" || !fullSyncedSessions.has(sessionID)) return Promise.resolve(undefined)
      const valid = readGuard(sessionID)
      const view = viewRevision
      const pageAtStart = untrack(reading)
      const token = cachedTranscripts.get(sessionID)
      const changes = { sessionID, messages: new Set<string>(), removed: false, abort: new AbortController() }
      historyChanges = changes
      const signal = AbortSignal.any([sdk.readSignal(), changes.abort.signal])
      const task = (async () => {
        const page = await readHistoryPage(sessionID, cursor, signal)
        // A partial initial source page can leave just one row at the boundary.
        // Join it to the next slice when both fit within the existing mount limit.
        if (page.next && page.messages.length < sessionSourcePageSize && (cursor.legacy?.root || cursor.v2?.root)) {
          const next = await readHistoryPage(sessionID, page.next, signal)
          if (page.messages.length + next.messages.length <= sessionMessageWindow) {
            return { messages: [...next.messages, ...page.messages], next: next.next }
          }
        }
        return page
      })().then((page) => {
        sdk.flushEvents()
        if (!valid() || view !== viewRevision || pageAtStart !== untrack(reading) ||
            cachedTranscripts.get(sessionID) !== token || historyRead !== task || changes.removed ||
            page.messages.some((row) => changes.messages.has(row.info.id))) return
        if (direction === "older" && page.messages.length) historyPages.push(cursor)
        if (direction === "newer") historyPages.pop()
        olderCursor = page.next
        if (page.messages.length) setReading({ sessionID, messages: page.messages })
        return page.messages.length > 0
      }).catch((error) => {
        if (valid() && view === viewRevision && !changes.abort.signal.aborted) throw error
        return undefined
      }).finally(() => {
        if (historyRead !== task) return
        historyRead = undefined
        historyChanges = undefined
      })
      historyRead = task
      return task
    }

    function scheduleReconciliation(delay = 0) {
      clearTimeout(reconnectTimer)
      if (sdk.signal.aborted || sdk.connection() === "reconnecting") return
      if (reconnecting) {
        reconcileAgain = true
        return
      }
      reconnectTimer = setTimeout(() => void reconcileActive(), delay)
    }

    async function reconcileActive() {
      const view = active
      if (!view) {
        setReconciliation("current")
        return
      }
      const generation = sdk.generation()
      const revision = connectionRevision
      const valid = () => !sdk.signal.aborted && generation === sdk.generation() && revision === connectionRevision
      reconnecting = true
      setReconciliation("syncing")
      const started = Date.now()
      const history = await Promise.allSettled([result.session.sync(view.sessionID)])
      const targets = [...new Set([view.sessionID, ...view.pending()])].filter((id) => !deletedSessions.has(id))
      const pending = valid() && active === view && !deletedSessions.has(view.sessionID)
        ? await Promise.allSettled([refreshPending(targets), result.load.sessionStatus(true)])
        : []
      const results = [...history, ...pending]
      reconnecting = false
      const failed = results.some((outcome) => outcome.status === "rejected")
      if (valid() && active === view) {
        setReconciliation(failed ? "stale" : "current")
        console.debug("TUI session reconciled", { sessionID: view.sessionID, elapsed: Date.now() - started, failed })
      }
      if (reconcileAgain || (valid() && active !== view)) {
        reconcileAgain = false
        scheduleReconciliation()
      } else if (valid() && failed) scheduleReconciliation(3000)
    }

    function resetConnectionReads() {
      connectionRevision++
      fullSyncedSessions.clear()
      syncingSessions.clear()
      hydratingSessions.clear()
      tailCursors.clear()
      tailNeedsRefresh.clear()
      historyPages = []
      olderCursor = undefined
      cancelHistoryRead()
      setReconciliation("syncing")
      scheduleReconciliation()
      void bootstrap({ fatal: false }).catch(() => undefined)
    }

    onCleanup(() => {
      clearTimeout(reconnectTimer)
      unsubscribe()
    })

    return result
  },
})
