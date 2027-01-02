/** @jsxImportSource @opentui/solid */
/**
 * Plan 32, phase 4.
 *
 * The client that lost the response of a compaction asks the authority for
 * the receipt of the intent it sent. The receipt is the authority of the
 * outcome: it names the state of the operation, the cause of a refusal and
 * the boundary a completion published. A read that says nothing about the
 * operation leaves it waiting, because a client that cannot read the receipt
 * knows nothing about the outcome.
 *
 * The line of the transcript reconciles the three sources by the same
 * identity: the receipt, the events of the stream and the paginated history.
 * A terminal outcome prevails over a delayed start or a delayed progress
 * update, and a duplicate update is ignored while a gap is noticed.
 */
import { expect, test } from "bun:test"
import { json, mount, wait } from "../cli/cmd/tui/sync-fixture"
import { tmpdir } from "../fixture/fixture"
import {
  compactionProgress,
  mergeCompaction,
  type CompactionRow,
  type TranscriptRow,
} from "../../src/util/compaction"
import { CompactionReconcile } from "../../src/util/compaction-reconcile"

const sessionID = "ses_compaction_reconcile_0032"
const messageID = "msg_compaction_reconcile_0032"
const operationID = "op_compaction_reconcile_0032"

const operation = {
  id: operationID,
  params: { reason: "manual" as const },
  authority: { directory: "/tmp", selection: "global" as const },
  owner: "process_0032",
}

const session = {
  id: sessionID,
  title: "compaction reconcile",
  time: { created: 0, updated: 0 },
  version: "1.18.31",
  directory: "/tmp",
}

/** The line of a compaction among the rows of a session. */
const compactionOf = (messages: TranscriptRow[] | undefined) =>
  messages?.find((message): message is CompactionRow => message.role === "compaction")

const line = (overrides: Partial<CompactionRow> = {}): CompactionRow => ({
  id: operationID,
  sessionID,
  role: "compaction",
  reason: "manual",
  state: "running",
  operationID,
  messageID,
  time: { created: 1, updated: 1 },
  ...overrides,
})

/** The receipt of one operation, as the authority returns it. */
const receipt = (data: Record<string, unknown>, status = 200) => json({ data }, { status })

/** The refusal of the authority, with the tag of the protocol error. */
const refusal = (tag: string, status = 404) =>
  json({ _tag: tag, sessionID, operationID, message: "the operation is not available" }, { status })

test("a receipt that completed the operation ends the line", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return receipt({
        sessionID,
        operationID,
        kind: "compact",
        state: "completed",
        messageID,
        time: { created: 1, updated: 2, completed: 2 },
      })
    return undefined
  }, tmp.path)
  try {
    sync.session.compaction.intent({ sessionID, operationID })
    const outcome = await sync.session.compaction.reconcile({ sessionID, operationID })

    expect(outcome.type).toBe("completed")
    const rows = sync.data.message[sessionID] ?? []
    expect(rows).toHaveLength(1)
    const completed = compactionOf(rows)
    expect(completed?.state).toBe("completed")
    expect(completed?.messageID).toBe(messageID)
  } finally {
    app.renderer.destroy()
  }
})

test("a receipt that refused the operation carries the cause", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return receipt({
        sessionID,
        operationID,
        kind: "compact",
        state: "failed",
        cause: "empty",
        time: { created: 1, updated: 2, completed: 2 },
      })
    return undefined
  }, tmp.path)
  try {
    const outcome = await sync.session.compaction.reconcile({ sessionID, operationID })

    expect(outcome.type).toBe("failed")
    const refused = compactionOf(sync.data.message[sessionID])
    expect(refused?.state).toBe("failed")
    expect(refused?.cause).toBe("empty")
  } finally {
    app.renderer.destroy()
  }
})

test("a truncated receipt exposes a transient draft and removes the action after expiry", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  let available = true
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return receipt({ sessionID, operationID, kind: "compact", state: "failed", cause: "failed", detail: "truncated",
        ...(available ? { draft: { text: "unfinished", excerpt: true } } : {}),
        time: { created: 1, updated: 2, completed: 2 } })
    return undefined
  }, tmp.path)
  try {
    const outcome = await sync.session.compaction.reconcile({ sessionID, operationID })
    expect(outcome).toEqual({ type: "failed", cause: "truncated", draft: { text: "unfinished", excerpt: true } })
    expect(compactionOf(sync.data.message[sessionID])?.draftAvailable).toBe(true)
    available = false
    await sync.session.compaction.reconcile({ sessionID, operationID })
    expect(compactionOf(sync.data.message[sessionID])).toMatchObject({ cause: "truncated", draftAvailable: false })
  } finally {
    app.renderer.destroy()
  }
})

