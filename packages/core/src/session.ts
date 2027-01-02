export * as SessionV2 from "./session"
export * from "./session/schema"

import { Cause, DateTime, Effect, Layer, Schema, Context, Stream, Ref } from "effect"
import { ListAnchor } from "@opencode-ai/schema/session"
import { and, asc, desc, eq, gt, isNull, lt, or, sql, type SQL } from "drizzle-orm"
import { ProjectV2 } from "./project"
import { WorkspaceV2 } from "./workspace"
import { ModelV2 } from "./model"
import { Location } from "./location"
import { SessionMessage } from "./session/message"
import { Prompt } from "./session/prompt"
import { PromptInput } from "@opencode-ai/schema/prompt-input"
import { EventV2 } from "./event"
import { Database } from "./database/database"
import { SessionProjector } from "./session/projector"
import { SessionDelegationTable, SessionInputTable, SessionMessageTable, SessionPlacementReceiptTable, SessionTable } from "./session/sql"
import { SessionSchema } from "./session/schema"
import { AbsolutePath, PositiveInt, RelativePath } from "./schema"
import { AgentV2 } from "./agent"
import { SessionV1 } from "./v1/session"
import { InstallationVersion } from "./installation/version"
import { Slug } from "./util/slug"
import { ProjectTable } from "./project/sql"
import path from "path"
import { fromRow, listColumns } from "./session/info"
import type { ManualOutcome } from "./session/compaction"
import { SessionRunner } from "./session/runner/index"
import { SessionStore } from "./session/store"
import { SessionExecution } from "./session/execution"
import { makeGlobalNode } from "./effect/app-node"
import { LocationServiceMap } from "./location-service-map"
import { MessageDecodeError } from "./session/error"
import { SessionEvent } from "./session/event"
import { SessionOperation } from "@opencode-ai/schema/session-operation"
import { SessionOperationStore } from "./session/operation"
import { CompactionDraft } from "./session/compaction-draft"
import { SessionInput } from "./session/input"
import { SessionAdmission } from "./session/admission"
import { SessionPlacementGuard } from "./session/placement-guard"
import { Snapshot } from "./snapshot"
import { SessionRevert } from "./session/revert"

import { Revert } from "@opencode-ai/schema/revert"
import { FSUtil } from "./fs-util"
import { SessionDurable } from "@opencode-ai/schema/durable-event-manifest"
import { EventTable } from "./event/sql"

export const RevertState = Revert.State
export type RevertState = Revert.State

// get project -> project.locations
//
// get all sessions
//

// - by project
//   - by subpath
// - by workspace (home is special)

export { ListAnchor }

const ListInputBase = {
  workspaceID: WorkspaceV2.ID.pipe(Schema.optional),
  search: Schema.String.pipe(Schema.optional),
  limit: PositiveInt.pipe(Schema.optional),
  order: Schema.Literals(["asc", "desc"]).pipe(Schema.optional),
  anchor: ListAnchor.pipe(Schema.optional),
}

const ListDirectoryInput = Schema.Struct({
  ...ListInputBase,
  directory: AbsolutePath,
})

const ListProjectInput = Schema.Struct({
  ...ListInputBase,
  project: ProjectV2.ID,
  subpath: RelativePath.pipe(Schema.optional),
})

const ListAllInput = Schema.Struct(ListInputBase)

export const ListInput = Schema.Union([ListDirectoryInput, ListProjectInput, ListAllInput])
export type ListInput = typeof ListInput.Type

type CreateInput = {
  id?: SessionSchema.ID
  exact?: boolean
  parentID?: SessionSchema.ID
  agent?: AgentV2.ID
  model?: ModelV2.Ref
  location: Location.Ref
}

type CompactInput = {
  sessionID: SessionSchema.ID
  prompt?: Prompt
  /** The durable identity of the operator intent. The server creates one when the client omits it. */
  operationID?: SessionOperation.ID
}

export class NotFoundError extends Schema.TaggedErrorClass<NotFoundError>()("Session.NotFoundError", {
  sessionID: SessionSchema.ID,
}) {}

export class OperationUnavailableError extends Schema.TaggedErrorClass<OperationUnavailableError>()(
  "Session.OperationUnavailableError",
  {
    operation: Schema.Literals(["move", "shell", "skill", "switchAgent", "compact", "wait"]),
  },
) {}

export { ContextSnapshotDecodeError, MessageDecodeError } from "./session/error"

export class PromptConflictError extends Schema.TaggedErrorClass<PromptConflictError>()("Session.PromptConflictError", {
  sessionID: SessionSchema.ID,
  messageID: SessionMessage.ID,
}) {}
export class CreateConflictError extends Schema.TaggedErrorClass<CreateConflictError>()("Session.CreateConflictError", {
  sessionID: SessionSchema.ID,
}) {}
export class PlacementBusyError extends Schema.TaggedErrorClass<PlacementBusyError>()("Session.PlacementBusyError", {
  sessionID: SessionSchema.ID,
}) {}
export class PlacementConflictError extends Schema.TaggedErrorClass<PlacementConflictError>()("Session.PlacementConflictError", {
  sessionID: SessionSchema.ID,
  requestID: Schema.String,
}) {}
export class PlacementRevertError extends Schema.TaggedErrorClass<PlacementRevertError>()("Session.PlacementRevertError", {
  sessionID: SessionSchema.ID,
}) {}

