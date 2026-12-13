export * as BashTool from "./bash"

import path from "path"
import { ToolFailure } from "@opencode-ai/llm"
import { Duration, Effect, Layer, Schema } from "effect"
import { ChildProcess } from "effect/unstable/process"
import { Config } from "../config"
import { makeLocationNode } from "../effect/app-node"
import { FSUtil } from "../fs-util"
import { LocationMutation } from "../location-mutation"
import { AppProcess } from "../process"
import { PermissionV2 } from "../permission"
import { BackgroundJob } from "../background-job"
import { PositiveInt } from "../schema"
import { ShellBackground } from "../shell-background"
import { ShellJobDelivery } from "../shell-job-delivery"
import { ShellJobQuery } from "../shell-job-query"
import { ShellJobReceipt } from "../shell-job-receipt"
import { ShellSupervisor } from "../shell-supervisor"
import { ToolOutputStore } from "../tool-output-store"
import { ToolRegistry } from "./registry"
import { Tool } from "./tool"
import { ToolProgress } from "./progress"
import { Tools } from "./tools"

export const name = "bash"
export const queryName = "shell_job"
export const cancelName = "shell_job_cancel"
export const DEFAULT_TIMEOUT_MS = 2 * 60 * 1_000
export const MAX_TIMEOUT_MS = 10 * 60 * 1_000
export const MAX_DEADLINE_MS = 30 * 60 * 1_000

export const Input = Schema.Struct({
  command: Schema.String.annotate({ description: "Shell command string to execute" }),
  workdir: Schema.String.pipe(Schema.optional).annotate({
    description: "Working directory. Defaults to the active Location; relative paths resolve from that Location.",
  }),
  timeout: PositiveInt.check(Schema.isLessThanOrEqualTo(MAX_TIMEOUT_MS))
    .pipe(Schema.optional)
    .annotate({
      description: `Timeout in milliseconds. Defaults to ${DEFAULT_TIMEOUT_MS} and may not exceed ${MAX_TIMEOUT_MS}. On a background request this is the interactive wait, not a kill.`,
    }),
  background: Schema.Literal(true)
    .pipe(Schema.optional)
    .annotate({
      description:
        "Ask for a limited interactive wait. The command continues under the supervisor until the absolute deadline. Omit this field to keep the timeout as the execution limit.",
    }),
  deadline: PositiveInt.check(Schema.isLessThanOrEqualTo(MAX_DEADLINE_MS))
    .pipe(Schema.optional)
    .annotate({
      description: `Absolute deadline in milliseconds from the start of a background request. Required with background, and may not exceed ${MAX_DEADLINE_MS}.`,
    }),
})

const StructuredOutput = Schema.Struct({
  exit: Schema.Number.pipe(Schema.optional),
  truncated: Schema.Boolean,
  timeout: Schema.Boolean.pipe(Schema.optional),
  bytes: Schema.Number.pipe(Schema.optional),
  limit: Schema.Number.pipe(Schema.optional),
  id: Schema.String.pipe(Schema.optional),
  state: Schema.Literal("running").pipe(Schema.optional),
  deadlineAt: Schema.Number.pipe(Schema.optional),
})

const Output = Schema.Struct({
  ...StructuredOutput.fields,
  output: Schema.String,
  warnings: Schema.Array(Schema.String).pipe(Schema.optional),
})

type Output = typeof Output.Type

const JobInput = Schema.Struct({
  id: Schema.String.annotate({ description: "Shell job id returned by a background bash call from this session." }),
})

const JobOutput = Schema.Struct({
  id: Schema.String,
  state: Schema.Literals(["reserved", "running", "completed", "error", "cancelled", "uncertain"]),
  output: Schema.String,
  reason: Schema.String.pipe(Schema.optional),
  phrase: Schema.String.pipe(Schema.optional),
  cancelRequested: Schema.Boolean,
})

type JobOutput = typeof JobOutput.Type

const jobModel = (output: JobOutput) => {
  const phrase = output.phrase ? `\n${output.phrase}` : ""
  const reason = output.reason ? ` (${output.reason})` : ""
  return `Shell job ${output.id} is ${output.state}${reason}.${phrase}\n${output.output}`
}

