import { sql } from "drizzle-orm"
import { sqliteTable, text, integer, index, primaryKey, real, uniqueIndex } from "drizzle-orm/sqlite-core"
import * as DatabasePath from "../database/path"
import { ProjectTable } from "../project/sql"
import type { SessionMessage } from "./message"
import type { Prompt } from "./prompt"
import type { SessionInput } from "./input"
import type { Snapshot } from "../snapshot"
import { PermissionV1 } from "../v1/permission"
import { ProjectV2 } from "../project"
import type { SessionSchema } from "./schema"
import type { MessageID, PartID, SessionV1 } from "../v1/session"
import { WorkspaceV2 } from "../workspace"
import { Timestamps } from "../database/schema.sql"
import type { SystemContext } from "../system-context/index"
import { SessionOperation } from "@opencode-ai/schema/session-operation"
import { AgentV2 } from "../agent"
import type { Revert } from "@opencode-ai/schema/revert"

type SessionMessageData = Omit<(typeof SessionMessage.Message)["Encoded"], "type" | "id">
type V1MessageData = Omit<SessionV1.Info, "id" | "sessionID">
type V1PartData = Omit<SessionV1.Part, "id" | "sessionID" | "messageID">

export const SessionTable = sqliteTable(
  "session",
  {
    id: text().$type<SessionSchema.ID>().primaryKey(),
    project_id: text()
      .$type<ProjectV2.ID>()
      .notNull()
      .references(() => ProjectTable.id, { onDelete: "cascade" }),
    placement_kind: text().$type<"global" | "project">(),
    placement_key: text(),
    placement_revision: integer().notNull().default(0),
    workspace_id: text().$type<WorkspaceV2.ID>(),
    parent_id: text().$type<SessionSchema.ID>(),
    slug: text().notNull(),
    directory: DatabasePath.directoryColumn().notNull(),
    path: DatabasePath.pathColumn(),
    title: text().notNull(),
    version: text().notNull(),
    share_url: text(),
    summary_additions: integer(),
    summary_deletions: integer(),
    summary_files: integer(),
    summary_diffs: text({ mode: "json" }).$type<Snapshot.LegacyFileDiff[]>(),
    metadata: text({ mode: "json" }).$type<Record<string, unknown>>(),
    cost: real().notNull().default(0),
    tokens_input: integer().notNull().default(0),
    tokens_output: integer().notNull().default(0),
    tokens_reasoning: integer().notNull().default(0),
    tokens_cache_read: integer().notNull().default(0),
    tokens_cache_write: integer().notNull().default(0),
    revert: text({ mode: "json" }).$type<Revert.State>(),
    permission: text({ mode: "json" }).$type<PermissionV1.Ruleset>(),
    agent: text(),
    model: text({ mode: "json" }).$type<{
      id: string
      providerID: string
      variant?: string
    }>(),
    ...Timestamps,
    time_compacting: integer(),
    time_archived: integer(),
  },
  (table) => [
    index("session_project_idx").on(table.project_id),
    index("session_workspace_idx").on(table.workspace_id),
    index("session_parent_idx").on(table.parent_id),
  ],
)

export const SessionPlacementReceiptTable = sqliteTable(
  "session_placement_receipt",
  {
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    request_id: text().notNull(),
    selection: text().$type<"global" | "project">().notNull(),
    project_key: text(),
    revision: integer().notNull(),
    time_created: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.session_id, table.request_id] })],
)

export const MessageTable = sqliteTable(
  "message",
  {
    id: text().$type<MessageID>().primaryKey(),
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    ...Timestamps,
    data: text({ mode: "json" }).notNull().$type<V1MessageData>(),
  },
  (table) => [index("message_session_time_created_id_idx").on(table.session_id, table.time_created, table.id)],
)

export const PartTable = sqliteTable(
  "part",
  {
    id: text().$type<PartID>().primaryKey(),
    message_id: text()
      .$type<MessageID>()
      .notNull()
      .references(() => MessageTable.id, { onDelete: "cascade" }),
    session_id: text().$type<SessionSchema.ID>().notNull(),
    ...Timestamps,
    data: text({ mode: "json" }).notNull().$type<V1PartData>(),
  },
  (table) => [
    index("part_message_id_id_idx").on(table.message_id, table.id),
    index("part_session_idx").on(table.session_id),
  ],
)

export const TodoTable = sqliteTable(
  "todo",
  {
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    content: text().notNull(),
    status: text().notNull(),
    priority: text().notNull(),
    position: integer().notNull(),
    ...Timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.session_id, table.position] }),
    index("todo_session_idx").on(table.session_id),
  ],
)

export const SessionMessageTable = sqliteTable(
  "session_message",
  {
    id: text().$type<SessionMessage.ID>().primaryKey(),
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    type: text().$type<SessionMessage.Type>().notNull(),
    seq: integer().notNull(),
    ...Timestamps,
    data: text({ mode: "json" }).notNull().$type<SessionMessageData>(),
  },
  (table) => [
    uniqueIndex("session_message_session_seq_idx").on(table.session_id, table.seq),
    index("session_message_session_type_seq_idx").on(table.session_id, table.type, table.seq),
    index("session_message_session_time_created_id_idx").on(table.session_id, table.time_created, table.id),
    index("session_message_time_created_idx").on(table.time_created),
  ],
)

