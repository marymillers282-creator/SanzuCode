/**
 * Cloudflare WARP re-arm for the Reset Token button.
 *
 * The free-usage wall is counted per network. Switching the machine onto WARP gives the next process a different
 * egress address, so the budget starts clean — but only if the tunnel is actually up before the app relaunches.
 *
 * Order matters: disconnect first (the client refuses protocol changes on a live tunnel), set the mode to `warp`
 * (normal UDP DNS proxying), set the tunnel protocol to WireGuard (UDP, not MASQUE's HTTP/3), connect, then wait for the
 * client to report Connected. Every step is best-effort: a missing client or a refused command returns `false` and the
 * caller relaunches anyway, because a reset that does nothing is worse than one that only cleared the counter.
 */

import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { promisify } from "node:util"

const run = promisify(execFile)

const CANDIDATES = [
  "C:\\Program Files\\Cloudflare\\Cloudflare WARP\\warp-cli.exe",
  "C:\\Program Files (x86)\\Cloudflare\\Cloudflare WARP\\warp-cli.exe",
]

const STEP_TIMEOUT_MS = 15_000

/** How long the client may take to report Connected before the relaunch goes ahead without it. */
const CONNECT_TIMEOUT_MS = 20_000

const POLL_MS = 500

async function resolveCli(): Promise<string | undefined> {
  const known = CANDIDATES.find((candidate) => existsSync(candidate))

  if (known) return known

  try {
    const { stdout } = await run("where.exe", ["warp-cli.exe"], { timeout: 5_000, windowsHide: true })
    const found = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0 && existsSync(line))

    return found
  } catch {
    return undefined
  }
}

async function step(cli: string, args: string[]) {
  try {
    const { stdout, stderr } = await run(cli, args, { timeout: STEP_TIMEOUT_MS, windowsHide: true })

    return `${stdout}${stderr}`
  } catch (error) {
    // A non-zero exit is normal for `disconnect` when nothing is connected; the next step decides the outcome.
    return error instanceof Error ? error.message : ""
  }
}

async function connected(cli: string) {
  const output = await step(cli, ["status"])

  return /Status update:\s*Connected/i.test(output)
}

/** Puts the machine on WARP over UDP. Resolves true once the client reports a live tunnel. */
export async function connectWarp(): Promise<boolean> {
  if (process.platform !== "win32") return false

  const cli = await resolveCli()

  if (!cli) return false

  await step(cli, ["disconnect"])
  // Rotate the tunnel keypair before reconnecting so the next session does not reuse the previous identity.
  await step(cli, ["tunnel", "rotate-keys"])
  await step(cli, ["mode", "warp"])
  await step(cli, ["tunnel", "protocol", "set", "WireGuard"])
  await step(cli, ["connect"])

  const deadline = Date.now() + CONNECT_TIMEOUT_MS

  while (Date.now() < deadline) {
    if (await connected(cli)) return true
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }

  return false
}
