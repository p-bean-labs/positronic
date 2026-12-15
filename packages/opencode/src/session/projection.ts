import { Database } from "@opencode-ai/core/database/database"
import { SessionInput } from "@opencode-ai/core/session/input"
import { SessionMessageTable } from "@opencode-ai/core/session/sql"
import { eq, sql } from "drizzle-orm"
import { Effect } from "effect"
import { SessionID } from "./schema"

type DatabaseService = Database.Interface["db"]

/**
 * Durable evidence that a Session already runs on the V2 projection.
 *
 * The projected messages and the admitted-but-not-promoted inbox inputs are
 * both written by the V2 runner, so either one proves the legacy `message`
 * table is not the applicable window. A shared session identity, an empty
 * legacy page or auxiliary legacy rows are not evidence on their own.
 */
export const v2 = Effect.fn("SessionProjection.v2")(function* (db: DatabaseService, sessionID: SessionID) {
  const [messages, pending] = yield* Effect.all(
    [
      db
        .select({ count: sql<number>`count(*)` })
        .from(SessionMessageTable)
        .where(eq(SessionMessageTable.session_id, sessionID))
        .get()
        .pipe(Effect.orDie),
      SessionInput.countPending(db, sessionID),
    ],
    { concurrency: "unbounded" },
  )
  return { messages: messages?.count ?? 0, pending }
})

export * as SessionProjection from "./projection"
