import { Database } from "bun:sqlite"
import { expect } from "bun:test"
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises"
import { realpathSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import { ScheduleStore } from "@positronic/schedule/store"
import { cliIt } from "../lib/cli-process"

cliIt.live(
  "fixed shell shutdown stops the live process and does not spawn again",
  (fixture) =>
    Effect.gen(function* () {
      const home = join(fixture.home, ".positronic")
      const env = { POSITRONIC_HOME: home, POSITRONIC_PROJECTS: fixture.home }
      yield* Effect.promise(() => mkdir(home, { recursive: true }))
      yield* Effect.promise(() => writeFile(join(home, "policy.json"), JSON.stringify({ trust: "full" })))
      const created = yield* fixture.opencode.spawn(
        ["projects", "create", "fixed-shell-shutdown", "--skip-git", "--format", "json"],
        { env, cwd: fixture.home },
      )
      fixture.opencode.expectExit(created, 0, "projects create")
      const project = JSON.parse(created.stdout) as { projectKey: string; projectRoot: string }
      const directory = realpathSync(project.projectRoot)
      const name = "shell-shutdown"
      const store = new ScheduleStore({ home })
      const definition = yield* Effect.promise(() => Effect.runPromise(store.create({
        name,
        kind: "once",
        runAt: Date.now() + 1_000,
        trigger: "fixed_shell",
        action: "shell",
        command: "sleep 45",
        shell: "/bin/sh",
        projectKey: project.projectKey,
        projectPath: directory,
        location: directory,
        directory,
        deadlineMs: 60_000,
      })))
      yield* Effect.promise(() => Effect.runPromise(store.approveShell(name, definition.schedule)))

      const server = yield* fixture.opencode.serve({ port: 0, env, cwd: directory })
      const running = yield* pollRun(home, (run) => run.status === "running")
      const receipt = yield* readReceipt(home, running.id)
      expect(receipt.state).toBe("running")
      expect(receipt.pid).toBeGreaterThan(0)
      expect(alive(receipt.pid!)).toBe(true)

      server.kill()
      yield* Effect.promise(() => server.exited)
      expect(alive(receipt.pid!)).toBe(false)
      const stopped = yield* readReceipt(home, running.id)
      expect(stopped.state === "cancelled" || stopped.state === "uncertain").toBe(true)
      if (stopped.state === "cancelled") expect(stopped.reason).toBe("shutdown")
      const before = yield* receiptIds(home)

      const recovered = yield* fixture.opencode.serve({ port: 0, env, cwd: directory })
      const settled = yield* pollRun(home, (run) => run.id === running.id && run.status !== "running")
      const after = yield* receiptIds(home)
      expect(after).toEqual(before)
      const again = yield* readReceipt(home, running.id)
      expect(again.state === "cancelled" || again.state === "uncertain").toBe(true)
      expect(alive(receipt.pid!)).toBe(false)
      expect(settled.status === "skipped" || settled.status === "uncertain").toBe(true)
      expect(readRuns(home)).toHaveLength(1)
      recovered.kill()
      yield* Effect.promise(() => recovered.exited)
    }),
  180_000,
)

type RunRow = { id: string; status: string; detail: string | null }
type ReceiptFile = { state: string; pid?: number; reason?: string }

function readRuns(home: string): RunRow[] {
  const db = new Database(join(home, "schedules", "schedules.sqlite"), { readonly: true })
  try {
    return db.query<RunRow, []>("SELECT id, status, detail FROM schedule_runs").all()
  } finally {
    db.close()
  }
}

function pollRun(home: string, ready: (run: RunRow) => boolean) {
  return Effect.gen(function* () {
    for (let attempt = 0; attempt < 50; attempt++) {
      const runs = readRuns(home)
      const match = runs.find(ready)
      if (match) return match
      yield* Effect.promise(() => Bun.sleep(500))
    }
    throw new Error(`schedule run was not ready: ${JSON.stringify(readRuns(home))}`)
  })
}

function readReceipt(home: string, id: string) {
  return Effect.promise(async () => JSON.parse(await readFile(join(home, "shell-jobs", `${id}.json`), "utf8")) as ReceiptFile)
}

function receiptIds(home: string) {
  return Effect.promise(async () => (await readdir(join(home, "shell-jobs"))).filter((name) => name.endsWith(".json")).sort())
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
