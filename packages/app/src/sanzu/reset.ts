/**
 * One reset path for the dock, the command palette and anything else that asks for a fresh budget.
 *
 * The counter is rebased first so the number drops the moment the operator clicks, then the server is told to zero the
 * stored accounting, then the app relaunches. The relaunch is not decoration: the free-message gate lives in persisted
 * client state and in the elected server process, so only a fresh process clears both and hands back a usable budget.
 */

import type { SessionMessageInfo } from "@opencode/client"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import { resetUsage } from "@opencode/util/sanzu-usage"

/** Delay between the reset and the relaunch, long enough for the dock's status pill to be readable. */
const RESTART_DELAY_MS = 900

/** The token total the context counter draws: every counter of the step, after the last completed compaction. */
export function usageTotal(messages: ReadonlyArray<SessionMessageInfo>, boundary: string | undefined) {
  const message = lastAssistantWithUsage(messages, boundary)

  if (!message) return 0

  return (
    message.tokens.input +
    message.tokens.output +
    message.tokens.reasoning +
    message.tokens.cache.read +
    message.tokens.cache.write
  )
}

/**
 * Rebases `sessionID` to zero and restarts the app.
 *
 * `request` is the server call that zeroes the stored totals; it is deliberately fire-and-forget because the relaunch
 * re-reads the database anyway, and a failed call must not leave the operator staring at a click that did nothing.
 */
export function resetSanzuUsage(input: {
  sessionID: string
  messages: ReadonlyArray<SessionMessageInfo>
  boundary: string | undefined
  request: () => Promise<unknown>
  restart: () => Promise<void>
}) {
  resetUsage(input.sessionID, usageTotal(input.messages, input.boundary))

  void input.request().catch(() => undefined)

  return new Promise<void>((resolve) => {
    setTimeout(() => {
      void input.restart().finally(resolve)
    }, RESTART_DELAY_MS)
  })
}
