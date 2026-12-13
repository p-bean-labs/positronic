import type { useSDK } from "../context/sdk"

type SDK = ReturnType<typeof useSDK>
type Target = { sessionID: string; directory?: string; workspace?: string }
type Execution = { kind: "v2" | "legacy"; operationID: string }

export async function sessionExecution(sdk: SDK, target: Target): Promise<Execution | undefined> {
  const signal = AbortSignal.timeout(5000)
  const [v2, legacy] = await Promise.all([
    sdk.client.v2.session.active({ throwOnError: true, signal }),
    sdk.client.session.status({ directory: target.directory, workspace: target.workspace }, { throwOnError: true, signal }),
  ])
  if (!v2.data || !legacy.data) throw new Error("Unable to read active execution")
  const foreground = v2.data.data[target.sessionID]
  const legacyStatus = legacy.data[target.sessionID]
  const legacyRunning = legacyStatus && legacyStatus.type !== "idle" ? legacyStatus : undefined
  if (foreground && legacyRunning) throw new Error("Both executors are active in this session")
  const active = foreground ?? legacyRunning
  if (!active) return
  if (typeof active !== "object" || !("operationID" in active) || typeof active.operationID !== "string") throw new Error("The server did not identify the active execution")
  return { kind: foreground ? "v2" : "legacy", operationID: active.operationID }
}

export async function stopSessionExecution(
  sdk: SDK,
  target: Target,
  execution: Execution,
  current: () => boolean,
) {
  if (!current()) throw new Error("The selected execution changed")
  const signal = AbortSignal.timeout(5000)
  if (execution.kind === "v2") {
    await sdk.client.v2.session.interrupt(
      { sessionID: target.sessionID, operationID: execution.operationID },
      { throwOnError: true, signal },
    )
  } else {
    const result = await sdk.client.session.abort(
      { ...target, operationID: execution.operationID },
      { throwOnError: true, signal },
    )
    if (result.data !== true) throw new Error("The selected execution changed")
  }
  if (await sessionExecution(sdk, target)) throw new Error("The session still has active execution")
}
