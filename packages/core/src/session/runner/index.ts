export * as SessionRunner from "./index"

import type { LLMError } from "@opencode-ai/llm"
import type { ManualOutcome } from "../compaction"
import { Context, Effect } from "effect"
import { SessionSchema } from "../schema"
import { SessionOperation } from "@opencode-ai/schema/session-operation"
import type { ContextSnapshotDecodeError, MessageDecodeError } from "../error"
import { SessionRunnerModel } from "./model"
import type { SystemContext } from "../../system-context/index"
import type { ToolOutputStore } from "../../tool-output-store"
import type { SessionAdmission } from "../admission"

export type RunError =
  | SessionAdmission.Closed
  | LLMError
  | SessionRunnerModel.Error
  | MessageDecodeError
  | ContextSnapshotDecodeError
  | SystemContext.InitializationBlocked
  | ToolOutputStore.Error

/** Runs one local continuation from already-recorded Session history. */
export interface Interface {
  /** Drains eligible durable work. Explicit runs perform one provider attempt even when no work is eligible. */
  readonly run: (input: {
    readonly sessionID: SessionSchema.ID
    readonly force: boolean
  }) => Effect.Effect<void, RunError>
  /** Summarize the current V2 window without draining the inbox. */
  readonly compact: (input: {
    readonly sessionID: SessionSchema.ID
    readonly owns: Effect.Effect<boolean>
    /** The admission of the operator intent, when the compaction carries one. */
    readonly operation?: SessionOperation.Admission
  }) => Effect.Effect<ManualOutcome>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/v2/SessionRunner") {}
