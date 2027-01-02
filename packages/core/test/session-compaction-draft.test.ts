import { describe, expect, test } from "bun:test"
import { Cache } from "../src/session/compaction-draft"

describe("compaction draft retention", () => {
  test("keeps complete UTF-8 characters and expires from terminal time", () => {
    let now = 100
    const cache = new Cache({ ttl: 10, draftBytes: 5, totalBytes: 20 }, () => now)
    const handle = cache.begin("session", "op")
    cache.prepare("op", handle, "abc😀z", 105)
    cache.finish("op", handle, true)
    expect(cache.read("session", "op")).toEqual({ text: "abc", excerpt: true })
    expect(cache.read("other", "op")).toBeUndefined()
    now = 114
    expect(cache.read("session", "op")?.text).toBe("abc")
    now = 115
    expect(cache.read("session", "op")).toBeUndefined()
  })

  test("evicts expired and oldest drafts under byte pressure", () => {
    let now = 0
    const cache = new Cache({ ttl: 10, draftBytes: 4, totalBytes: 6 }, () => now)
    const first = cache.begin("a", "first")
    cache.prepare("first", first, "1234", now)
    cache.finish("first", first, true)
    const second = cache.begin("b", "second")
    cache.prepare("second", second, "5678", now)
    cache.finish("second", second, true)
    expect(cache.read("a", "first")).toBeUndefined()
    expect(cache.read("b", "second")?.text).toBe("5678")
    now = 10
    const third = cache.begin("c", "third")
    cache.prepare("third", third, "ab", now)
    expect(cache.read("b", "second")).toBeUndefined()
    expect(cache.read("c", "third")?.text).toBe("ab")
  })

  test("drops failed preparation and prevents recreation after session deletion", () => {
    const cache = new Cache({ ttl: 100, draftBytes: 100, totalBytes: 100 }, () => 0)
    const first = cache.begin("a", "first")
    cache.prepare("first", first, "draft", 0)
    cache.finish("first", first, false)
    expect(cache.read("a", "first")).toBeUndefined()
    const second = cache.begin("a", "second")
    cache.prepare("second", second, "draft", 0)
    cache.deleteSession("a")
    cache.prepare("second", second, "again", 0)
    cache.finish("second", second, true)
    expect(cache.read("a", "second")).toBeUndefined()
  })

  test("releases expired text without a subsequent read", async () => {
    const cache = new Cache({ ttl: 10, draftBytes: 100, totalBytes: 100 })
    const handle = cache.begin("session", "op")
    cache.prepare("op", handle, "draft", Date.now())
    cache.finish("op", handle, true)
    await Bun.sleep(30)
    expect(Reflect.get(cache, "entries").size).toBe(0)
  })
})
