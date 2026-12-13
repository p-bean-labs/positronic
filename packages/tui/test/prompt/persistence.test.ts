import { expect, test } from "bun:test"
import path from "path"
import { mkdirSync } from "fs"
import { mkdtemp, rm, readdir, rmdir } from "fs/promises"
import { tmpdir } from "os"
import { appendText, readJson, readText, updateJsonl, writeJsonAtomic, writeText } from "../../src/util/persistence"
import { Flock } from "@opencode-ai/core/util/flock"
import { MAX_HISTORY_ENTRIES, parsePromptHistory } from "../../src/prompt/history"

test("persistence creates parent directories and supports text, append, and JSON", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "opencode-tui-persistence-"))
  try {
    const textPath = path.join(root, "nested", "state.jsonl")
    await writeText(textPath, "one\n")
    await appendText(textPath, "two\n")
    expect(await readText(textPath)).toBe("one\ntwo\n")

    const jsonPath = path.join(root, "other", "state.json")
    await writeJsonAtomic(jsonPath, { value: 1 })
    expect(await readJson<{ value: number }>(jsonPath)).toEqual({ value: 1 })
    await writeJsonAtomic(jsonPath, { value: 2 })
    expect(await readJson<{ value: number }>(jsonPath)).toEqual({ value: 2 })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("serializes JSONL repair, append and retention across processes", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "opencode-tui-jsonl-"))
  try {
    const file = path.join(root, "prompt-history.jsonl")
    const initial = Array.from({ length: 48 }, (_, index) => ({ input: `initial-${index}`, parts: [] }))
    await Bun.write(file, initial.map((row) => JSON.stringify(row)).join("\n") + '\ncorrupt\nnull\n{"input":1}\n')
    const lease = await Flock.acquire(file, { dir: path.join(root, "locks") })
    const repair = updateJsonl(file, parsePromptHistory, () => {})
    const script = `
      import { updateJsonl } from "./src/util/persistence";
      import { mergePromptHistory, parsePromptHistory } from "./src/prompt/history";
      const [file, name] = Bun.argv.slice(1);
      for (let index = 0; index < 6; index++) {
        const entry = { input: name + "-" + index, parts: [] };
        await updateJsonl(file, parsePromptHistory, (rows) =>
          rows.splice(0, rows.length, ...mergePromptHistory(rows, [entry, entry])));
      }
    `
    const children = ["left", "right"].map((name) => Bun.spawn([process.execPath, "-e", script, file, name], {
      stdout: "ignore", stderr: "inherit",
    }))
    await lease.release()
    await repair
    expect(await Promise.all(children.map((process) => process.exited))).toEqual([0, 0])

    const raw = await readText(file)
    const inputs = parsePromptHistory(raw).map((row) => row.input)
    expect(raw.trim().split("\n")).toHaveLength(MAX_HISTORY_ENTRIES)
    expect(inputs.slice(0, 38)).toEqual(initial.slice(10).map((row) => row.input))
    for (const name of ["left", "right"]) {
      expect(inputs.filter((input) => input.startsWith(name))).toEqual(
        Array.from({ length: 6 }, (_, index) => `${name}-${index}`),
      )
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a failed atomic replacement cleans its temporary and the next transaction can commit", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "opencode-tui-jsonl-"))
  try {
    const file = path.join(root, "prompt-history.jsonl")
    const blocked = updateJsonl(file, parsePromptHistory, (rows) => {
      mkdirSync(file)
      rows.push({ input: "failed", parts: [] })
    })
    const recovered = blocked.catch(async () => {
      expect((await readdir(root)).sort()).toEqual(["locks", "prompt-history.jsonl"])
      await rmdir(file)
      return updateJsonl(file, parsePromptHistory, (rows) => rows.push({ input: "saved", parts: [] }))
    })
    await expect(blocked).rejects.toThrow()
    await recovered
    expect(parsePromptHistory(await readText(file))).toEqual([{ input: "saved", parts: [] }])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
