/**
 * Sanzu background colour.
 *
 * One colour drives the whole background ramp. The deep/base tokens take the colour itself; the four raised layers are
 * mixed a few percent toward white or black depending on the colour's own lightness, so cards stay distinguishable
 * without a second setting. Only the colour is persisted, and only in `localStorage` — the tokens are written inline on
 * `<html>`, which outranks both `:root` and the dark-scheme block, so a theme switch does not wipe the choice.
 */

import { createStore } from "solid-js/store"

const KEY = "sanzu.appearance.background"

/** Tokens the colour owns. The layer ramp is derived, not stored. */
const TOKENS = [
  "--v2-background-bg-deep",
  "--v2-background-bg-base",
  "--v2-background-bg-layer-01",
  "--v2-background-bg-layer-02",
  "--v2-background-bg-layer-03",
  "--v2-background-bg-layer-04",
] as const

/** Layer ramp: [token, colour share]. The remainder is mixed toward white or black. */
const RAMP = [
  ["--v2-background-bg-layer-01", 94],
  ["--v2-background-bg-layer-02", 88],
  ["--v2-background-bg-layer-03", 81],
  ["--v2-background-bg-layer-04", 74],
] as const

export type AppearanceState = {
  /** `undefined` means the active theme owns the background. */
  color: string | undefined
  panelOpen: boolean
}

const HEX = /^#[0-9a-f]{6}$/i

const clampByte = (value: number) => Math.min(255, Math.max(0, Math.round(value)))

/** Relative luminance of a `#rrggbb` colour, 0 dark to 1 light. */
function luminance(color: string) {
  const channel = (offset: number) => {
    const value = parseInt(color.slice(offset, offset + 2), 16) / 255

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }

  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/** Slight hue-shifted shade used for the raised layers; keeps cards readable on both light and dark picks. */
function mix(color: string, share: number) {
  const target = luminance(color) < 0.5 ? 255 : 0

  const channel = (offset: number) => {
    const value = parseInt(color.slice(offset, offset + 2), 16)
    const mixed = (value * share) / 100 + (target * (100 - share)) / 100

    return clampByte(mixed).toString(16).padStart(2, "0")
  }

  return `#${channel(1)}${channel(3)}${channel(5)}`
}

function readColor(): string | undefined {
  try {
    const raw = globalThis.localStorage?.getItem(KEY)

    return raw && HEX.test(raw) ? raw : undefined
  } catch {
    return undefined
  }
}

const [state, setState] = createStore<AppearanceState>({ color: readColor(), panelOpen: false })

export function appearance() {
  return state
}

export function toggleAppearancePanel() {
  setState("panelOpen", !state.panelOpen)
}

export function closeAppearancePanel() {
  setState("panelOpen", false)
}

/** Writes the colour onto `<html>`; `undefined` hands the background back to the theme. */
export function paint(color: string | undefined) {
  if (typeof document === "undefined") return
  const style = document.documentElement.style

  // A wallpaper owns the background while it is on screen: the appearance colour must not show through it.
  if (document.documentElement.dataset.sanzuWallpaper !== undefined) {
    TOKENS.forEach((token) => style.removeProperty(token))

    return
  }

  if (!color) {
    TOKENS.forEach((token) => style.removeProperty(token))

    return
  }

  style.setProperty("--v2-background-bg-deep", color)
  style.setProperty("--v2-background-bg-base", color)
  RAMP.forEach(([token, share]) => style.setProperty(token, mix(color, share)))
}

let started = false

/** Applies the saved colour once. Safe to call from every surface that mounts the dock. */
export function startAppearance() {
  if (started) return
  started = true
  paint(state.color)
}

export function setBackgroundColor(color: string | undefined) {
  const next = color && HEX.test(color) ? color.toLowerCase() : undefined

  setState("color", next)
  paint(next)

  try {
    if (next) globalThis.localStorage?.setItem(KEY, next)
    else globalThis.localStorage?.removeItem(KEY)
  } catch {
    // A blocked storage API costs persistence across restarts, not the colour in this window.
  }
}
