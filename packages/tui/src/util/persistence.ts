import path from "path"
import { appendFile, mkdir, realpath, rename, rm, writeFile } from "fs/promises"
import { Flock } from "@opencode-ai/core/util/flock"

export function readText(filePath: string) {
  return Bun.file(filePath).text()
}

export function readJson<T>(filePath: string) {
  return Bun.file(filePath).json() as Promise<T>
}

export async function writeText(filePath: string, content: string) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await Bun.write(filePath, content)
}

export async function appendText(filePath: string, content: string) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await appendFile(filePath, content)
}

export function writeJsonAtomic(filePath: string, value: unknown) {
  return writeTextAtomic(filePath, JSON.stringify(value))
}

async function writeTextAtomic(filePath: string, content: string) {
  await mkdir(path.dirname(filePath), { recursive: true })
  const temporary = `${filePath}.${crypto.randomUUID()}.tmp`
  await writeFile(temporary, content, { flag: "wx", mode: 0o600 })
    .catch(async (error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") await rm(temporary, { force: true }).catch(() => undefined)
      throw error
    })
  await rename(temporary, filePath).catch(async (error) => {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  })
}

const writes = new Map<string, Promise<unknown>>()

export function updateJsonl<T, R>(file: string, parse: (text: string) => T[], update: (rows: T[]) => R) {
  const requested = path.resolve(file)
  const previous = writes.get(requested)
  const task = (previous ?? Promise.resolve()).catch(() => undefined).then(async () => {
    await mkdir(path.dirname(requested), { recursive: true })
    const dir = await realpath(path.dirname(requested))
    const filePath = path.join(dir, path.basename(requested))
    return Flock.withLock(filePath, async () => {
      const text = await readText(filePath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return ""
        throw error
      })
      const rows = parse(text)
      const result = update(rows)
      const output = rows.map((row) => JSON.stringify(row) + "\n").join("")
      if (output !== text) await writeTextAtomic(filePath, output)
      return { rows, result }
    }, { dir: path.join(dir, "locks") })
  })
  writes.set(requested, task)
  return task.finally(() => {
    if (writes.get(requested) === task) writes.delete(requested)
  })
}

export function parseJsonl<T>(text: string, valid: (record: unknown) => record is T) {
  return text.split("\n").flatMap((line) => {
    if (!line.trim()) return []
    try {
      const record: unknown = JSON.parse(line)
      return valid(record) ? [record] : []
    } catch {
      return []
    }
  })
}
