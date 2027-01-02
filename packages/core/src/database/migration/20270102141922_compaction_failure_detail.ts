import { Effect } from "effect"
import type { DatabaseMigration } from "../migration"

export default {
  id: "20270102141922_compaction_failure_detail",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`ALTER TABLE \`session_operation\` ADD \`detail\` text;`)
    })
  },
} satisfies DatabaseMigration.Migration
