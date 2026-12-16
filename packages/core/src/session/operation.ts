export * as SessionOperationStore from "./operation"

import { and, eq, ne } from "drizzle-orm"
import { DateTime, Effect } from "effect"
import { SessionOperation } from "@opencode-ai/schema/session-operation"
import type { Database } from "../database/database"
import type { SessionMessage } from "./message"
import { SessionOperationTable } from "./sql"
import type { SessionSchema } from "./schema"

type DatabaseService = Database.Interface["db"]

/**
 * Identity of the process that admits the operations it records.
 *
 * A record whose owner is another process belongs to an authority this
 * process does not hold, and the recovery marks it interrupted.
 */
export const processID = crypto.randomUUID()

const decode = (row: typeof SessionOperationTable.$inferSelect): SessionOperation.Record => ({
  sessionID: row.session_id,
  operationID: row.id,
  kind: row.kind,
  state: row.state,
  ...(row.cause !== null ? { cause: row.cause } : {}),
  ...(row.message_id !== null ? { messageID: row.message_id } : {}),
  time: {
    created: DateTime.makeUnsafe(row.time_created),
    updated: DateTime.makeUnsafe(row.time_updated),
    ...(row.time_completed !== null ? { completed: DateTime.makeUnsafe(row.time_completed) } : {}),
  },
})

/** The outcome of reserving one operation identity. */
export type Reservation =
  | { readonly type: "reserved" }
  | { readonly type: "existing"; readonly record: SessionOperation.Record | undefined }

/**
 * Reserves one operation identity under the session.
 *
 * The insert is the reservation: the identity belongs to the first request
 * that claims it, and a repeated request observes the original record
 * instead of admitting a second execution.
 */
export const reserve = Effect.fnUntraced(function* (
  db: DatabaseService,
  input: { readonly sessionID: SessionSchema.ID; readonly operation: SessionOperation.Admission },
) {
  const now = Date.now()
  const inserted = yield* db
    .insert(SessionOperationTable)
    .values({
      id: input.operation.id,
      session_id: input.sessionID,
      kind: "compact",
      state: "running",
      params: JSON.stringify(input.operation.params),
      authority: input.operation.authority,
      owner: input.operation.owner,
      time_created: now,
      time_updated: now,
    })
    .onConflictDoNothing()
    .returning({ id: SessionOperationTable.id })
    .get()
    .pipe(Effect.orDie)
  if (inserted) return { type: "reserved" } as const
  return { type: "existing", record: yield* readByID(db, input.operation.id) } as const
})

/** Reads the receipt of one operation owned by the session. */
export const read = Effect.fnUntraced(function* (
  db: DatabaseService,
  input: { readonly sessionID: SessionSchema.ID; readonly operationID: SessionOperation.ID },
) {
  const row = yield* db
    .select()
    .from(SessionOperationTable)
    .where(
      and(
        eq(SessionOperationTable.id, input.operationID),
        eq(SessionOperationTable.session_id, input.sessionID),
      ),
    )
    .get()
    .pipe(Effect.orDie)
  return row ? decode(row) : undefined
})

/** Reads the receipt of one operation identity, whoever owns the session. */
export const readByID = Effect.fnUntraced(function* (
  db: DatabaseService,
  operationID: SessionOperation.ID,
) {
  const row = yield* db
    .select()
    .from(SessionOperationTable)
    .where(eq(SessionOperationTable.id, operationID))
    .get()
    .pipe(Effect.orDie)
  return row ? decode(row) : undefined
})

/** The canonical request parameters of one operation. */
export const params = (value: SessionOperation.Params) => JSON.stringify(value)

/** Reads the canonical request parameters of one operation identity. */
export const readParams = Effect.fnUntraced(function* (
  db: DatabaseService,
  operationID: SessionOperation.ID,
) {
  const row = yield* db
    .select({ params: SessionOperationTable.params })
    .from(SessionOperationTable)
    .where(eq(SessionOperationTable.id, operationID))
    .get()
    .pipe(Effect.orDie)
  return row?.params
})

/** Reads the ownership token of the drain that runs one operation. */
export const readDrain = Effect.fnUntraced(function* (
  db: DatabaseService,
  input: { readonly sessionID: SessionSchema.ID; readonly operationID: SessionOperation.ID },
) {
  const row = yield* db
    .select({ drain: SessionOperationTable.drain })
    .from(SessionOperationTable)
    .where(
      and(
        eq(SessionOperationTable.id, input.operationID),
        eq(SessionOperationTable.session_id, input.sessionID),
      ),
    )
    .get()
    .pipe(Effect.orDie)
  return row?.drain ?? undefined
})

/**
 * Records the completion of one operation.
 *
 * The write is an upsert, so a replay of the terminal event rebuilds the
 * receipt even when the reservation was never observed.
 */
