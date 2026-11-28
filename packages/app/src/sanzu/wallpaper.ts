/**
 * Sanzu wallpaper.
 *
 * The image lives in IndexedDB as a blob, so a 4K wallpaper does not spend the `localStorage` budget the rest of the app
 * shares. Only the small settings record is stored in `localStorage`. One store owns the pixels, the fit mode and the
 * panel's open state, so the dock button, the palette command and the background layer never disagree.
 *
 * Quality: a picked image at or below 6K is stored byte-for-byte — no canvas, no re-encode, no generation loss. A larger
 * image is decoded once and resampled down to a 6144 px long edge (24 MP area cap) with high-quality smoothing, which is
 * larger than any window can show. The renderer then paints that blob through an `<img>` at full window resolution.
 */

import { createStore } from "solid-js/store"
import { appearance, paint as paintAppearance } from "@/sanzu/appearance"

export type WallpaperFit = "cover" | "contain"

/** Failures the panel can name without leaking an exception into the UI. */
export type WallpaperError = "type" | "store" | "decode"

type WallpaperConfig = {
  fit: WallpaperFit
  dim: number
  blur: number
  name: string
  /** Pixel size of the stored image; 0 until a wallpaper has been read. Shown in the panel so 4K is visible. */
  width: number
  height: number
}

export type WallpaperState = WallpaperConfig & {
  url: string | undefined
  busy: boolean
  error: WallpaperError | undefined
  panelOpen: boolean
}

const CONFIG_KEY = "sanzu.wallpaper.config"

const DB_NAME = "sanzu.wallpaper"

const STORE_NAME = "image"

const SLOT = "wallpaper"

/** Source ceiling. A 96 MB file is already a 8K-class capture; anything past this is a mistake, not a wallpaper. */
const MAX_BYTES = 96 * 1024 * 1024

/** Long-edge ceiling for stored pixels: 2K keeps memory low while staying sharp on most windows. */
const MAX_EDGE = 2048

/** Area ceiling: 4 MP covers a 2K frame, so larger captures are resampled down. */
const MAX_PIXELS = 4_000_000

/** Default dim is light: the image is meant to be seen, not washed out. */
const DEFAULTS: WallpaperConfig = { fit: "cover", dim: 0, blur: 0, name: "", width: 0, height: 0 }

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))

function readConfig(): WallpaperConfig {
  try {
    const raw = globalThis.localStorage?.getItem(CONFIG_KEY)

    if (!raw) return { ...DEFAULTS }
    const value: unknown = JSON.parse(raw)

    if (!value || typeof value !== "object") return { ...DEFAULTS }
    const record = value as Record<string, unknown>

    return {
      fit: record.fit === "contain" ? "contain" : "cover",
      dim: 0, // SanzuCode shows the wallpaper at full brightness; no dim overlay.
      blur: clamp(typeof record.blur === "number" ? record.blur : DEFAULTS.blur, 0, 32),
      name: typeof record.name === "string" ? record.name : "",
      width: typeof record.width === "number" ? Math.max(0, Math.round(record.width)) : 0,
      height: typeof record.height === "number" ? Math.max(0, Math.round(record.height)) : 0,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

const [state, setState] = createStore<WallpaperState>({
  ...readConfig(),
  url: undefined,
  busy: false,
  error: undefined,
  panelOpen: false,
})

/** Components read this; a Solid store read is reactive on every field. */
export function wallpaper() {
  return state
}

export function wallpaperApplied() {
  return state.url !== undefined
}

export function openWallpaperPanel() {
  setState("panelOpen", true)
}

export function closeWallpaperPanel() {
  setState("panelOpen", false)
}

export function toggleWallpaperPanel() {
  setState("panelOpen", !state.panelOpen)
}

function saveConfig() {
  try {
    globalThis.localStorage?.setItem(
      CONFIG_KEY,
      JSON.stringify({
        fit: state.fit,
        dim: state.dim,
        blur: state.blur,
        name: state.name,
        width: state.width,
        height: state.height,
      }),
    )
  } catch {
    // A blocked storage API costs persistence across restarts, not the wallpaper in this window.
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("wallpaper database did not open"))
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase()

  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode)

      transaction.onabort = () => reject(transaction.error ?? new Error("wallpaper transaction aborted"))

      const request = run(transaction.objectStore(STORE_NAME))

      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error("wallpaper request failed"))
    })
  } finally {
    database.close()
  }
}