export class CompactRejectedError extends Schema.TaggedErrorClass<CompactRejectedError>()("Session.CompactRejectedError", {
  sessionID: SessionSchema.ID,
  reason: Schema.Literals([
    "busy",
    "empty",
    "unavailable",
    "ambiguous",
    "delegated",
    "failed",
    "canceled",
    "lost",
    "invalid",
    "running",
    "conflict",
  ]),
  detail: Schema.optional(SessionOperation.FailureDetail),
}) {}

export type PlacementState = {
  readonly selection: "global" | "project"
  readonly projectKey?: string
  readonly revision: number
  readonly projectID: ProjectV2.ID
  readonly location: Location.Ref
  readonly subpath?: RelativePath
}
type PlacementTarget = Omit<PlacementState, "revision">
export const MessageNotFoundError = SessionRevert.MessageNotFoundError
export type MessageNotFoundError = SessionRevert.MessageNotFoundError

export type Error = NotFoundError | MessageDecodeError | OperationUnavailableError | PromptConflictError | SessionAdmission.Closed

export interface Interface {
  readonly list: (input?: ListInput) => Effect.Effect<SessionSchema.Info[]>
  readonly create: (input: CreateInput) => Effect.Effect<SessionSchema.Info, CreateConflictError>
  readonly get: (sessionID: SessionSchema.ID) => Effect.Effect<SessionSchema.Info, NotFoundError>
  readonly messages: (input: {
    sessionID: SessionSchema.ID
    limit?: number
    order?: "asc" | "desc"
    cursor?: {
      id: SessionMessage.ID
      direction: "previous" | "next"
    }
  }) => Effect.Effect<SessionMessage.Message[], NotFoundError | MessageDecodeError>
  readonly message: (input: {
    sessionID: SessionSchema.ID
    messageID: SessionMessage.ID
  }) => Effect.Effect<SessionMessage.Message | undefined>
  readonly context: (
    sessionID: SessionSchema.ID,
  ) => Effect.Effect<SessionMessage.Message[], NotFoundError | MessageDecodeError>
  readonly placement: (sessionID: SessionSchema.ID) => Effect.Effect<PlacementState | undefined, NotFoundError>
  readonly placementReceipt: (input: {
    sessionID: SessionSchema.ID
    requestID: string
  }) => Effect.Effect<{ readonly requestID: string; readonly revision: number; readonly state: PlacementState } | undefined, NotFoundError>
  readonly transitionPlacement: (input: {
    sessionID: SessionSchema.ID
    requestID: string
    expectedRevision: number
    target: PlacementTarget
  }) => Effect.Effect<PlacementState, NotFoundError | PlacementBusyError | PlacementConflictError>
  readonly events: (input: {
    sessionID: SessionSchema.ID
    after?: number
  }) => Stream.Stream<SessionEvent.DurableEvent, NotFoundError>
  readonly history: (input: {
    sessionID: SessionSchema.ID
    after?: number
    limit: number
  }) => Effect.Effect<{ events: ReadonlyArray<SessionEvent.DurableEvent>; hasMore: boolean }, NotFoundError>
  readonly switchAgent: (input: { sessionID: SessionSchema.ID; agent: string }) => Effect.Effect<void, NotFoundError>
  readonly switchModel: (input: {
    sessionID: SessionSchema.ID
    model: ModelV2.Ref
  }) => Effect.Effect<void, NotFoundError>
  readonly prompt: (input: {
    id?: SessionMessage.ID
    sessionID: SessionSchema.ID
    prompt: PromptInput.Prompt
    delivery?: SessionInput.Delivery
    origin?: SessionInput.Origin
    resume?: boolean
  }) => Effect.Effect<SessionInput.Admitted, NotFoundError | PromptConflictError | SessionAdmission.Closed>
  readonly input: (messageID: SessionMessage.ID) => Effect.Effect<SessionInput.Admitted | undefined>
  readonly shell: (input: {
    id?: EventV2.ID
    sessionID: SessionSchema.ID
    command: string
    resume?: boolean
  }) => Effect.Effect<void, OperationUnavailableError>
  readonly skill: (input: {
    id?: EventV2.ID
    sessionID: SessionSchema.ID
    skill: string
    resume?: boolean
  }) => Effect.Effect<void, OperationUnavailableError>
  readonly compact: (
    input: CompactInput,
  ) => Effect.Effect<void, NotFoundError | OperationUnavailableError | CompactRejectedError>
  readonly operation: (input: {
    sessionID: SessionSchema.ID
    operationID: SessionOperation.ID
  }) => Effect.Effect<SessionOperation.Record | undefined, NotFoundError>
  readonly wait: (id: SessionSchema.ID) => Effect.Effect<void, NotFoundError | OperationUnavailableError>
  readonly active: Effect.Effect<ReadonlySet<SessionSchema.ID>>
  readonly resume: (sessionID: SessionSchema.ID) => Effect.Effect<void, NotFoundError | SessionRunner.RunError>
  readonly operations: Effect.Effect<ReadonlyMap<SessionSchema.ID, string | undefined>>
  readonly interrupt: (sessionID: SessionSchema.ID, operationID?: string) => Effect.Effect<void>
  readonly revert: {
    readonly stage: (input: {
      sessionID: SessionSchema.ID
      messageID: SessionMessage.ID
      files?: boolean
    }) => Effect.Effect<Revert.State, NotFoundError | MessageNotFoundError | Snapshot.Error | PlacementRevertError | PlacementBusyError>
    readonly clear: (sessionID: SessionSchema.ID) => Effect.Effect<void, NotFoundError | Snapshot.Error | PlacementRevertError | PlacementBusyError>
    readonly commit: (sessionID: SessionSchema.ID) => Effect.Effect<void, NotFoundError>
  }
}