export const complete = Effect.fnUntraced(function* (
  db: DatabaseService,
  input: {
    readonly sessionID: SessionSchema.ID
    readonly operation: SessionOperation.Admission
    readonly messageID: SessionMessage.ID
    readonly time: number
  },
) {
  yield* db
    .insert(SessionOperationTable)
    .values({
      id: input.operation.id,
      session_id: input.sessionID,
      kind: "compact",
      state: "completed",
      cause: null,
      message_id: input.messageID,
      params: params(input.operation.params),
      authority: input.operation.authority,
      owner: input.operation.owner,
      time_created: input.time,
      time_updated: input.time,
      time_completed: input.time,
    })
    .onConflictDoUpdate({
      target: SessionOperationTable.id,
      set: {
        state: "completed",
        cause: null,
        message_id: input.messageID,
        time_updated: input.time,
        time_completed: input.time,
      },
    })
    .run()
    .pipe(Effect.orDie, Effect.asVoid)
})

/** Records a refused operation with its typed cause. */
export const fail = Effect.fnUntraced(function* (
  db: DatabaseService,
  input: {
    readonly sessionID: SessionSchema.ID
    readonly operation: SessionOperation.Admission
    readonly cause: SessionOperation.Cause
    readonly time: number
  },
) {
  yield* db
    .insert(SessionOperationTable)
    .values({
      id: input.operation.id,
      session_id: input.sessionID,
      kind: "compact",
      state: "failed",
      cause: input.cause,
      message_id: null,
      params: params(input.operation.params),
      authority: input.operation.authority,
      owner: input.operation.owner,
      time_created: input.time,
      time_updated: input.time,
      time_completed: input.time,
    })
    .onConflictDoUpdate({
      target: SessionOperationTable.id,
      set: {
        state: "failed",
        cause: input.cause,
        time_updated: input.time,
        time_completed: input.time,
      },
    })
    .run()
    .pipe(Effect.orDie, Effect.asVoid)
})

/** Records an operation interrupted before the commit. */
export const cancel = Effect.fnUntraced(function* (
  db: DatabaseService,
  input: {
    readonly sessionID: SessionSchema.ID
    readonly operation: SessionOperation.Admission
    readonly time: number
  },
) {
  yield* db
    .insert(SessionOperationTable)
    .values({
      id: input.operation.id,
      session_id: input.sessionID,
      kind: "compact",
      state: "cancelled",
      cause: "canceled",
      message_id: null,
      params: params(input.operation.params),
      authority: input.operation.authority,
      owner: input.operation.owner,
      time_created: input.time,
      time_updated: input.time,
      time_completed: input.time,
    })
    .onConflictDoUpdate({
      target: SessionOperationTable.id,
      set: {
        state: "cancelled",
        cause: "canceled",
        time_updated: input.time,
        time_completed: input.time,
      },
    })
    .run()
    .pipe(Effect.orDie, Effect.asVoid)
})

/** Binds the ownership token of the drain that runs the operation. */
export const attachDrain = Effect.fnUntraced(function* (
  db: DatabaseService,
  input: {
    readonly sessionID: SessionSchema.ID
    readonly operationID: SessionOperation.ID
    readonly drain: string
  },
) {
  yield* db
    .update(SessionOperationTable)
    .set({ drain: input.drain, time_updated: Date.now() })
    .where(
      and(
        eq(SessionOperationTable.id, input.operationID),
        eq(SessionOperationTable.session_id, input.sessionID),
      ),
    )
    .run()
    .pipe(Effect.orDie, Effect.asVoid)
})

/**
 * The live progress of one running operation.
 *
 * The progress lives in the memory of the authority while the run is alive
 * and it never reaches the database. A delta of the provider is transient,
 * and writing it would turn every update of the provider into a disk write.
 */
export type Progress = {
  /** The revision of the last update the authority published. */
  readonly revision: number
  /** The number of characters the authority published so far. */
  readonly offset: number
  /** The text the authority published so far. */
  readonly text: string
}

const live = new Map<string, Progress>()

/** Records the live progress of one running operation. */
export const track = (operationID: string, progress: Progress) => {
  live.set(operationID, progress)
}

/** Reads the live progress of one running operation. */
export const readLive = (operationID: string) => live.get(operationID)

/** Drops the live progress of one operation. */
export const release = (operationID: string) => {
  live.delete(operationID)
}

/**
 * Marks the running records of other owners as interrupted.
 *
 * The recovery runs once the session has an exclusive owner, so a record
 * left running by a process that disappeared becomes terminal without a new
 * provider call.
 */
export const interruptOrphans = Effect.fnUntraced(function* (
  db: DatabaseService,
  input: {
    readonly sessionID: SessionSchema.ID
    readonly operationID: SessionOperation.ID
    readonly time: number
  },
) {
  yield* db
    .update(SessionOperationTable)
    .set({ state: "cancelled", cause: "canceled", time_updated: input.time, time_completed: input.time })
    .where(
      and(
        eq(SessionOperationTable.session_id, input.sessionID),
        eq(SessionOperationTable.state, "running"),
        ne(SessionOperationTable.id, input.operationID),
      ),
    )
    .run()
    .pipe(Effect.orDie, Effect.asVoid)
})