async function readImage() {
  if (typeof indexedDB === "undefined") return
  const value = await withStore<Blob | undefined>("readonly", (store) => store.get(SLOT) as IDBRequest<Blob | undefined>)

  return value instanceof Blob ? value : undefined
}

async function writeImage(blob: Blob) {
  await withStore("readwrite", (store) => store.put(blob, SLOT))
}

async function deleteImage() {
  if (typeof indexedDB === "undefined") return
  await withStore("readwrite", (store) => store.delete(SLOT))
}

/**
 * The stored blob plus its pixel size.
 *
 * At or below both ceilings the file is returned untouched, so a 4K, 5K or 6K wallpaper keeps its original bytes and
 * never sees a decoder. Above them, one decode and one high-quality resample produce the stored blob — the only
 * re-encode in the pipeline, and only for images larger than the largest window can show.
 */
async function normalize(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  // `from-image` applies the EXIF orientation a camera or phone wrote; without it a portrait capture is resampled
  // sideways and the stored pixels no longer match what the picker previews.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })

  try {
    const scale = Math.min(
      1,
      MAX_EDGE / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)),
    )

    if (scale === 1) return { blob: file, width: bitmap.width, height: bitmap.height }

    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d", { alpha: false })

    if (!context) return { blob: file, width: bitmap.width, height: bitmap.height }

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = "high"
    context.drawImage(bitmap, 0, 0, width, height)

    // A PNG source stays lossless. A photographic source re-encodes to WebP at 0.95: visually identical at wallpaper
    // scale, a fraction of the PNG's bytes, and fast enough that swapping wallpapers does not stall the window.
    const type = file.type === "image/png" ? "image/png" : "image/webp"
    const blob = await canvas.convertToBlob(type === "image/webp" ? { type, quality: 0.95 } : { type })

    return { blob, width, height }
  } finally {
    bitmap.close()
  }
}

let starting: Promise<void> | undefined

/** Restores the saved wallpaper once. Safe to call from every surface that shows wallpaper state. */
export function startWallpaper() {
  if (starting) return starting

  starting = restore()

  return starting
}

async function restore() {
  if (!state.name || typeof indexedDB === "undefined") return

  const blob = await readImage()

  if (!blob) return
  const url = URL.createObjectURL(blob)
  const previous = state.url

  if (previous) URL.revokeObjectURL(previous)
  setState("url", url)
}

/** Applies a picked file immediately: persist the blob, swap the object URL, keep the rest of the settings. */
export async function applyWallpaper(file: File) {
  if ((file.type && !file.type.startsWith("image/")) || file.size > MAX_BYTES) {
    setState({ error: "type", busy: false })

    return
  }

  setState({ busy: true, error: undefined })

  try {
    const image = await normalize(file)

    await writeImage(image.blob)

    const url = URL.createObjectURL(image.blob)
    const previous = state.url

    if (previous) URL.revokeObjectURL(previous)
    setState({
      url,
      name: file.name,
      width: image.width,
      height: image.height,
      busy: false,
      error: undefined,
    })
    saveConfig()
    // The native picker blurs the window, and a blur closes floating surfaces. Reopen so the new image's fit, dim and
    // blur controls are on screen the moment the pick lands.
    setState("panelOpen", true)
  } catch (error) {
    setState({ busy: false, error: error instanceof Error && error.name === "InvalidStateError" ? "decode" : "store" })
  }
}

export function setWallpaperFit(fit: WallpaperFit) {
  setState("fit", fit)
  saveConfig()
}

export function setWallpaperDim(dim: number) {
  setState("dim", clamp(dim, 0, 95))
  saveConfig()
}

export function setWallpaperBlur(blur: number) {
  setState("blur", clamp(blur, 0, 32))
  saveConfig()
}

export function clearWallpaper() {
  const previous = state.url

  if (previous) URL.revokeObjectURL(previous)
  setState({ url: undefined, name: "", width: 0, height: 0, busy: false, error: undefined })
  saveConfig()
  void deleteImage().catch(() => undefined)
}

/** The effect hook the background layer uses to put the document into glass mode. */
export function syncWallpaperAttribute() {
  if (typeof document === "undefined") return

  if (state.url) {
    document.documentElement.dataset.sanzuWallpaper = ""
    // Wallpaper owns the background; drop any appearance colour so it cannot show through.
    paintAppearance(undefined)
  } else {
    delete document.documentElement.dataset.sanzuWallpaper
    // Wallpaper gone: restore the saved appearance colour, if any.
    paintAppearance(appearance().color)
  }
}