const defaultShell = () => (process.platform === "win32" ? (process.env.COMSPEC ?? "cmd.exe") : "/bin/sh")

const modelOutput = (output: Output) => {
  const warnings = output.warnings?.length
    ? `\n\nWarnings:\n${output.warnings.map((warning) => `- ${warning}`).join("\n")}`
    : ""
  if (output.state === "running")
    return `${warnings.trimStart()}${warnings ? "\n\n" : ""}Command is still running as ${output.id} until ${output.deadlineAt}.`
  if (output.timeout)
    return `${warnings.trimStart()}${warnings ? "\n\n" : ""}Command timed out before completion. Output was captured up to the timeout.`
  const truncated = output.truncated
    ? ` Output capture was truncated at ${output.bytes ?? 0} of ${output.limit} bytes.`
    : ""
  return `${warnings.trimStart()}${warnings ? "\n\n" : ""}Command exited with code ${output.exit}.${truncated}`
}

/**
 * Minimal V2 core shell boundary. Keep parity debt visible without pulling the
 * legacy shell runtime into core.
 */
// TODO: Port tree-sitter bash / PowerShell parser-based approval reduction.
// TODO: Port BashArity reusable command-prefix approvals.
// TODO: Replace token-based command-argument external-directory advisories with parser-based detection.
// TODO: Restore PowerShell and cmd-specific invocation/path handling on Windows.
// TODO: Add plugin shell.env environment augmentation once V2 plugin hooks exist.
// TODO: Add durable/live progress metadata streaming for long-running commands once V2 tool invocation progress context is wired.
// TODO: Persist background job status and define restart recovery before exposing remote observation.
// TODO: Add a model-facing wait tool only after the owner-bound get and cancel tools have a product consumer.
// TODO: Add HTTP background-job observation only after durable status, restart recovery, and authorization are defined.
// TODO: Revisit process-group cleanup and platform coverage with shell-specific tests if current AppProcess semantics do not fully cover it.
// TODO: Revisit binary output handling if stdout/stderr decoding is text-only.

