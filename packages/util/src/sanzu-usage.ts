/**
 * SanzuCode token-usage baselines, shared by the app and the context plugin.
 *
 * "Reset Token" does not start a new session: the conversation stays, the context stays, only the counter goes back to
 * zero. The app's reset path (`@/sanzu/reset`) knows the session's current total, so it writes the baseline and the
 * server is told to zero the stored accounting in the same click. The plugin only listens: a commit carrying the
 * session id makes every mounted counter re-read storage and repaint.
 */

/**
 * Fired on `window` after a baseline is written, with the session id as detail. A counter for another session ignores
 * it, so an open background tab never resets along with the visible one.
 */
export const USAGE_RESET_EVENT = "sanzu:usage-reset"

/** localStorage key holding `{ [sessionID]: number }`. */
export const USAGE_BASELINE_KEY = "sanzu.usage.baseline"

type Baselines = Record<string, number>

function read(): Baselines {
  try {
    const raw = globalThis.localStorage?.getItem(USAGE_BASELINE_KEY)

    if (!raw) return {}

    const parsed: unknown = JSON.parse(raw)

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}

    const value = parsed as Baselines

    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]),
      ),
    )
  } catch {
    return {}
  }
}

function write(value: Baselines) {
  try {
    globalThis.localStorage?.setItem(USAGE_BASELINE_KEY, JSON.stringify(value))
  } catch {
    // Blocked storage only costs persistence; the commit event still updates the live counter.
  }
}

/** The token total this session was reset at, or 0 when it was never reset. */
export function usageBaseline(sessionID: string) {
  return read()[sessionID] ?? 0
}

/** Marks `total` as the session's new zero and repaints every mounted counter. */
export function resetUsage(sessionID: string, total: number) {
  write({ ...read(), [sessionID]: total })

  globalThis.dispatchEvent?.(new CustomEvent(USAGE_RESET_EVENT, { detail: sessionID }))
}

/** Drops the baseline for a session, used when a compaction makes the stored total meaningless. */
export function clearUsageBaseline(sessionID: string) {
  const next = read()

  if (!(sessionID in next)) return

  delete next[sessionID]
  write(next)
}
