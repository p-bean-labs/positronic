import { Effect } from "effect"
import type { DatabaseMigration } from "../migration"

export default {
  id: "20261215202845_session_operation",
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`session_operation\` (
          \`id\` text PRIMARY KEY,
          \`session_id\` text NOT NULL,
          \`kind\` text NOT NULL,
          \`state\` text NOT NULL,
          \`cause\` text,
          \`message_id\` text,
          \`params\` text NOT NULL,
          \`authority\` text NOT NULL,
          \`owner\` text NOT NULL,
          \`drain\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          \`time_completed\` integer,
          CONSTRAINT \`fk_session_operation_session_id_session_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`CREATE INDEX \`session_operation_session_idx\` ON \`session_operation\` (\`session_id\`);`)
      yield* tx.run(`CREATE INDEX \`session_operation_state_idx\` ON \`session_operation\` (\`state\`);`)
    })
  },
} satisfies DatabaseMigration.Migration