const shellTokens = (command: string) => command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []
const unquote = (value: string) => value.replace(/^(['"])(.*)\1$/, "$2")
const externalCommandDirectories = Effect.fn("BashTool.externalCommandDirectories")(function* (
  fs: FSUtil.Interface,
  command: string,
  cwd: string,
) {
  const directories = new Set<string>()
  for (const token of shellTokens(command)) {
    const value = unquote(token).replace(/[;,|&]+$/, "")
    if (!path.isAbsolute(value)) continue
    const resolved = yield* fs.resolve(value)
    if (FSUtil.contains(cwd, resolved)) continue
    directories.add(yield* fs.resolve(path.dirname(resolved)))
  }
  return [...directories]
})

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools.Service
    const mutation = yield* LocationMutation.Service
    const fs = yield* FSUtil.Service
    const appProcess = yield* AppProcess.Service
    const config = yield* Config.Service
    const permission = yield* PermissionV2.Service
    const store = yield* ToolOutputStore.Service
    const supervisor = yield* ShellSupervisor.Service
    const background = yield* ShellBackground.Service
    yield* supervisor.recover(ShellJobReceipt.directory())

    const jobTool = (cancel: boolean) =>
      Tool.make({
        description: cancel
          ? "Cancel one background shell job owned by this session and Location. A refused id returns no output and no command."
          : "Read one background shell job owned by this session and Location. A refused id returns no output and no command.",
        input: JobInput,
        output: JobOutput,
        toModelOutput: ({ output }) => [{ type: "text", text: jobModel(output) }],
        execute: (input, context) =>
          Effect.gen(function* () {
            const target = yield* mutation.resolve({ path: ".", kind: "directory" })
            const directory = ShellJobReceipt.directory()
            if (cancel)
              return yield* ShellJobQuery.cancel(directory, input.id, context.sessionID, target.canonical, supervisor.cancel)
            return yield* ShellJobQuery.read(directory, input.id, context.sessionID, target.canonical)
          }).pipe(
            Effect.mapError((error) =>
              error instanceof ToolFailure ? error : new ToolFailure({ message: ShellJobDelivery.REFUSAL }),
            ),
          ),
      })

    yield* tools
      .register({
        [queryName]: Tool.withPermission(jobTool(false), name),
        [cancelName]: Tool.withPermission(jobTool(true), name),
        [name]: Tool.make({
          description: `Execute one shell command string with the host user's filesystem, process, and network authority. The active Location is the default working directory. Relative workdir values resolve from that Location. External workdir values require external_directory approval; best-effort command-argument path warnings are advisory only. Timeout values are milliseconds (default: ${DEFAULT_TIMEOUT_MS}; maximum: ${MAX_TIMEOUT_MS}) and end the process unless background is true. background true requires deadline, an absolute cap up to ${MAX_DEADLINE_MS} ms, and then timeout is only the wait. Uses the configured shell when set; otherwise uses /bin/sh on POSIX and COMSPEC or cmd.exe on Windows.`,
          input: Input,
          output: Output,
          structured: StructuredOutput,
          toStructuredOutput: ({ output }) => ({
            truncated: output.truncated,
            ...(output.exit === undefined ? {} : { exit: output.exit }),
            ...(output.timeout === undefined ? {} : { timeout: output.timeout }),
            ...(output.bytes === undefined ? {} : { bytes: output.bytes }),
            ...(output.limit === undefined ? {} : { limit: output.limit }),
            ...(output.id === undefined ? {} : { id: output.id }),
            ...(output.state === undefined ? {} : { state: output.state }),
            ...(output.deadlineAt === undefined ? {} : { deadlineAt: output.deadlineAt }),
          }),
          toModelOutput: ({ output }) => [
            { type: "text", text: output.output },
            { type: "text", text: modelOutput(output) },
          ],
          execute: (input, context) =>
            Effect.gen(function* () {
              const source = {
                type: "tool" as const,
                messageID: context.assistantMessageID,
                callID: context.toolCallID,
              }
              const target = yield* mutation.resolve({ path: input.workdir ?? ".", kind: "directory" })
              const external = target.externalDirectory
              if (external)
                yield* permission.assert({
                  ...LocationMutation.externalDirectoryPermission(external),
                  sessionID: context.sessionID,
                  agent: context.agent,
                  source,
                })
              const warnings = (yield* externalCommandDirectories(fs, input.command, target.canonical)).map(
                (directory) =>
                  `Command argument references external directory ${path.join(directory, "*").replaceAll("\\", "/")}. Bash runs with host-user filesystem, process, and network authority; this scan is advisory only.`,
              )
              yield* permission.assert({
                action: name,
                resources: [input.command],
                save: [input.command],
                sessionID: context.sessionID,
                agent: context.agent,
                source,
              })

              if ((yield* fs.stat(target.canonical)).type !== "Directory")
                return yield* Effect.fail(new Error(`Working directory is not a directory: ${target.canonical}`))

              const entries = yield* config.entries()
              const shell =
                Object.assign({}, ...entries.flatMap((entry) => (entry.type === "document" ? [entry.info] : [])))
                  .shell ?? defaultShell()
              const command = ChildProcess.make(input.command, [], {
                cwd: target.canonical,
                shell,
                stdin: "ignore",
                detached: process.platform !== "win32",
                forceKillAfter: Duration.seconds(3),
              })
              const backgroundEnabled = yield* background.enabled
              const optedIn = backgroundEnabled && input.background === true && input.deadline !== undefined
              if (!optedIn && backgroundEnabled && (input.background === true || input.deadline !== undefined))
                return yield* Effect.fail(
                  new ToolFailure({
                    message: "A background shell requires both background true and a deadline, and then timeout is only the wait.",
                  }),
                )
              if (optedIn && input.deadline !== undefined) {
                const wait = input.timeout ?? DEFAULT_TIMEOUT_MS
                const deadlineAt = Date.now() + input.deadline
                const launched = yield* supervisor.launch({
                  directory: ShellJobReceipt.directory(),
                  id: context.toolCallID,
                  owner: { type: "session", sessionID: context.sessionID },
                  location: target.canonical,
                  toolCallID: context.toolCallID,
                  commandText: input.command,
                  command,
                  wait: Duration.millis(wait),
                  deadline: Duration.millis(input.deadline),
                })
                if (launched.outcome === "running")
                  return {
                    output: `Command is still running as ${launched.receipt.id} until ${deadlineAt}.`,
                    truncated: false,
                    id: launched.receipt.id,
                    state: "running" as const,
                    deadlineAt,
                    ...(warnings.length ? { warnings } : {}),
                  }
                const captured = yield* ShellJobReceipt.readOutput(ShellJobReceipt.directory(), launched.receipt.id)
                const writer = yield* store.open({
                  sessionID: context.sessionID,
                  toolCallID: context.toolCallID,
                  reserve: { bytes: 256, lines: 4 },
                })
                yield* writer.append(captured).pipe(Effect.onError(() => writer.discard()))
                const stored = yield* writer.finish()
                const limits = yield* store.limits()
                return {
                  exit: launched.exitCode,
                  output: stored.preview.length > 0 ? stored.preview : "(no output)",
                  truncated: stored.truncated,
                  ...(stored.bytes === 0 ? {} : { bytes: stored.bytes }),
                  limit: limits.maxStoredBytes,
                  ...(warnings.length ? { warnings } : {}),
                }
              }
              const timeout = input.timeout ?? DEFAULT_TIMEOUT_MS
              const outputLimits = yield* store.limits()
              // The command output is written into managed storage as it arrives, so the
              // full capture never has to fit in memory. Only the bounded preview does.
              const writer = yield* store.open({
                sessionID: context.sessionID,
                toolCallID: context.toolCallID,
                reserve: { bytes: 256, lines: 4 },
              })
              // Checkpoints keep a small preview while managed storage owns the full capture.
              const progress = yield* ToolProgress
              const decoder = new TextDecoder()
              let checkpointAt = 0
              let checkpoints = 0
              let preview = ""
              const result = yield* appProcess
                .runToSink(
                  command,
                  (chunk) => writer.append(chunk).pipe(Effect.andThen(Effect.suspend(() => {
                    if (!progress || checkpoints >= 16) return Effect.void
                    preview = (preview + decoder.decode(chunk.subarray(-4096), { stream: true })).slice(-2048)
                    const now = Date.now()
                    if (now < checkpointAt || !preview) return Effect.void
                    checkpointAt = now + 2000
                    checkpoints++
                    return progress({ structured: {}, content: [{ type: "text", text: preview }] })
                  }))),
                  {
                    timeout: Duration.millis(timeout),
                    maxBytes: outputLimits.maxStoredBytes,
                  },
                )
                .pipe(
                  Effect.onError(() => writer.discard()),
                  Effect.onInterrupt(() => writer.discard()),
                )
              const stored = yield* writer.finish()

              if (result.timedOut) {
                const partial = stored.preview.length > 0 ? `${stored.preview}\n\n` : ""
                return {
                  output: `${partial}Command exceeded timeout of ${timeout} ms. Retry with a larger timeout if the command is expected to take longer.`,
                  truncated: result.truncated,
                  timeout: true,
                  ...(stored.bytes === 0 ? {} : { bytes: stored.bytes }),
                  limit: outputLimits.maxStoredBytes,
                  ...(warnings.length ? { warnings } : {}),
                }
              }

              return {
                exit: result.exitCode,
                output: stored.preview.length > 0 ? stored.preview : "(no output)",
                truncated: result.truncated,
                ...(stored.bytes === 0 ? {} : { bytes: stored.bytes }),
                limit: outputLimits.maxStoredBytes,
                ...(warnings.length ? { warnings } : {}),
              }
            }).pipe(
              Effect.mapError((error) =>
                error instanceof ToolFailure
                  ? error
                  : error instanceof ToolOutputStore.StorageError
                    ? new ToolFailure({ message: `Unable to store the command output: ${error.message}` })
                    : new ToolFailure({ message: `Unable to execute command: ${input.command}` }),
              ),
            ),
        }),
      })
      .pipe(Effect.orDie)
  }),
)

export const node = makeLocationNode({
  name: "tool/bash",
  layer,
  deps: [
    ToolRegistry.node,
    LocationMutation.node,
    FSUtil.node,
    AppProcess.node,
    Config.node,
    PermissionV2.node,
    ToolOutputStore.node,
    BackgroundJob.node,
    ShellBackground.node,
    ShellSupervisor.node,
  ],
})
