import { Database } from "bun:sqlite"
import { expect } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Effect } from "effect"
import { cliIt, type ServeHandle } from "../lib/cli-process"

type RunView = {
  id: string
  status: string
  detail?: string
  receipt?: {
    stage: string
    parentSessionID?: string
    childSessionID?: string
    sessionID?: string
    admissionSequence?: number
  }
}

const prompt = "Say the scheduled greeting once."

cliIt.live(
  "V2 schedule restart recovers durable stages and does not replay a missing inbox",
  (fixture) =>
    Effect.gen(function* () {
      const state = join(fixture.home, ".positronic")
      const env = {
        POSITRONIC_HOME: state,
        POSITRONIC_PROJECTS: fixture.home,
      }
      yield* Effect.promise(() => mkdir(state, { recursive: true }))
      yield* Effect.promise(() => writeFile(join(state, "policy.json"), JSON.stringify({ trust: "full" })))
      const created = yield* fixture.opencode.spawn(
        ["projects", "create", "schedule-v2-restart", "--skip-git", "--format", "json"],
        { env, cwd: fixture.home },
      )
      fixture.opencode.expectExit(created, 0, "projects create")
      const project = JSON.parse(created.stdout) as { projectKey: string; projectRoot: string }

      const durable = yield* prove(fixture, env, project, "intent", "intent-recorded")
      expect(durable.stage).not.toBe("intent-recorded")
      expect(durable.children).toBe(1)
      expect(durable.inputs).toBe(1)
      expect(durable.users).toBeLessThanOrEqual(1)

      const child = yield* prove(fixture, env, project, "child", "intent-recorded")
      expect(child.stage).not.toBe("intent-recorded")
      expect(child.children).toBe(1)
      expect(child.inputs).toBe(1)
      expect(child.users).toBeLessThanOrEqual(1)

      const admitted = yield* prove(fixture, env, project, "admitted", "admitted")
      expect(admitted.inputs).toBe(1)
      expect(admitted.users).toBeLessThanOrEqual(1)
      expect(admitted.children).toBe(1)

      const hidden = yield* prove(fixture, env, project, "admitted", "admitted", { hideInbox: true })
      expect(hidden.status).toBe("uncertain")
      expect(hidden.stage).toBe("uncertain")
      expect(hidden.inputs).toBe(0)
      expect(hidden.users).toBeLessThanOrEqual(1)
      expect(hidden.children).toBe(1)

      const promoted = yield* prove(fixture, env, project, "promoted", "running")
      expect(promoted.status).toBe("uncertain")
      expect(promoted.stage).toBe("uncertain")
      expect(promoted.inputs).toBe(1)
      expect(promoted.users).toBe(1)
      expect(promoted.children).toBe(1)
    }),
  480_000,
)