export class Service extends Context.Service<Service, Interface>()("@opencode/v2/Session") {}

function titleContains(search: string) {
  const pattern = `%${search.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`
  return sql`${SessionTable.title} LIKE ${pattern} ESCAPE '\\'`
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const database = yield* Database.Service
    const db = database.db
    const events = yield* EventV2.Service
    const projects = yield* ProjectV2.Service
    const execution = yield* SessionExecution.Service
    const admission = yield* SessionAdmission.Service
    const placementGuard = yield* SessionPlacementGuard.Service
    const store = yield* SessionStore.Service
    const locations = yield* LocationServiceMap.Service
    const decodeMessage = Schema.decodeUnknownEffect(SessionMessage.Message)
    const isDurableSessionEvent = Schema.is(SessionEvent.Durable)
    const decode = (row: typeof SessionMessageTable.$inferSelect) =>
      decodeMessage({ ...row.data, id: row.id, type: row.type }).pipe(
        Effect.mapError(
          () =>
            new MessageDecodeError({
              sessionID: SessionSchema.ID.make(row.session_id),
              messageID: SessionMessage.ID.make(row.id),
            }),
        ),
      )

    const boundChild = (sessionID: SessionSchema.ID) =>
      db
        .select()
        .from(SessionDelegationTable)
        .where(eq(SessionDelegationTable.child_session_id, sessionID))
        .get()
        .pipe(Effect.orDie)

    const result = Service.of({
      create: Effect.fn("V2Session.create")(function* (input) {
        const sessionID = input.id ?? SessionSchema.ID.create()
        const adopt = Effect.fn(function* (session: SessionSchema.Info) {
          if (!input.exact) return session
          const created = yield* db.select().from(EventTable).where(and(
            eq(EventTable.aggregate_id, sessionID),
            eq(EventTable.type, EventV2.versionedType(SessionV1.Event.Created.type, 1)),
          )).get().pipe(Effect.orDie)
          const decoded = Schema.decodeUnknownOption(SessionV1.Event.Created.data)(created?.data)
          if (decoded._tag === "None") return yield* new CreateConflictError({ sessionID })
          const info = decoded.value.info
          if (info.directory !== input.location.directory || info.workspaceID !== input.location.workspaceID ||
            info.agent !== input.agent || info.model?.id !== input.model?.id ||
            info.model?.providerID !== input.model?.providerID || info.model?.variant !== input.model?.variant)
            return yield* new CreateConflictError({ sessionID })
          return session
        })
        const recorded = yield* store.get(sessionID)
        if (recorded) return yield* adopt(recorded)
        const project = yield* projects.resolve(input.location.directory)
        yield* db
          .insert(ProjectTable)
          .values({ id: project.id, worktree: project.directory, vcs: project.vcs?.type, sandboxes: [] })
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie)
        const now = Date.now()
        const info = SessionV1.SessionInfo.make({
          id: sessionID,
          slug: Slug.create(),
          version: InstallationVersion,
          projectID: project.id,
          directory: input.location.directory,
          path: path.relative(project.directory, input.location.directory).replaceAll("\\", "/"),
          workspaceID: input.location.workspaceID ? WorkspaceV2.ID.make(input.location.workspaceID) : undefined,
          parentID: input.parentID,
          title: `New session - ${new Date(now).toISOString()}`,
          agent: input.agent,
          model: input.model
            ? {
                id: ModelV2.ID.make(input.model.id),
                providerID: input.model.providerID,
                variant: input.model.variant,
              }
            : undefined,
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: now, updated: now },
        })
        const projected = yield* events
          .publish(SessionV1.Event.Created, { sessionID, info }, { location: input.location })
          .pipe(
            Effect.as({ type: "created" } as const),
            Effect.catchDefect((defect) => {
              if (!(defect instanceof SessionProjector.SessionAlreadyProjected)) {
                return Effect.die(defect)
              }
              // Concurrent creation lost the projection race. The existing Session identity wins.
              return store
                .get(sessionID)
                .pipe(
                  Effect.flatMap((session) =>
                    session ? Effect.succeed({ type: "existing", session } as const) : Effect.die(defect),
                  ),
                )
            }),
          )
        if (projected.type === "existing") return yield* adopt(projected.session)
        // TODO: Restore recorded sessions onto replacement synchronized workspaces in a future API slice.
        return yield* result.get(sessionID).pipe(Effect.orDie)
      }),
      get: Effect.fn("V2Session.get")(function* (sessionID) {
        const session = yield* store.get(sessionID)
        if (!session) return yield* new NotFoundError({ sessionID })
        return session
      }),
      list: Effect.fn("V2Session.list")(function* (input = {}) {
        const direction = input.anchor?.direction ?? "next"
        const requestedOrder = input.order ?? "desc"
        const order = direction === "previous" ? (requestedOrder === "asc" ? "desc" : "asc") : requestedOrder
        const sortColumn = SessionTable.time_created
        const conditions: SQL[] = []
        if ("directory" in input) conditions.push(eq(SessionTable.directory, input.directory))
        if (input.workspaceID) conditions.push(eq(SessionTable.workspace_id, input.workspaceID))
        if ("project" in input) conditions.push(eq(SessionTable.project_id, input.project))
        if ("subpath" in input && input.subpath !== undefined) conditions.push(eq(SessionTable.path, input.subpath))
        if (input.search) conditions.push(titleContains(input.search))
        if (input.anchor) {
          conditions.push(
            order === "asc"
              ? or(
                  gt(sortColumn, input.anchor.time),
                  and(eq(sortColumn, input.anchor.time), gt(SessionTable.id, input.anchor.id)),
                )!
              : or(
                  lt(sortColumn, input.anchor.time),
                  and(eq(sortColumn, input.anchor.time), lt(SessionTable.id, input.anchor.id)),
                )!,
          )
        }
        const query = db
          .select(listColumns)
          .from(SessionTable)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(
            order === "asc" ? asc(sortColumn) : desc(sortColumn),
            order === "asc" ? asc(SessionTable.id) : desc(SessionTable.id),
          )
        const rows = yield* (input.limit === undefined ? query.all() : query.limit(input.limit).all()).pipe(
          Effect.orDie,
        )
        return (direction === "previous" ? rows.toReversed() : rows).map((row) => fromRow(row))
      }),
      messages: Effect.fn("V2Session.messages")(function* (input) {
        yield* result.get(input.sessionID)
        const direction = input.cursor?.direction ?? "next"
        const requestedOrder = input.order ?? "desc"
        const order = direction === "previous" ? (requestedOrder === "asc" ? "desc" : "asc") : requestedOrder
        const anchor = input.cursor
          ? yield* db
              .select({ seq: SessionMessageTable.seq })
              .from(SessionMessageTable)
              .where(
                and(eq(SessionMessageTable.session_id, input.sessionID), eq(SessionMessageTable.id, input.cursor.id)),
              )
              .get()
              .pipe(Effect.orDie)
          : undefined
        if (input.cursor && !anchor) return []
        const boundary = anchor
          ? order === "asc"
            ? gt(SessionMessageTable.seq, anchor.seq)
            : lt(SessionMessageTable.seq, anchor.seq)
          : undefined
        const where = boundary
          ? and(eq(SessionMessageTable.session_id, input.sessionID), boundary)
          : eq(SessionMessageTable.session_id, input.sessionID)
        const query = db
          .select()
          .from(SessionMessageTable)
          .where(where)
          .orderBy(order === "asc" ? asc(SessionMessageTable.seq) : desc(SessionMessageTable.seq))
        const rows = yield* (input.limit === undefined ? query.all() : query.limit(input.limit).all()).pipe(
          Effect.orDie,
        )
        return yield* Effect.forEach(direction === "previous" ? rows.toReversed() : rows, decode)
      }),
      message: Effect.fn("V2Session.message")(function* (input) {
        const stored = yield* store.message(input.messageID)
        return stored?.sessionID === input.sessionID ? stored.message : undefined
      }),
      context: Effect.fn("V2Session.context")(function* (sessionID) {
        yield* result.get(sessionID)
        return yield* store.context(sessionID)
      }),
      placement: Effect.fn("V2Session.placement")(function* (sessionID) {
        const session = yield* result.get(sessionID)
        const row = yield* db
          .select({ kind: SessionTable.placement_kind, key: SessionTable.placement_key, revision: SessionTable.placement_revision })
          .from(SessionTable)
          .where(eq(SessionTable.id, sessionID))
          .get()
          .pipe(Effect.orDie)
        if (!row?.kind) return undefined
        return {
          selection: row.kind,
          ...(row.key ? { projectKey: row.key } : {}),
          revision: row.revision,
          projectID: session.projectID,
          location: session.location,
          ...(session.subpath ? { subpath: session.subpath } : {}),
        }
      }),
      placementReceipt: Effect.fn("V2Session.placementReceipt")(function* (input) {
        yield* result.get(input.sessionID)
        const receipt = yield* db
          .select()
          .from(SessionPlacementReceiptTable)
          .where(and(eq(SessionPlacementReceiptTable.session_id, input.sessionID), eq(SessionPlacementReceiptTable.request_id, input.requestID)))
          .get()
          .pipe(Effect.orDie)
        if (!receipt) return undefined
        const state = yield* result.placement(input.sessionID)
        if (!state || state.revision !== receipt.revision) return undefined
        return { requestID: receipt.request_id, revision: receipt.revision, state }
      }),
      transitionPlacement: Effect.fn("V2Session.transitionPlacement")(function* (input) {
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
          return yield* new PlacementConflictError({ sessionID: input.sessionID, requestID: input.requestID })
        return yield* placementGuard.withLock(input.sessionID, Effect.gen(function* () {
          yield* result.get(input.sessionID)
          const receipt = yield* db
            .select()
            .from(SessionPlacementReceiptTable)
            .where(and(eq(SessionPlacementReceiptTable.session_id, input.sessionID), eq(SessionPlacementReceiptTable.request_id, input.requestID)))
            .get()
            .pipe(Effect.orDie)
          if (receipt) {
            if (receipt.selection !== input.target.selection || (receipt.project_key ?? undefined) !== input.target.projectKey)
              return yield* new PlacementConflictError({ sessionID: input.sessionID, requestID: input.requestID })
            const state = yield* result.placement(input.sessionID)
            if (!state) return yield* new PlacementConflictError({ sessionID: input.sessionID, requestID: input.requestID })
            return state
          }
          const current = yield* result.placement(input.sessionID)
          if (input.expectedRevision !== (current?.revision ?? 0))
            return yield* new PlacementConflictError({ sessionID: input.sessionID, requestID: input.requestID })
          if ((yield* execution.active).has(input.sessionID)) return yield* new PlacementBusyError({ sessionID: input.sessionID })
          const bound = yield* boundChild(input.sessionID)
          if (bound && bound.state !== "terminal") return yield* new PlacementBusyError({ sessionID: input.sessionID })
          const pending = yield* db
            .select({ id: SessionInputTable.id })
            .from(SessionInputTable)
            .where(and(eq(SessionInputTable.session_id, input.sessionID), isNull(SessionInputTable.promoted_seq)))
            .get()
            .pipe(Effect.orDie)
          if (pending) return yield* new PlacementBusyError({ sessionID: input.sessionID })
          yield* db
            .insert(ProjectTable)
            .values({ id: input.target.projectID, worktree: input.target.location.directory, sandboxes: [] })
            .onConflictDoNothing()
            .run()
            .pipe(Effect.orDie)
          const revision = input.expectedRevision + 1
          yield* events.publish(SessionEvent.PlacementChanged, {
            sessionID: input.sessionID,
            requestID: input.requestID,
            expectedRevision: input.expectedRevision,
            revision,
            selection: input.target.selection,
            projectKey: input.target.projectKey,
            projectID: input.target.projectID,
            location: input.target.location,
            subdirectory: input.target.subpath,
            timestamp: yield* DateTime.now,
          })
          return { ...input.target, revision }
        }))
      }),
      events: (input) =>
        Stream.unwrap(
          result
            .get(input.sessionID)
            .pipe(
              Effect.as(
                events.durable({
                  aggregateID: input.sessionID,
                  after: input.after,
                  types: Array.from(SessionDurable.definitions.keys()),
                }),
              ),
            ),
        ).pipe(Stream.filter((event): event is SessionEvent.DurableEvent => isDurableSessionEvent(event))),
      history: Effect.fn("V2Session.history")(function* (input) {
        yield* result.get(input.sessionID)
        return yield* EventV2.readAggregate(db, {
          ...input,
          aggregateID: input.sessionID,
          manifest: SessionDurable,
        })
      }),
      prompt: Effect.fn("V2Session.prompt")((input) =>
        placementGuard.withLock(input.sessionID, Effect.acquireUseRelease(
          admission.acquire(input.sessionID),
          () => Effect.uninterruptible(
          Effect.gen(function* () {
            yield* result.get(input.sessionID)
            const prompt = resolvePrompt(input.prompt)
            const messageID = input.id ?? SessionMessage.ID.create()
            // Goal continuation is admitted by the idle-boundary adapter, never by a public prompt.
            if (input.origin?.type === "goal") return yield* new PromptConflictError({ sessionID: input.sessionID, messageID })
            const bound = yield* db
              .select()
              .from(SessionDelegationTable)
              .where(eq(SessionDelegationTable.child_session_id, input.sessionID))
              .get()
              .pipe(Effect.orDie)
            const delegated =
              input.origin?.type === "delegation" && bound?.origin === "tool" && input.origin.delegationID === bound.id
            const scheduled =
              input.origin?.type === "schedule" &&
              bound?.origin === "schedule" &&
              input.origin.scheduleID === bound.schedule_id &&
              input.origin.runID === bound.run_id
            if (bound && ((!delegated && !scheduled) || bound.message_id !== messageID))
              return yield* new PromptConflictError({ sessionID: input.sessionID, messageID })
            if (input.origin?.type === "delegation" && !delegated)
              return yield* new PromptConflictError({ sessionID: input.sessionID, messageID })
            if (bound && (bound.cancel_requested_at !== null || bound.state === "terminal" || input.resume !== false))
              return yield* new PromptConflictError({ sessionID: input.sessionID, messageID })
            const delivery = input.delivery ?? "steer"
            const expected = { sessionID: input.sessionID, messageID, prompt, delivery, origin: input.origin }
            const admitted = yield* SessionInput.admit(db, events, {
              id: messageID,
              sessionID: input.sessionID,
              prompt,
              delivery,
              ...(input.origin ? { origin: input.origin } : {}),
            }).pipe(
              Effect.catchDefect((defect) =>
                defect instanceof SessionInput.LifecycleConflict
                  ? new PromptConflictError({ sessionID: input.sessionID, messageID })
                  : Effect.die(defect),
              ),
            )
            if (!SessionInput.equivalent(admitted, expected))
              return yield* new PromptConflictError({ sessionID: input.sessionID, messageID })
            if (input.resume !== false) yield* execution.wake(admitted.sessionID)
            return admitted
          }),
          ),
          (lease) => lease.release,
        )),
      ),
      input: Effect.fn("V2Session.input")((messageID) => SessionInput.find(db, messageID)),
      shell: Effect.fn("V2Session.shell")(function* () {
        return yield* new OperationUnavailableError({ operation: "shell" })
      }),
      skill: Effect.fn("V2Session.skill")(function* () {
        return yield* new OperationUnavailableError({ operation: "skill" })
      }),
      switchAgent: Effect.fn("V2Session.switchAgent")(function* (input) {
        yield* result.get(input.sessionID)
        const bound = yield* boundChild(input.sessionID)
        if (bound && bound.state !== "terminal") return
        yield* events.publish(SessionEvent.AgentSwitched, {
          sessionID: input.sessionID,
          messageID: SessionMessage.ID.create(),
          timestamp: yield* DateTime.now,
          agent: input.agent,
        })
      }),
      switchModel: Effect.fn("V2Session.switchModel")(function* (input) {
        const session = yield* result.get(input.sessionID)
        const bound = yield* boundChild(input.sessionID)
        if (bound && bound.state !== "terminal") return
        if (
          session.model?.providerID === input.model.providerID &&
          session.model.id === input.model.id &&
          (session.model.variant ?? "default") === (input.model.variant ?? "default")
        )
          return
        yield* events.publish(SessionEvent.ModelSwitched, {
          sessionID: input.sessionID,
          messageID: SessionMessage.ID.create(),
          timestamp: yield* DateTime.now,
          model: input.model,
        })
      }),
      compact: Effect.fn("V2Session.compact")(function* (input) {
        const session = yield* result.get(input.sessionID)
        const placement = yield* result.placement(input.sessionID)
        const admission: SessionOperation.Admission = {
          id: input.operationID ?? SessionOperation.ID.create(),
          params: { reason: "manual", ...(session.model ? { model: session.model.id } : {}) },
          authority: {
            directory: session.location.directory,
            ...(session.location.workspaceID ? { workspaceID: session.location.workspaceID } : {}),
            selection: placement?.selection ?? "global",
            ...(placement?.projectKey ? { projectKey: placement.projectKey } : {}),
          },
          owner: SessionOperationStore.processID,
        }
        // The reservation is the admission decision. A repeated request for the
        // same identity observes the original result instead of admitting a
        // second execution.
        const reservation = yield* SessionOperationStore.reserve(db, {
          sessionID: input.sessionID,
          operation: admission,
        })
        if (reservation.type === "existing") {
          const record = reservation.record
          if (!record || record.sessionID !== input.sessionID)
            return yield* new CompactRejectedError({ sessionID: input.sessionID, reason: "conflict" })
          const recorded = yield* SessionOperationStore.readParams(db, admission.id)
          if (recorded !== SessionOperationStore.params(admission.params))
            return yield* new CompactRejectedError({ sessionID: input.sessionID, reason: "conflict" })
          if (record.state === "running")
            return yield* new CompactRejectedError({ sessionID: input.sessionID, reason: "running" })
          if (record.state === "completed") return
          return yield* new CompactRejectedError({
            sessionID: input.sessionID,
            reason: record.cause ?? "failed",
            detail: record.detail,
          })
        }
        const refuse = Effect.fnUntraced(function* (cause: SessionOperation.Cause, detail?: SessionOperation.FailureDetail) {
          yield* events.publish(SessionEvent.Compaction.Failed, {
            sessionID: input.sessionID,
            timestamp: yield* DateTime.now,
            operation: admission,
            cause,
            detail,
          })
        })
        const interrupted = Effect.fnUntraced(function* () {
          yield* events.publish(SessionEvent.Compaction.Cancelled, {
            sessionID: input.sessionID,
            timestamp: yield* DateTime.now,
            operation: admission,
          })
        })
        const bound = yield* boundChild(input.sessionID)
        if (bound && bound.state !== "terminal") {
          yield* refuse("delegated")
          return yield* new CompactRejectedError({ sessionID: input.sessionID, reason: "delegated" })
        }
        if (!execution.claim) {
          // The receipt is the authority of the outcome, so a request that
          // cannot run records its refusal instead of leaving the record
          // running until the next admission of the session.
          yield* refuse("unavailable")
          return yield* new OperationUnavailableError({ operation: "compact" })
        }
        const claim = execution.claim
        return yield* Effect.acquireUseRelease(
          Effect.sync(() => CompactionDraft.cache.begin(input.sessionID, admission.id)),
          (handle) => Effect.gen(function* () {
            yield* result.get(input.sessionID)
            const ambient = yield* Effect.context()
            const outcome = yield* Ref.make<SessionOperation.Cause | ManualOutcome>("failed")
            const recorded = yield* Ref.make(false)
            const terminalPublished = yield* Ref.make(false)
            yield* claim(
                input.sessionID,
                Effect.gen(function* () {
                  const drain = execution.operations
                    ? (yield* execution.operations).get(input.sessionID)
                    : undefined
                  if (drain)
                    yield* SessionOperationStore.attachDrain(db, {
                      sessionID: input.sessionID,
                      operationID: admission.id,
                      drain,
                    })
                  // The session has an exclusive owner now. The attempts left
                  // running by an owner that disappeared become terminal without
                  // a new provider call.
                  yield* SessionOperationStore.interruptOrphans(db, {
                    sessionID: input.sessionID,
                    operationID: admission.id,
                    time: Date.now(),
                  })
                  const owns = execution.operations
                    ? execution.operations.pipe(Effect.map((operations) => operations.get(input.sessionID) === drain))
                    : Effect.succeed(true)
                  const runner = Context.getOption(ambient, SessionRunner.Service)
                  const located = SessionRunner.Service.use((service) =>
                    service.compact({ sessionID: input.sessionID, owns, operation: admission }),
                  ).pipe(Effect.provide(locations.get(session.location)))
                  // A runner already in the caller context can belong to another
                  // Location. Its mismatch is reported as an ambiguous window, and
                  // the session Location is the one the next turn would use.
                  const compacting =
                    runner._tag === "Some"
                      ? runner.value.compact({ sessionID: input.sessionID, owns, operation: admission }).pipe(
                          Effect.flatMap((outcome) => (outcome === "ambiguous" ? located : Effect.succeed(outcome))),
                        )
                      : located
                  const result = yield* Effect.uninterruptibleMask((restore) =>
                    restore(compacting).pipe(
                      Effect.catchCause((cause) =>
                        Cause.hasInterruptsOnly(cause)
                          ? Effect.succeed("canceled" as const)
                          : Effect.logWarning("manual compaction failed before publishing a boundary", cause).pipe(
                              Effect.annotateLogs({ sessionID: input.sessionID }),
                              Effect.as("ambiguous" as const),
                            ),
                      ),
                    ),
                  )
                  if (typeof result !== "string" && result.detail === "truncated") {
                    const published = yield* Effect.uninterruptible(Effect.gen(function* () {
                      if (!(yield* owns)) return false
                      const timestamp = yield* DateTime.now
                      CompactionDraft.cache.prepare(admission.id, handle, result.draft ?? "", Date.now())
                      yield* events.publish(SessionEvent.Compaction.Failed, {
                        sessionID: input.sessionID, timestamp, operation: admission, cause: result.cause, detail: result.detail,
                      })
                      CompactionDraft.cache.finish(admission.id, handle, true)
                      return true
                    }))
                    yield* Ref.set(outcome, published ? result : "lost")
                    yield* Ref.set(terminalPublished, published)
                  } else yield* Ref.set(outcome, result)
                  yield* Ref.set(recorded, true)
                }),
              )
              .pipe(
                Effect.catchTag("SessionRunCoordinator.BusyError", () => Ref.set(outcome, "busy")),
                Effect.catchCause((cause) =>
                  Ref.get(recorded).pipe(
                    Effect.flatMap((done) =>
                      done
                        ? Effect.void
                        : Ref.set(outcome, Cause.hasInterruptsOnly(cause) ? "canceled" : "failed"),
                    ),
                  ),
                ),
              )
            const terminal = yield* Ref.get(outcome)
            const reason = typeof terminal === "string" ? terminal : terminal.cause
            const detail = typeof terminal === "string" ? undefined : terminal.detail
            if (reason === "compacted") return
            // The request records the refusal. A transport that closed the handler
            // takes the request with it, and the receipt of that attempt is
            // marked interrupted by the recovery of the next admission.
            if (reason === "canceled") yield* interrupted().pipe(Effect.uninterruptible)
            else if (!(yield* Ref.get(terminalPublished))) yield* refuse(reason, detail).pipe(Effect.uninterruptible)
            return yield* new CompactRejectedError({ sessionID: input.sessionID, reason, detail })
          }),
          (handle) => Effect.sync(() => CompactionDraft.cache.finish(admission.id, handle, false)),
        )
      }),
      operation: Effect.fn("V2Session.operation")(function* (input) {
        yield* result.get(input.sessionID)
        const record = yield* SessionOperationStore.read(db, input)
        if (!record) return record
        if (record.state === "failed" && record.detail === "truncated") {
          const draft = CompactionDraft.cache.read(input.sessionID, input.operationID)
          return draft ? { ...record, draft } : record
        }
        if (record.state !== "running") return record
        // The progress of a running operation lives in the memory of the
        // authority, so a client that reconnects resumes the draft from the
        // result it can consult.
        const progress = SessionOperationStore.readLive(input.operationID)
        return progress ? { ...record, progress } : record
      }),
      wait: Effect.fn("V2Session.wait")(function* (sessionID) {
        yield* result.get(sessionID)
        return yield* new OperationUnavailableError({ operation: "wait" })
      }),
      active: execution.active,
      operations: execution.operations ?? execution.active.pipe(Effect.map((ids) => new Map([...ids].map((id) => [id, undefined])))),
      resume: Effect.fn("V2Session.resume")(function* (sessionID) {
        yield* result.get(sessionID)
        const bound = yield* boundChild(sessionID)
        if (bound && bound.state !== "terminal") return
        yield* execution.resume(sessionID)
      }),
      interrupt: Effect.fn("V2Session.interrupt")((sessionID, operationID) =>
        Effect.uninterruptible(Effect.gen(function* () {
          const bound = yield* boundChild(sessionID)
          if (bound && bound.cancel_requested_at === null && bound.state !== "terminal") return
          yield* execution.interrupt(sessionID, operationID)
        })),
      ),
      revert: {
        stage: Effect.fn("V2Session.revert.stage")((input) =>
          placementGuard.withLock(input.sessionID, Effect.gen(function* () {
            if ((yield* execution.active).has(input.sessionID)) return yield* new PlacementBusyError({ sessionID: input.sessionID })
            const session = yield* result.get(input.sessionID)
            const placement = yield* result.placement(input.sessionID)
            if (placement && input.files) return yield* new PlacementRevertError({ sessionID: input.sessionID })
            return yield* SessionRevert.stage({ session, messageID: input.messageID, files: input.files }).pipe(
              Effect.provideService(Database.Service, database),
              Effect.provideService(EventV2.Service, events),
              Effect.provide(locations.get(session.location)),
            )
          })),
        ),
        clear: Effect.fn("V2Session.revert.clear")((sessionID) =>
          placementGuard.withLock(sessionID, Effect.gen(function* () {
            if ((yield* execution.active).has(sessionID)) return yield* new PlacementBusyError({ sessionID })
            const session = yield* result.get(sessionID)
            const placement = yield* result.placement(sessionID)
            if (placement) return yield* new PlacementRevertError({ sessionID })
            yield* SessionRevert.clear(session).pipe(
              Effect.provideService(EventV2.Service, events),
              Effect.provide(locations.get(session.location)),
            )
          })),
        ),
        commit: Effect.fn("V2Session.revert.commit")(function* (sessionID) {
          const session = yield* result.get(sessionID)
          yield* SessionRevert.commit(session).pipe(Effect.provideService(EventV2.Service, events))
        }),
      },
    })

    return result
  }),
)

const resolvePrompt = (input: PromptInput.Prompt) =>
  Prompt.make({
    text: input.text,
    agents: input.agents,
    files: input.files?.map((file) => {
      const dataMime = file.uri.match(/^data:([^;,]+)[;,]/i)?.[1]
      const target = URL.canParse(file.uri) ? new URL(file.uri).pathname : (file.name ?? file.uri)
      return {
        ...file,
        mime: dataMime ?? (target.endsWith("/") ? "application/x-directory" : FSUtil.mimeType(target)),
      }
    }),
  })

export const node = makeGlobalNode({
  service: Service,
  layer: layer.pipe(Layer.orDie),
  deps: [
    Database.node,
    EventV2.node,
    ProjectV2.node,
    SessionExecution.node,
    SessionAdmission.node,
    SessionPlacementGuard.node,
    SessionStore.node,
    LocationServiceMap.node,
    SessionProjector.node,
  ],
})