test("a running receipt restores the draft of the line", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return receipt({
        sessionID,
        operationID,
        kind: "compact",
        state: "running",
        progress: { revision: 4, offset: 21, text: "the whole draft" },
        time: { created: 1, updated: 2 },
      })
    return undefined
  }, tmp.path)
  try {
    const outcome = await sync.session.compaction.reconcile({ sessionID, operationID })

    expect(outcome.type).toBe("running")
    const running = compactionOf(sync.data.message[sessionID])
    expect(running?.state).toBe("running")
    expect(running?.draft).toBe("the whole draft")
    expect(running?.revision).toBe(4)
    expect(running?.offset).toBe(21)
  } finally {
    app.renderer.destroy()
  }
})

test("an operation the authority never admitted waits for an explicit retry", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return refusal("OperationNotFoundError")
    return undefined
  }, tmp.path)
  try {
    const outcome = await sync.session.compaction.reconcile({ sessionID, operationID })

    expect(outcome.type).toBe("absent")
    const waiting = compactionOf(sync.data.message[sessionID])
    expect(waiting?.state).toBe("pending")
    expect(waiting?.retryable).toBe(true)
  } finally {
    app.renderer.destroy()
  }
})

test("a read that says nothing leaves the operation waiting", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return json({ message: "the authority failed" }, { status: 500 })
    return undefined
  }, tmp.path)
  try {
    const outcome = await sync.session.compaction.reconcile({ sessionID, operationID })

    expect(outcome.type).toBe("unknown")
    const waiting = compactionOf(sync.data.message[sessionID])
    expect(waiting?.state).toBe("pending")
    // A read that failed never allows a retry of the same identity.
    expect(waiting?.retryable).toBeUndefined()
  } finally {
    app.renderer.destroy()
  }
})

test("an authority without the route leaves the operation waiting", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return json({ message: "not found" }, { status: 404 })
    return undefined
  }, tmp.path)
  try {
    const outcome = await sync.session.compaction.reconcile({ sessionID, operationID })

    expect(outcome.type).toBe("unknown")
    const waiting = compactionOf(sync.data.message[sessionID])
    expect(waiting?.state).toBe("pending")
    expect(waiting?.retryable).toBeUndefined()
  } finally {
    app.renderer.destroy()
  }
})

test("the receipt of one conclusion and the historical boundary are one line", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const boundary = {
    id: messageID,
    type: "compaction",
    reason: "manual",
    summary: "## Objective\nThe accepted work.",
    recent: "the tail",
    time: { created: 3 },
  }
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/session/" + sessionID + "/message") return json([])
    if (url.pathname === "/api/session/" + sessionID + "/message") return json({ data: [boundary] })
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return receipt({
        sessionID,
        operationID,
        kind: "compact",
        state: "completed",
        messageID,
        time: { created: 1, updated: 2, completed: 2 },
      })
    return undefined
  }, tmp.path)
  try {
    await sync.session.compaction.reconcile({ sessionID, operationID })
    await sync.session.sync(sessionID)
    await wait(() => (sync.data.message[sessionID]?.length ?? 0) > 0)

    const rows = sync.data.message[sessionID] ?? []
    expect(rows).toHaveLength(1)
    const completed = compactionOf(rows)
    expect(completed?.state).toBe("completed")
    expect(completed?.summary).toBe("## Objective\nThe accepted work.")
    expect(completed?.operationID).toBe(operationID)
  } finally {
    app.renderer.destroy()
  }
})