export const SessionInputTable = sqliteTable(
  "session_input",
  {
    id: text().$type<SessionMessage.ID>().primaryKey(),
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    prompt: text({ mode: "json" }).notNull().$type<Prompt>(),
    delivery: text().$type<SessionInput.Delivery>().notNull(),
    origin: text({ mode: "json" }).$type<SessionInput.Origin>(),
    disposition: text().$type<SessionInput.Disposition>(),
    admitted_seq: integer().notNull(),
    promoted_seq: integer(),
    time_created: integer()
      .notNull()
      .$default(() => Date.now()),
  },
  (table) => [
    index("session_input_session_pending_delivery_seq_idx").on(
      table.session_id,
      table.promoted_seq,
      table.delivery,
      table.admitted_seq,
    ),
    uniqueIndex("session_input_session_admitted_seq_idx").on(table.session_id, table.admitted_seq),
    uniqueIndex("session_input_session_promoted_seq_idx").on(table.session_id, table.promoted_seq),
  ],
)

export const SessionDelegationTable = sqliteTable(
  "session_delegation",
  {
    id: text().primaryKey(),
    origin: text().$type<"tool" | "schedule">().notNull(),
    parent_session_id: text().$type<SessionSchema.ID>().notNull(),
    assistant_message_id: text(),
    tool_call_id: text(),
    schedule_id: text(),
    run_id: text(),
    child_session_id: text().$type<SessionSchema.ID>().notNull(),
    message_id: text().notNull(),
    project_id: text().$type<ProjectV2.ID>().notNull(),
    directory: DatabasePath.directoryColumn().notNull(),
    workspace_id: text().$type<WorkspaceV2.ID>(),
    placement_kind: text().$type<"global" | "project">(),
    placement_key: text(),
    placement_revision: integer().notNull(),
    agent: text(),
    model: text({ mode: "json" }).$type<{ id: string; providerID: string; variant?: string }>(),
    mode: text().$type<"sync" | "background">().notNull(),
    deadline: integer().notNull(),
    payload_hash: text().notNull(),
    authority: text({ mode: "json" }).$type<{ action: string; resource: string; effect: "allow" | "deny" | "ask" }[]>(),
    state: text().$type<"registered" | "linked" | "admitted" | "started" | "terminal">().notNull(),
    outcome: text().$type<"success" | "failure" | "cancelled" | "uncertain">(),
    result_id: text(),
    result_reason: text(),
    result_output: text(),
    result_message_id: text(),
    cancel_requested_at: integer(),
    finished_at: integer(),
    delivered_at: integer(),
    time_created: integer().notNull(),
    time_updated: integer().notNull(),
  },
  (table) => [
    uniqueIndex("session_delegation_child_idx").on(table.child_session_id),
    uniqueIndex("session_delegation_message_idx").on(table.message_id),
    uniqueIndex("session_delegation_tool_idx")
      .on(table.parent_session_id, table.assistant_message_id, table.tool_call_id)
      .where(sql`${table.origin} = 'tool'`),
    uniqueIndex("session_delegation_schedule_idx")
      .on(table.schedule_id, table.run_id)
      .where(sql`${table.origin} = 'schedule'`),
    index("session_delegation_parent_idx").on(table.parent_session_id),
  ],
)

export const SessionOperationTable = sqliteTable(
  "session_operation",
  {
    id: text().$type<SessionOperation.ID>().primaryKey(),
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    kind: text().$type<"compact">().notNull(),
    state: text().$type<SessionOperation.State>().notNull(),
    cause: text().$type<SessionOperation.Cause>(),
    detail: text().$type<SessionOperation.FailureDetail>(),
    message_id: text().$type<SessionMessage.ID>(),
    /** Canonical request parameters. A repeated request with other parameters is a conflict. */
    params: text().notNull(),
    /** The session scope and the authority that owned the session when the operation was admitted. */
    authority: text({ mode: "json" }).notNull().$type<SessionOperation.Authority>(),
    /** The process that owns the operation. An owner that disappeared marks the record interrupted. */
    owner: text().notNull(),
    /** The ownership token of the drain that runs the operation. */
    drain: text(),
    time_created: integer().notNull(),
    time_updated: integer().notNull(),
    time_completed: integer(),
  },
  (table) => [
    index("session_operation_session_idx").on(table.session_id),
    index("session_operation_state_idx").on(table.state),
  ],
)

export const SessionContextEpochTable = sqliteTable("session_context_epoch", {
  session_id: text()
    .$type<SessionSchema.ID>()
    .primaryKey()
    .references(() => SessionTable.id, { onDelete: "cascade" }),
  baseline: text().notNull(),
  snapshot: text({ mode: "json" }).notNull().$type<SystemContext.Snapshot>(),
  baseline_seq: integer().notNull(),
})
