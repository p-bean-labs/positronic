export * as SessionOperation from "./session-operation"

import { Schema } from "effect"
import { DateTimeUtcFromMillis, optional, statics } from "./schema"
import { SessionID } from "./session-id"
import { SessionMessage } from "./session-message"
import { ascending } from "./identifier"

/**
 * Durable identity of one operator intent.
 *
 * The identity is not the coordinator ownership token and not the boundary
 * message ID. The token belongs to one process drain and disappears with it;
 * the message ID identifies the published boundary. This identity survives
 * the request, the process and the transport, so a client can ask for the
 * result of the intent it sent.
 */
export const ID = Schema.String.check(Schema.isStartsWith("op_")).pipe(
  Schema.brand("SessionOperation.ID"),
  statics((schema) => ({ create: () => schema.make("op_" + ascending()) })),
)
export type ID = typeof ID.Type

/** The lifecycle of one recorded operation. */
export const State = Schema.Literals(["running", "completed", "failed", "cancelled"])
export type State = typeof State.Type

/**
 * Why an operation did not complete.
 *
 * The cause is typed and never carries the raw provider text, so the record
 * can be stored and read without leaking the provider answer.
 */
export const Cause = Schema.Literals([
  "busy",
  "empty",
  "unavailable",
  "ambiguous",
  "delegated",
  "failed",
  "canceled",
  "lost",
  "invalid",
])
export type Cause = typeof Cause.Type

/** Optional diagnosis of a compaction refusal. */
export const FailureDetail = Schema.Literals([
  "truncated",
  "incomplete",
  "content-filter",
  "tool-calls",
  "unusable-summary",
  "insufficient-budget",
])
export type FailureDetail = typeof FailureDetail.Type

/** The session scope and the authority that owned the session when the operation was admitted. */
export const Authority = Schema.Struct({
  directory: Schema.String,
  workspaceID: Schema.optional(Schema.String),
  selection: Schema.Literals(["global", "project"]),
  projectKey: Schema.optional(Schema.String),
})
export type Authority = typeof Authority.Type

/** The request parameters that make a repeated request the same request. */
export const Params = Schema.Struct({
  reason: Schema.Literals(["manual", "auto"]),
  model: Schema.optional(Schema.String),
})
export type Params = typeof Params.Type

/**
 * The admission of one operation.
 *
 * The durable events carry it, so a replay can rebuild the receipt of an
 * operation whose reservation was never observed by the replaying process.
 */
export const Admission = Schema.Struct({
  id: ID,
  params: Params,
  authority: Authority,
  /** The process that admitted the operation. */
  owner: Schema.String,
})
export type Admission = typeof Admission.Type

/**
 * The progress of one running operation.
 *
 * The progress is transient. It lives in the memory of the authority while
 * the run is alive and it never reaches the database, because a delta of
 * the provider is not a record. The revision numbers the updates of one
 * operation and the offset counts the characters the authority published, so
 * a client ignores a duplicate and notices a gap.
 */
export const Progress = Schema.Struct({
  /** The revision of the last update the authority published. */
  revision: Schema.Finite,
  /** The number of characters the authority published so far. */
  offset: Schema.Finite,
  /** The text the authority published so far. */
  text: Schema.String,
})
export type Progress = typeof Progress.Type

/** The minimal receipt of one recorded operation. */
export const Record = Schema.Struct({
  sessionID: SessionID,
  operationID: ID,
  kind: Schema.Literal("compact"),
  state: State,
  cause: Cause.pipe(optional),
  detail: FailureDetail.pipe(optional),
  /** The boundary message published by a completed operation. */
  messageID: SessionMessage.ID.pipe(optional),
  /** The live progress of a running operation, when the authority still holds the run. */
  progress: Progress.pipe(optional),
  /** Transient terminal draft; present only for a truncated operation while retained. */
  draft: Schema.Struct({ text: Schema.String, excerpt: Schema.Boolean }).pipe(optional),
  time: Schema.Struct({
    created: DateTimeUtcFromMillis,
    updated: DateTimeUtcFromMillis,
    completed: DateTimeUtcFromMillis.pipe(optional),
  }),
})
export type Record = typeof Record.Type