test("the conclusion of the receipt arrives with the summary of the boundary", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const boundary = {
    id: messageID,
    type: "compaction",
    reason: "manual",
    summary: "## Objective\nThe accepted work.",
    recent: "the tail",
    time: { created: 3 },
  }
  const release = Promise.withResolvers<void>()
  const { app, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/message/" + messageID)
      return release.promise.then(() => json({ data: boundary }))
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return receipt({
        sessionID,
        operationID,
        kind: "compact",
        state: "completed",
        messageID,
        time: { created: 1, updated: 2, completed: 2 },
      })
    return undefined
  }, tmp.path)
  try {
    sync.session.compaction.intent({ sessionID, operationID })
    const reading = sync.session.compaction.reconcile({ sessionID, operationID })
    // The line waits for the boundary that carries the summary, so the
    // transcript never shows a conclusion without the text that concluded it.
    await Bun.sleep(50)
    expect(compactionOf(sync.data.message[sessionID])?.state).toBe("intent")

    release.resolve()
    const outcome = await reading
    expect(outcome.type).toBe("completed")
    const rows = sync.data.message[sessionID] ?? []
    expect(rows).toHaveLength(1)
    const completed = compactionOf(rows)
    expect(completed?.state).toBe("completed")
    expect(completed?.summary).toBe("## Objective\nThe accepted work.")
    expect(completed?.recent).toBe("the tail")
    expect(completed?.messageID).toBe(messageID)
  } finally {
    app.renderer.destroy()
  }
})

test("a duplicate update is ignored and a gap is noticed", () => {
  const current = line({ state: "running", revision: 2, offset: 10, draft: "## Objective\n" })

  const duplicate = compactionProgress(current, { revision: 2, offset: 10, text: "## Objective\n" })
  expect(duplicate.applied).toBe(false)
  expect(duplicate.gap).toBe(false)
  expect(duplicate.row.draft).toBe("## Objective\n")

  const next = compactionProgress(current, { revision: 3, offset: 14, text: "The work." })
  expect(next.applied).toBe(true)
  expect(next.gap).toBe(false)
  expect(next.row.draft).toBe("## Objective\nThe work.")

  const gap = compactionProgress(current, { revision: 5, offset: 30, text: "The work." })
  expect(gap.applied).toBe(false)
  expect(gap.gap).toBe(true)
  expect(gap.row.draft).toBe("## Objective\n")
})

test("a terminal line keeps its outcome when a late start arrives", () => {
  const completed = line({ state: "completed", summary: "the accepted summary", time: { created: 1, updated: 2, completed: 2 } })

  const late = mergeCompaction(completed, line({ state: "running", time: { created: 1, updated: 3 } }))

  expect(late.state).toBe("completed")
  expect(late.summary).toBe("the accepted summary")
  expect(late.draft).toBeUndefined()
})

test("the classification of a receipt names the outcome", () => {
  expect(CompactionReconcile.classify({ status: 200, receipt: { state: "completed", messageID } })).toEqual({
    type: "completed",
    messageID,
  })
  expect(CompactionReconcile.classify({ status: 200, receipt: { state: "failed", cause: "busy" } })).toEqual({
    type: "failed",
    cause: "busy",
  })
  expect(CompactionReconcile.classify({ status: 200, receipt: { state: "cancelled" } })).toEqual({
    type: "cancelled",
    cause: "canceled",
  })
  expect(CompactionReconcile.classify({ status: 200, receipt: { state: "running" } })).toEqual({ type: "running" })
  expect(
    CompactionReconcile.classify({
      status: 404,
      error: { _tag: "OperationNotFoundError" },
    }),
  ).toEqual({ type: "absent" })
  expect(
    CompactionReconcile.classify({
      status: 404,
      error: { _tag: "SessionNotFoundError" },
    }),
  ).toEqual({ type: "session-gone" })
  expect(CompactionReconcile.classify({ status: 404 })).toEqual({ type: "unknown" })
  expect(CompactionReconcile.classify({ status: 500 })).toEqual({ type: "unknown" })
})

