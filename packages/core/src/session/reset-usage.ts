/**
 * Resets a session's token accounting at the source.
 *
 * "Reset Token" used to rebase the counter the renderer draws, which made the number read zero while the session row,
 * the message rows and the usage events still carried the old total. This zeroes the stored counters too, then
 * republishes `session.usage.updated` so every connected client re-reads the row instead of trusting a cached total.
 *
 * History, parts and context are untouched: the conversation survives, only the accounting restarts.
 */

export * as SessionUsageReset from "./reset-usage.js"

import { eq, sql } from "drizzle-orm"
import { Effect } from "effect"
import { Money } from "@opencode/schema/money"
import { Bus } from "../bus.js"
import { Database } from "../database/database.js"
import { SessionEvent } from "./event.js"
import type { SessionSchema } from "./schema.js"
import { SessionTable } from "./sql.js"

const ZERO = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } as const

export const reset = Effect.fn("SessionUsageReset.reset")(function* (sessionID: SessionSchema.ID) {
  const db = (yield* Database.Service).db
  const bus = yield* Bus.Service

  const exists = yield* db
    .select({ id: SessionTable.id })
    .from(SessionTable)
    .where(eq(SessionTable.id, sessionID))
    .get()
    .pipe(Effect.orDie)

  if (!exists) return undefined

  yield* db
    .update(SessionTable)
    .set({
      cost: 0,
      tokens_input: 0,
      tokens_output: 0,
      tokens_reasoning: 0,
      tokens_cache_read: 0,
      tokens_cache_write: 0,
    })
    .where(eq(SessionTable.id, sessionID))
    .run()
    .pipe(Effect.orDie)

  // The visible counter reads the last assistant message's `tokens`, so the rows have to carry the zero too. Only rows
  // that already have a usage object are rewritten; a message without one is a shape we leave alone.
  yield* db
    .run(
      sql`
        UPDATE session_message
        SET data = json_set(
          data,
          '$.tokens.input', 0,
          '$.tokens.output', 0,
          '$.tokens.reasoning', 0,
          '$.tokens.cache.read', 0,
          '$.tokens.cache.write', 0,
          '$.cost', 0
        )
        WHERE session_id = ${sessionID}
          AND type IN ('assistant', 'compaction')
          AND json_type(data, '$.tokens') = 'object'
      `,
    )
    .pipe(Effect.orDie)

  yield* bus.publish(SessionEvent.UsageUpdated, {
    sessionID,
    cost: Money.USD.zero,
    tokens: ZERO,
  })

  return { cost: Money.USD.zero, tokens: ZERO }
})
