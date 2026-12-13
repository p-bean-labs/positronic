/** @jsxImportSource @opentui/solid */
/**
 * Reproducer for #26560 — TUI crashes with
 *   `TypeError: undefined is not an object (evaluating 'f.data.map')`
 * when entering a session whose messages endpoint returns a non-2xx.
 * The failure path is `sync.tsx#sync.session.sync` reading
 * `messages.data!` while the SDK leaves `data` undefined on error.
 */
import { describe, expect, test } from "bun:test"
import { tmpdir } from "../../../fixture/fixture"
import { directory, json, mount } from "./sync-fixture"

const sessionID = "ses_undef"

describe("tui sync (#26560)", () => {
  test("preserves legacy user model and variant when the V2 projection has the same message", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const session = { id: sessionID, title: "Legacy", time: { created: 0, updated: 0 }, version: "1", directory, project_id: "proj_test" }
    const user = { id: "msg_user", sessionID, role: "user", time: { created: 1 }, agent: "build", model: { providerID: "beta", modelID: "beta-model", variant: "careful" } }
    const { app, sync } = await mount((url) => {
      if (url.pathname === `/session/${sessionID}`) return json(session)
      if (url.pathname === `/session/${sessionID}/message`) return json([{ info: user, parts: [] }])
      if (url.pathname === `/api/session/${sessionID}/message`) return json({ data: [{ id: user.id, type: "user", time: user.time, text: "hello" }] })
      if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
      if (url.pathname === "/session") return json([session])
    }, tmp.path)
    try {
      await sync.session.sync(sessionID)
      expect(sync.data.message[sessionID]?.[0]).toMatchObject({ role: "user", agent: "build", model: user.model })
    } finally {
      app.renderer.destroy()
    }
  })
  test("hydrates text from a V2-only session", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const session = { id: sessionID, title: "V2", time: { created: 0, updated: 0 }, version: "1.14.42", directory, project_id: "proj_test" }
    const { app, sync } = await mount((url) => {
      if (url.pathname === `/session/${sessionID}`) return json(session)
      if (url.pathname === `/session/${sessionID}/message`) return json([])
      if (url.pathname === `/api/session/${sessionID}/message`) return json({ data: [
        { id: "msg_user", type: "user", time: { created: 1 }, text: "hello" },
        { id: "msg_assistant", type: "assistant", time: { created: 2 }, content: [{ id: "prt_answer", type: "text", text: "world" }] },
      ] })
      if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
      if (url.pathname === "/session") return json([session])
      return undefined
    }, tmp.path)
    try {
      await sync.session.sync(sessionID)
      expect(sync.data.message[sessionID]?.map((message) => message.sessionID)).toEqual([sessionID, sessionID])
      expect(sync.data.part.msg_user?.[0]).toMatchObject({ type: "text", text: "hello" })
      expect(sync.data.part.msg_assistant?.[0]).toMatchObject({ type: "text", text: "world" })
    } finally {
      app.renderer.destroy()
    }
  })
  test("loads an older V2 page into the bounded session window", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const session = { id: sessionID, title: "pages", time: { created: 0, updated: 0 }, version: "1.14.42", directory, project_id: "proj_test" }
    const { app, sync } = await mount((url) => {
      if (url.pathname === `/session/${sessionID}`) return json(session)
      if (url.pathname === `/session/${sessionID}/message`) return json([])
      if (url.pathname === `/api/session/${sessionID}/message`) {
        if (url.searchParams.get("cursor") === "older") return json({ data: [{ id: "msg_old", type: "user", time: { created: 1 }, text: "old" }], cursor: {} })
        return json({ data: [{ id: "msg_new", type: "user", time: { created: 2 }, text: "new" }], cursor: { next: "older" } })
      }
      if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
      if (url.pathname === "/session") return json([session])
      return undefined
    }, tmp.path)
    try {
      await sync.session.sync(sessionID)
      await expect(sync.session.previous(sessionID)).resolves.toBe(true)
      expect(sync.session.history(sessionID)?.map((row) => row.info.id)).toEqual(["msg_old"])
      expect(sync.session.history(sessionID)?.[0].parts[0]).toMatchObject({ text: "old" })
      await expect(sync.session.previous(sessionID)).resolves.toBe(false)
    } finally {
      app.renderer.destroy()
    }
  })
  test("merges older legacy and V2 pages without duplicates or gaps", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const session = {
      id: sessionID,
      title: "mixed pages",
      time: { created: 0, updated: 0 },
      version: "1.14.42",
      directory,
      project_id: "proj_test",
    }
    const latest = {
      id: "msg_latest",
      sessionID,
      role: "user",
      time: { created: 10 },
      agent: "build",
      model: { providerID: "beta", modelID: "beta-model" },
    }
    const shared = {
      id: "msg_shared",
      sessionID,
      role: "user",
      time: { created: 2 },
      agent: "legacy",
      model: { providerID: "legacy", modelID: "legacy-model" },
    }
    const previousLimits: number[] = []
    const { app, sync } = await mount((url) => {
      if (url.pathname === `/session/${sessionID}`) return json(session)
      if (url.pathname === `/session/${sessionID}/message`) {
        if (url.searchParams.has("before")) previousLimits.push(Number(url.searchParams.get("limit")))
        if (url.searchParams.get("before") === "legacy-older") {
          return json(
            [
              {
                info: { ...shared, time: { created: 2 } },
                parts: [
                  { id: "prt_shared_legacy", sessionID, messageID: shared.id, type: "text", text: "legacy shared" },
                ],
              },
              {
                info: {
                  id: "msg_legacy_old",
                  sessionID,
                  role: "user",
                  time: { created: 1 },
                  agent: "legacy",
                  model: { providerID: "legacy", modelID: "legacy-model" },
                },
                parts: [],
              },
            ],
            { headers: { "x-next-cursor": "legacy-older-2" } },
          )
        }
        if (url.searchParams.get("before") === "legacy-older-2") {
          return json([
            {
              info: {
                id: "msg_legacy_older",
                sessionID,
                role: "user",
                time: { created: 0 },
                agent: "legacy",
                model: { providerID: "legacy", modelID: "legacy-model" },
              },
              parts: [],
            },
          ])
        }
        return json([{ info: latest, parts: [] }], { headers: { "x-next-cursor": "legacy-older" } })
      }
      if (url.pathname === `/api/session/${sessionID}/message`) {
        const cursor = url.searchParams.get("cursor")
        if (cursor) previousLimits.push(Number(url.searchParams.get("limit")))
        if (cursor === "v2-older") {
          return json({
            data: [
              { id: shared.id, type: "user", time: { created: 2 }, text: "v2 shared" },
              {
                id: "msg_v2_old",
                type: "assistant",
                time: { created: 3 },
                content: [{ id: "prt_v2_old", type: "text", text: "v2 old" }],
              },
            ],
            cursor: { next: "v2-older-2" },
          })
        }
        if (cursor === "v2-older-2") {
          return json({
            data: [{ id: "msg_v2_older", type: "user", time: { created: -1 }, text: "v2 older" }],
            cursor: {},
          })
        }
        return json({
          data: [{ id: latest.id, type: "user", time: latest.time, text: "latest" }],
          cursor: { next: "v2-older" },
        })
      }
      if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`)
        return json([])
      if (url.pathname === "/session") return json([session])
      return undefined
    }, tmp.path)
    try {
      await sync.session.sync(sessionID)
      await expect(sync.session.previous(sessionID)).resolves.toBe(true)
      expect(sync.session.history(sessionID)?.map((row) => row.info.id)).toEqual(["msg_shared", "msg_v2_old"])
      expect(sync.session.history(sessionID)?.[0].parts.map((part) => part.id)).toEqual(["prt_shared_legacy"])
      expect(sync.session.history(sessionID)?.[1].parts[0]).toMatchObject({ type: "text", text: "v2 old" })
      expect(Object.keys(sync.data.part)).toEqual(["msg_latest"])
      expect(previousLimits).toEqual([15, 15])
      await expect(sync.session.previous(sessionID)).resolves.toBe(true)
      expect(sync.session.history(sessionID)?.map((row) => row.info.id)).toEqual(["msg_legacy_old"])
      await expect(sync.session.previous(sessionID)).resolves.toBe(true)
      expect(sync.session.history(sessionID)?.map((row) => row.info.id)).toEqual(["msg_v2_older", "msg_legacy_older"])
      await expect(sync.session.previous(sessionID)).resolves.toBe(false)
      await expect(sync.session.newer(sessionID)).resolves.toBe(true)
      expect(sync.session.history(sessionID)?.map((row) => row.info.id)).toEqual(["msg_legacy_old"])
      const transcript = await sync.session.transcript(sessionID)
      expect(transcript.map((row) => row.info.id)).toEqual([
        "msg_v2_older", "msg_legacy_older", "msg_legacy_old", "msg_shared", "msg_v2_old", "msg_latest",
      ])
    } finally {
      app.renderer.destroy()
    }
  })
  test("keeps both history cursors unchanged when one source fails", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const session = {
      id: sessionID,
      title: "retry page",
      time: { created: 0, updated: 0 },
      version: "1.14.42",
      directory,
      project_id: "proj_test",
    }
    let legacyAttempts = 0
    let v2Attempts = 0
    const { app, sync } = await mount((url) => {
      if (url.pathname === `/session/${sessionID}`) return json(session)
      if (url.pathname === `/session/${sessionID}/message`) {
        const before = url.searchParams.get("before")
        if (before === "legacy-older") {
          legacyAttempts++
          return json([
            {
              info: {
                id: "msg_older",
                sessionID,
                role: "user",
                time: { created: 1 },
                agent: "legacy",
                model: { providerID: "legacy", modelID: "legacy-model" },
              },
              parts: [],
            },
          ])
        }
        return json(
          [
            {
              info: {
                id: "msg_latest",
                sessionID,
                role: "user",
                time: { created: 2 },
                agent: "legacy",
                model: { providerID: "legacy", modelID: "legacy-model" },
              },
              parts: [{ id: "prt_latest", sessionID, messageID: "msg_latest", type: "text", text: "confirmed" }],
            },
          ],
          { headers: { "x-next-cursor": "legacy-older" } },
        )
      }
      if (url.pathname === `/api/session/${sessionID}/message`) {
        const cursor = url.searchParams.get("cursor")
        if (cursor === "v2-older") {
          v2Attempts++
          return v2Attempts === 1
            ? json({}, { status: 500 })
            : json({ data: [{ id: "msg_older", type: "user", time: { created: 1 }, text: "older" }], cursor: {} })
        }
        return json({
          data: [{ id: "msg_latest", type: "user", time: { created: 2 }, text: "latest" }],
          cursor: { next: "v2-older" },
        })
      }
      if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`)
        return json([])
      if (url.pathname === "/session") return json([session])
      return undefined
    }, tmp.path)
    try {
      await sync.session.sync(sessionID)
      expect(sync.data.part.msg_latest?.[0]).toMatchObject({ type: "text", text: "confirmed" })
      await expect(sync.session.previous(sessionID)).rejects.toBeDefined()
      expect(sync.data.message[sessionID]?.map((message) => message.id)).toEqual(["msg_latest"])
      expect(sync.data.part.msg_latest?.[0]).toMatchObject({ type: "text", text: "confirmed" })
      await expect(sync.session.previous(sessionID)).resolves.toBe(true)
      expect(legacyAttempts).toBe(2)
      expect(v2Attempts).toBe(2)
      expect(sync.session.history(sessionID)?.map((row) => row.info.id)).toEqual(["msg_older"])
    } finally {
      app.renderer.destroy()
    }
  })
  test("a failed V2 request preserves confirmed history and can be retried", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")
    const session = { id: sessionID, title: "retry", time: { created: 0, updated: 0 }, version: "1.14.42", directory, project_id: "proj_test" }
    let attempts = 0
    const { app, sync } = await mount((url) => {
      if (url.pathname === `/session/${sessionID}`) return json(session)
      if (url.pathname === `/session/${sessionID}/message`) return json([])
      if (url.pathname === `/api/session/${sessionID}/message`) return ++attempts === 1 ? json({}, { status: 500 }) : json({ data: [] })
      if (url.pathname === `/session/${sessionID}/todo` || url.pathname === `/session/${sessionID}/diff`) return json([])
      if (url.pathname === "/session") return json([session])
      return undefined
    }, tmp.path)
    try {
      sync.set("message", sessionID, [
        {
          id: "msg_existing",
          sessionID,
          role: "user",
          time: { created: 1 },
          agent: "",
          model: { providerID: "", modelID: "" },
        },
      ])
      await expect(sync.session.sync(sessionID)).rejects.toBeDefined()
      expect(sync.data.message[sessionID]?.[0]?.id).toBe("msg_existing")
      await expect(sync.session.sync(sessionID)).resolves.toBeUndefined()
      expect(attempts).toBe(2)
    } finally {
      app.renderer.destroy()
    }
  })
  test("a failed messages request remains retryable", async () => {
    await using tmp = await tmpdir()
    await Bun.write(`${tmp.path}/kv.json`, "{}")

    const sessionPayload = {
      id: sessionID,
      title: "broken",
      time: { created: 0, updated: 0 },
      version: "1.14.42",
      directory,
      project_id: "proj_test",
    }
    let attempts = 0
    const { app, sync } = await mount((url) => {
      if (url.pathname === `/session/${sessionID}`) return json(sessionPayload)
      if (url.pathname === `/session/${sessionID}/message`) return ++attempts === 1 ? json({}, { status: 500 }) : json([])
      if (url.pathname === `/session/${sessionID}/todo`) return json([])
      if (url.pathname === `/session/${sessionID}/diff`) return json([])
      if (url.pathname === "/session") return json([sessionPayload])
      return undefined
    }, tmp.path)

    try {
      await expect(sync.session.sync(sessionID)).rejects.toBeDefined()
      await expect(sync.session.sync(sessionID)).resolves.toBeUndefined()
      expect(attempts).toBe(2)
    } finally {
      app.renderer.destroy()
    }
  })
})