test("a gap in the progress makes the client ask the authority for the whole text", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  let reads = 0
  const { app, emit, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID) {
      reads += 1
      return receipt({
        sessionID,
        operationID,
        kind: "compact",
        state: "running",
        progress: { revision: 3, offset: 20, text: "the whole draft" },
        time: { created: 1, updated: 2 },
      })
    }
    return undefined
  }, tmp.path)
  try {
    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_started_0032",
        type: "session.next.compaction.started",
        properties: { timestamp: 10, sessionID, messageID, reason: "manual", operation },
      },
    })
    await wait(() => compactionOf(sync.data.message[sessionID])?.state === "running")

    // The second update of the run never reached the client, so the draft of
    // the line lost one and the client asks the authority for the whole text.
    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_delta_0032",
        type: "session.next.compaction.delta",
        properties: { timestamp: 11, sessionID, messageID, text: "## Objective\n", revision: 2, offset: 12, operation },
      },
    })
    await wait(() => compactionOf(sync.data.message[sessionID])?.draft === "the whole draft")

    expect(reads).toBe(1)
    const running = compactionOf(sync.data.message[sessionID])
    expect(running?.state).toBe("running")
    expect(running?.revision).toBe(3)
    expect(running?.offset).toBe(20)
  } finally {
    app.renderer.destroy()
  }
})

test("a terminal outcome prevails over the events that arrive late", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, emit, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    return undefined
  }, tmp.path)
  try {
    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_ended_0032",
        type: "session.next.compaction.ended",
        properties: {
          timestamp: 12,
          sessionID,
          messageID,
          reason: "manual",
          text: "## Objective\nThe accepted work.",
          recent: "the tail",
          operation,
        },
      },
    })
    await wait(() => compactionOf(sync.data.message[sessionID])?.state === "completed")

    // The progress of the run and the start of it arrive after the outcome.
    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_delta_late_0032",
        type: "session.next.compaction.delta",
        properties: { timestamp: 13, sessionID, messageID, text: "## Objective\n", revision: 1, offset: 12, operation },
      },
    })
    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_started_late_0032",
        type: "session.next.compaction.started",
        properties: { timestamp: 14, sessionID, messageID, reason: "manual", operation },
      },
    })
    // The wait proves the late events were applied: the late start moves the
    // line to the moment it carries, and the line keeps its outcome.
    await wait(() => compactionOf(sync.data.message[sessionID])?.time.updated === 14)

    const rows = sync.data.message[sessionID] ?? []
    expect(rows).toHaveLength(1)
    const completed = compactionOf(rows)
    expect(completed?.state).toBe("completed")
    expect(completed?.summary).toBe("## Objective\nThe accepted work.")
    expect(completed?.draft).toBeUndefined()
  } finally {
    app.renderer.destroy()
  }
})

test("the receipt of a completion keeps the summary the event brought", async () => {
  await using tmp = await tmpdir()
  await Bun.write(tmp.path + "/kv.json", "{}")
  const { app, emit, sync } = await mount((url) => {
    if (url.pathname === "/session/" + sessionID) return json(session)
    if (url.pathname === "/api/session/" + sessionID + "/operation/" + operationID)
      return receipt({
        sessionID,
        operationID,
        kind: "compact",
        state: "completed",
        messageID,
        time: { created: 1, updated: 2, completed: 2 },
      })
    return undefined
  }, tmp.path)
  try {
    emit({
      directory: "/tmp",
      project: "proj_test",
      payload: {
        id: "evt_compaction_ended_0032",
        type: "session.next.compaction.ended",
        properties: {
          timestamp: 12,
          sessionID,
          messageID,
          reason: "manual",
          text: "## Objective\nThe accepted work.",
          recent: "the tail",
          operation,
        },
      },
    })
    await wait(() => compactionOf(sync.data.message[sessionID])?.state === "completed")
    expect(compactionOf(sync.data.message[sessionID])?.summary).toBe("## Objective\nThe accepted work.")

    // The receipt names the outcome and the boundary, and it keeps the
    // summary the event brought.
    await sync.session.compaction.reconcile({ sessionID, operationID })
    const rows = sync.data.message[sessionID] ?? []
    expect(rows).toHaveLength(1)
    expect(compactionOf(rows)?.summary).toBe("## Objective\nThe accepted work.")
  } finally {
    app.renderer.destroy()
  }
})


test("reads typed and historical refusal receipts", () => {
  expect(
    CompactionReconcile.classify({
      status: 200,
      receipt: { state: "failed", cause: "failed", detail: "truncated" },
    }),
  ).toEqual({ type: "failed", cause: "truncated" })
  expect(
    CompactionReconcile.classify({
      status: 200,
      receipt: { state: "failed", cause: "invalid" },
    }),
  ).toEqual({ type: "failed", cause: "invalid" })
})