function prove(
  fixture: Parameters<Parameters<typeof cliIt.live>[1]>[0],
  env: Record<string, string>,
  project: { projectKey: string; projectRoot: string },
  halt: "intent" | "child" | "admitted" | "promoted",
  stage: string,
  options?: { hideInbox?: boolean },
) {
  return Effect.gen(function* () {
    const name = `${halt}-${options?.hideInbox ? "hidden" : "kept"}-${crypto.randomUUID().slice(0, 8)}`
    const database = join(fixture.home, `${name}.db`)
    const isolated = { ...env, OPENCODE_DB: database }
    const server = yield* fixture.opencode.serve({
      port: 0,
      env: { ...isolated, POSITRONIC_SCHEDULE_V2_HALT_AFTER: halt },
      cwd: project.projectRoot,
    })
    const session = yield* createSession(server, project.projectRoot)
    const response = yield* Effect.promise(() => fetch(`${server.url}/experimental/positronic/schedule`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-opencode-directory": project.projectRoot },
      body: JSON.stringify({
        name,
        kind: "once",
        runAt: Date.now() + 1_000,
        trigger: "wake_session",
        prompt,
        target: {
          generation: "v2",
          sessionID: session.id,
          projectKey: project.projectKey,
          projectPath: project.projectRoot,
        },
        grants: [{ permission: "agentmail_send_email", pattern: "*" }],
      }),
    }))
    expect(response.status).toBe(200)
    const halted = yield* pollRun(server, name, (run) => run.receipt?.stage === stage && run.status === "running")
    checkpoint(database)
    const childID = halted.receipt?.childSessionID ?? halted.receipt?.sessionID
    server.kill()
    yield* Effect.promise(() => server.exited)
    checkpoint(database)
    if (options?.hideInbox) {
      if (!childID) throw new Error(`${name} halted without a child`)
      hideInbox(database, childID)
    }
    const restarted = yield* fixture.opencode.serve({ port: 0, env: isolated, cwd: project.projectRoot })
    const recovered = yield* pollRun(restarted, name, (run) => options?.hideInbox || halt === "promoted"
      ? run.status === "uncertain"
      : (run.receipt?.stage !== "intent-recorded" && inputs(database, run.receipt?.childSessionID ?? "") === 1))
    const id = recovered.receipt?.childSessionID ?? recovered.receipt?.sessionID
    if (!id) throw new Error(`${name} recovered without a child`)
    const users = userCount(database, id)
    restarted.kill()
    yield* Effect.promise(() => restarted.exited)
    return {
      status: recovered.status,
      stage: recovered.receipt?.stage,
      children: children(database, session.id),
      inputs: inputs(database, id),
      users,
    }
  })
}

function createSession(server: ServeHandle, directory: string) {
  return Effect.gen(function* () {
    const response = yield* Effect.promise(() => fetch(`${server.url}/api/session`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-opencode-directory": directory },
      body: JSON.stringify({
        location: { directory },
        agent: "build",
        model: { id: "test-model", providerID: "test" },
      }),
    }))
    expect(response.status).toBe(200)
    const body = (yield* Effect.promise(() => response.json())) as { data?: { id: string }; id?: string }
    const id = body.data?.id ?? body.id
    if (!id) throw new Error("session create did not return an id")
    return { id }
  })
}

function pollRun(server: ServeHandle, name: string, done: (run: RunView) => boolean) {
  return Effect.gen(function* () {
    let last = "missing"
    for (let attempt = 0; attempt < 80; attempt++) {
      yield* Effect.sleep("500 millis")
      const response = yield* Effect.promise(() =>
        fetch(`${server.url}/experimental/positronic/schedule/${name}/runs`).catch(() => undefined),
      )
      if (!response?.ok) continue
      const body = (yield* Effect.promise(() => response.json())) as { runs?: RunView[] }
      const run = body.runs?.[0]
      if (!run) continue
      last = `${run.status}/${run.receipt?.stage ?? "-"} ${run.detail ?? ""}`
      if (done(run)) return run
    }
    throw new Error(`${name} did not reach the expected state; last=${last}`)
  })
}

function userCount(path: string, sessionID: string) {
  const db = new Database(path, { readonly: true })
  const rows = db.query<{ type: string; data: string }, [string]>("SELECT type, data FROM session_message WHERE session_id = ?").all(sessionID)
  db.close()
  return rows.filter((row) => row.type === "user" || row.data.includes("\"role\":\"user\"")).length
}

function checkpoint(path: string) {
  const db = new Database(path)
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
  db.close()
}

function hideInbox(path: string, sessionID: string) {
  const db = new Database(path)
  db.query("DELETE FROM session_input WHERE session_id = ?").run(sessionID)
  db.close()
}

function children(path: string, parentID: string) {
  const db = new Database(path, { readonly: true })
  const row = db.query<{ count: number }, [string]>("SELECT COUNT(*) AS count FROM session WHERE parent_id = ?").get(parentID)
  db.close()
  return row?.count ?? 0
}

function inputs(path: string, sessionID: string) {
  const db = new Database(path, { readonly: true })
  const row = db.query<{ count: number }, [string]>("SELECT COUNT(*) AS count FROM session_input WHERE session_id = ?").get(sessionID)
  db.close()
  return row?.count ?? 0
}
