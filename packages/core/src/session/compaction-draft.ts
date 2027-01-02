export * as CompactionDraft from "./compaction-draft"

/** An in-process, byte-bounded store for terminal compaction drafts. */
export class Cache {
  private readonly entries = new Map<string, {
    sessionID: string
    text: string
    excerpt: boolean
    bytes: number
    expires: number
  }>()
  private readonly active = new Map<string, { sessionID: string; valid: boolean }>()

  constructor(
    private readonly limits: { ttl: number; draftBytes: number; totalBytes: number },
    private readonly now: () => number = Date.now,
  ) {}

  /** A handle is invalidated by session deletion, even if the run continues. */
  begin(sessionID: string, operationID: string) {
    const handle = { sessionID, valid: true }
    this.active.set(operationID, handle)
    return handle
  }

  prepare(operationID: string, handle: { sessionID: string; valid: boolean }, text: string, terminalTime: number) {
    if (!handle.valid || this.active.get(operationID) !== handle || !text.trim()) return
    const limit = Math.min(this.limits.draftBytes, this.limits.totalBytes)
    const encoder = new TextEncoder()
    const encoded = encoder.encode(text)
    const prefix = encoded.length <= limit ? text : new TextDecoder().decode(encoded.subarray(0, limit), { stream: true })
    const bytes = encoder.encode(prefix).length
    if (!bytes) return
    this.prune()
    this.entries.delete(operationID)
    while ([...this.entries.values()].reduce((sum, entry) => sum + entry.bytes, 0) + bytes > this.limits.totalBytes) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
    this.entries.set(operationID, {
      sessionID: handle.sessionID,
      text: prefix,
      excerpt: bytes < encoded.length,
      bytes,
      expires: terminalTime + this.limits.ttl,
    })
  }

  read(sessionID: string, operationID: string) {
    this.prune()
    const entry = this.entries.get(operationID)
    if (!entry || entry.sessionID !== sessionID) return
    return { text: entry.text, excerpt: entry.excerpt }
  }

  finish(operationID: string, handle: { sessionID: string; valid: boolean }, retain: boolean) {
    if (this.active.get(operationID) !== handle) return
    this.active.delete(operationID)
    if (!retain) this.entries.delete(operationID)
  }

  deleteSession(sessionID: string) {
    for (const handle of this.active.values()) if (handle.sessionID === sessionID) handle.valid = false
    for (const [id, entry] of this.entries) if (entry.sessionID === sessionID) this.entries.delete(id)
  }

  private prune() {
    for (const [id, entry] of this.entries) if (entry.expires <= this.now()) this.entries.delete(id)
  }
}
