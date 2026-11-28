/**
 * SanzuCode icon generator.
 *
 * The tree ships raster icons only, so the mark is defined here as geometry and rasterised by hand: polygons are filled
 * with an exact horizontal-coverage scanline at 4x, composited into one master at 1024 px, then area-resampled down to
 * every size the installers ask for. That keeps a 16 px tray icon crisp without a canvas, a native dependency or a
 * headless browser.
 *
 * Outputs the Windows ICO (16-256 px, PNG-compressed entries), the ICNS the mac target reads, the channel PNGs the
 * desktop package copies, and the web favicons in `packages/ui/src/assets/favicon`.
 *
 * Run from `packages/desktop`: `bun script/sanzu-icons.ts`
 */

import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { crc32, deflateSync } from "node:zlib"

type Point = [number, number]

type RGBA = [number, number, number, number]

/** Design box every coordinate below is authored in. */
const DESIGN = 512

/** Master render edge. Everything smaller is a resample of this, so no size is ever a second interpretation. */
const MASTER = 1024

/** Samples per axis in the master raster. 4 gives 16 samples per design pixel at `MASTER`. */
const SS = 4

/** Plate: a pink-to-red blend, top pink burning into red at the bottom. No flat blue — the background is a blend now. */
const PLATE_TOP = "#FF2E62"
const PLATE_BOTTOM = "#D2081C"

/** Flame: pink at the tip, red at the base. */
const FLAME_TIP = "#FF3D9A"
const FLAME_MID = "#FF2E62"
const FLAME_BASE = "#D2081C"

const hex = (value: string): [number, number, number] => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
]

const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

/** Multi-stop ramp, clamped to 0..1. */
function ramp(stops: string[], t: number) {
  const parsed = stops.map(hex)
  const clamped = Math.min(1, Math.max(0, t))

  if (parsed.length === 2) return mix(parsed[0], parsed[1], clamped)

  const span = 1 / (parsed.length - 1)
  const slot = Math.min(parsed.length - 2, Math.floor(clamped / span))

  return mix(parsed[slot], parsed[slot + 1], (clamped - slot * span) / span)
}

/**
 * The flame, leaning right with a heavy right belly and a straight left flank, so it reads as fire rather than a
 * teardrop even at 16 px. Authored in the 512 design box: tip at y=96, base at y=410.
 */
const FLAME_CURVES: [Point, Point, Point, Point][] = [
  [[266, 96], [272, 150], [300, 174], [322, 208]],
  [[322, 208], [352, 254], [360, 312], [340, 354]],
  [[340, 354], [320, 390], [288, 410], [254, 410]],
  [[254, 410], [214, 410], [176, 392], [162, 358]],
  [[162, 358], [148, 324], [160, 282], [182, 248]],
  [[182, 248], [206, 212], [232, 178], [244, 146]],
  [[244, 146], [252, 128], [262, 112], [266, 96]],
]

/** The same curves as path data, so the SVG favicon and the raster cannot drift apart. */
const FLAME_PATH = [
  `M${FLAME_CURVES[0][0][0]} ${FLAME_CURVES[0][0][1]}`,
  ...FLAME_CURVES.map(([, c1, c2, to]) => `C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${to[0]} ${to[1]}`),
  "Z",
].join("")

/** Plate corner radius, design units. 113/512 is the squircle weight the OS icon grids expect. */
const PLATE_RADIUS = 113

function sampleCubics(curves: [Point, Point, Point, Point][], perCurve: number): Point[] {
  return curves.flatMap(([from, c1, c2, to]) => {
    const run: Point[] = []

    for (let i = 0; i < perCurve; i++) {
      const t = i / perCurve
      const u = 1 - t
      const a = u * u * u
      const b = 3 * u * u * t
      const c = 3 * u * t * t
      const d = t * t * t

      run.push([
        a * from[0] + b * c1[0] + c * c2[0] + d * to[0],
        a * from[1] + b * c1[1] + c * c2[1] + d * to[1],
      ])
    }

    return run
  })
}

/** Signed distance from a rounded square centred in `edge`; negative inside. */
function roundedSquare(x: number, y: number, edge: number, radius: number) {
  const half = edge / 2
  const dx = Math.abs(x - half) - (half - radius)
  const dy = Math.abs(y - half) - (half - radius)
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0))

  return outside + Math.min(Math.max(dx, dy), 0) - radius
}

/**
 * Exact horizontal coverage for a closed polygon, accumulated per pixel over `SS` subpixel rows.
 *
 * The even-odd rule via a simple crossing count: the flame has no self-intersection, and a fill rule that cannot
 * silently flip is worth more here than supporting holes.
 */
function polygonMask(points: Point[], edge: number): Float32Array {
  const mask = new Float32Array(edge * edge)
  const rows = edge * SS
  const weight = 1 / (SS * SS)
  const crossings: number[] = []

  const edges = points.map((point, index) => {
    const next = points[(index + 1) % points.length]

    return { x0: point[0], y0: point[1], x1: next[0], y1: next[1] }
  })

  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) / SS
    crossings.length = 0

    for (const item of edges) {
      const low = Math.min(item.y0, item.y1)
      const high = Math.max(item.y0, item.y1)

      if (y < low || y >= high) continue
      crossings.push(item.x0 + ((y - item.y0) / (item.y1 - item.y0)) * (item.x1 - item.x0))
    }

    crossings.sort((a, b) => a - b)

    const base = Math.floor(row / SS) * edge

    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = Math.max(0, crossings[i] * SS)
      const to = Math.min(edge * SS, crossings[i + 1] * SS)

      if (to <= from) continue
      const first = Math.floor(from)
      const last = Math.ceil(to) - 1

      if (first === last) {
        mask[base + first] += (to - from) * weight
        continue
      }

      mask[base + first] += (first + 1 - from) * weight
      mask[base + last] += (to - last) * weight

      for (let column = first + 1; column < last; column++) mask[base + column] += weight
    }
  }

  return mask
}

/** Rounded-square mask from the SDF, supersampled on the same grid as `polygonMask`. */
function roundedMask(edge: number, radius: number): Float32Array {
  const mask = new Float32Array(edge * edge)
  const weight = 1 / (SS * SS)

  for (let py = 0; py < edge; py++) {
    for (let sy = 0; sy < SS; sy++) {
      const y = py + (sy + 0.5) / SS

      for (let px = 0; px < edge; px++) {
        let hits = 0

        for (let sx = 0; sx < SS; sx++) {
          if (roundedSquare(px + (sx + 0.5) / SS, y, edge, radius) <= 0) hits++
        }

        if (hits) mask[py * edge + px] += hits * weight
      }
    }
  }

  return mask
}

/** Source-over of `color` at `alpha` onto the straight-RGBA pixel at `index`. */
function composite(dst: Uint8Array, index: number, color: [number, number, number], alpha: number) {
  if (alpha <= 0) return
  const a = Math.min(1, alpha)
  const da = dst[index + 3] / 255
  const out = a + da * (1 - a)

  if (out <= 0) return

  for (let channel = 0; channel < 3; channel++) {
    dst[index + channel] = Math.round((color[channel] * a + dst[index + channel] * da * (1 - a)) / out)
  }

  dst[index + 3] = Math.round(out * 255)
}

/** The mark at master resolution: blue plate, then the flame. Design coordinates are divided back out for colour. */
function renderMaster(): Uint8Array {
  const pixels = new Uint8Array(MASTER * MASTER * 4)
  const scale = MASTER / DESIGN

  const plate = roundedMask(MASTER, PLATE_RADIUS * scale)
  const flame = polygonMask(
    sampleCubics(FLAME_CURVES, 24).map(([x, y]) => [x * scale, y * scale] as Point),
    MASTER,
  )

  for (let py = 0; py < MASTER; py++) {
    const designY = (py + 0.5) / scale

    for (let px = 0; px < MASTER; px++) {
      const index = (py * MASTER + px) * 4
      const source = py * MASTER + px

      const plateMask = plate[source]

      if (plateMask > 0) {
        const designX = (px + 0.5) / scale
        const lit = Math.min(1, Math.max(0, (designY / DESIGN) * 0.62 + (designX / DESIGN) * 0.38))

        composite(pixels, index, ramp([PLATE_TOP, PLATE_BOTTOM], lit), plateMask)
      }

      const flameMask = flame[source]

      if (flameMask <= 0) continue
      const t = (designY - 96) / (410 - 96)

      composite(pixels, index, ramp([FLAME_TIP, FLAME_MID, FLAME_BASE], t), flameMask)
    }
  }

  return pixels
}

/**
 * Separable area resample of a square RGBA image.
 *
 * Each destination pixel is the weighted average of the source pixels it covers, done over premultiplied alpha so the
 * transparent margin around the plate cannot bleed a dark fringe into the rounded corners.
 */
function resample(src: Uint8Array, from: number, to: number): Uint8Array {
  if (from === to) return src

  const ratio = from / to

  const spans = Array.from({ length: to }, (_, index) => {
    const start = index * ratio
    const end = Math.min(from, (index + 1) * ratio)
    const weights: { at: number; weight: number }[] = []

    for (let at = Math.floor(start); at < Math.ceil(end); at++) {
      const weight = Math.min(end, at + 1) - Math.max(start, at)

      if (weight > 0) weights.push({ at, weight: weight / ratio })
    }

    return weights
  })

  const horizontal = new Float32Array(to * from * 4)

  for (let y = 0; y < from; y++) {
    for (let x = 0; x < to; x++) {
      const target = (y * to + x) * 4

      for (const { at, weight } of spans[x]) {
        const source = (y * from + at) * 4
        const alpha = src[source + 3] / 255

        horizontal[target] += src[source] * alpha * weight
        horizontal[target + 1] += src[source + 1] * alpha * weight
        horizontal[target + 2] += src[source + 2] * alpha * weight
        horizontal[target + 3] += src[source + 3] * weight
      }
    }
  }

  const out = new Uint8Array(to * to * 4)

  for (let y = 0; y < to; y++) {
    for (let x = 0; x < to; x++) {
      const target = (y * to + x) * 4

      for (const { at, weight } of spans[y]) {
        const source = (at * to + x) * 4

        out[target] += horizontal[source] * weight
        out[target + 1] += horizontal[source + 1] * weight
        out[target + 2] += horizontal[source + 2] * weight
        out[target + 3] += horizontal[source + 3] * weight
      }

      const alpha = out[target + 3] / 255

      if (alpha <= 0) continue
      out[target] = Math.round(Math.min(255, out[target] / alpha))
      out[target + 1] = Math.round(Math.min(255, out[target + 1] / alpha))
      out[target + 2] = Math.round(Math.min(255, out[target + 2] / alpha))
    }
  }

  return out
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(4)
  head.writeUInt32BE(data.length)

  const body = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(data)])
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(body) >>> 0)

  return Buffer.concat([head, body, tail])
}

/** PNG with filter type 0 on every scanline; the payload is small enough that a smarter filter buys nothing. */
function png(pixels: Uint8Array, edge: number): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(edge, 0)
  header.writeUInt32BE(edge, 4)
  header[8] = 8
  header[9] = 6

  const raw = Buffer.alloc(edge * (edge * 4 + 1))

  for (let row = 0; row < edge; row++) {
    const offset = row * (edge * 4 + 1)
    raw[offset] = 0
    raw.set(pixels.subarray(row * edge * 4, (row + 1) * edge * 4), offset + 1)
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ])
}

/** ICO container with PNG-compressed entries, which Vista and later read directly. */
function ico(images: { edge: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)

  let offset = 6 + images.length * 16

  const entries = images.map((image) => {
    const entry = Buffer.alloc(16)
    entry[0] = image.edge >= 256 ? 0 : image.edge
    entry[1] = image.edge >= 256 ? 0 : image.edge
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(image.data.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += image.data.length

    return entry
  })

  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)])
}

/**
 * ICNS container. Every entry is a four-byte type, a big-endian length that includes the type and length, then a PNG.
 * The 16/32/64 types are the legacy icp* set that older macOS reads instead of downscaling ic07.
 */
function icns(images: { type: string; data: Buffer }[]): Buffer {
  const parts = images.map((image) => {
    const head = Buffer.alloc(8)
    head.write(image.type, 0, "ascii")
    head.writeUInt32BE(image.data.length + 8, 4)

    return Buffer.concat([head, image.data])
  })

  const body = Buffer.concat(parts)
  const head = Buffer.alloc(8)
  head.write("icns", 0, "ascii")
  head.writeUInt32BE(body.length + 8, 4)

  return Buffer.concat([head, body])
}

const master = renderMaster()

/** Lazily rendered PNG per edge, so a 512 requested twice is encoded once. */
const cache = new Map<number, Buffer>()

const at = (edge: number) => {
  const hit = cache.get(edge)

  if (hit) return hit
  const data = png(resample(master, MASTER, edge), edge)

  cache.set(edge, data)

  return data
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="plate" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${PLATE_TOP}"/>
      <stop offset="1" stop-color="${PLATE_BOTTOM}"/>
    </linearGradient>
    <linearGradient id="flame" x1="0" y1="96" x2="0" y2="410" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${FLAME_TIP}"/>
      <stop offset="0.5" stop-color="${FLAME_MID}"/>
      <stop offset="1" stop-color="${FLAME_BASE}"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${PLATE_RADIUS}" fill="url(#plate)"/>
  <path d="${FLAME_PATH}" fill="url(#flame)"/>
</svg>
`

const root = path.resolve(import.meta.dir, "..")
const uiAssets = path.resolve(root, "../ui/src/assets/favicon")

const icoImage = (edges: number[]) => ico(edges.map((edge) => ({ edge, data: at(edge) })))

const icnsImage = icns([
  { type: "icp4", data: at(16) },
  { type: "icp5", data: at(32) },
  { type: "icp6", data: at(64) },
  { type: "ic07", data: at(128) },
  { type: "ic08", data: at(256) },
  { type: "ic09", data: at(512) },
  { type: "ic10", data: at(1024) },
  { type: "ic11", data: at(32) },
  { type: "ic12", data: at(64) },
  { type: "ic13", data: at(256) },
  { type: "ic14", data: at(512) },
])

/** Per channel: filename to edge, or `ico`/`icns` for the containers. */
const CHANNEL_FILES: Record<string, number | "ico" | "icns"> = {
  "icon.png": 512,
  "icon.ico": "ico",
  "icon.icns": "icns",
  "128x128.png": 128,
  "128x128@2x.png": 256,
  "64x64.png": 64,
  "32x32.png": 32,
  "dock.png": 256,
  "StoreLogo.png": 64,
  "Square30x30Logo.png": 30,
  "Square44x44Logo.png": 44,
  "Square71x71Logo.png": 71,
  "Square89x89Logo.png": 89,
  "Square107x107Logo.png": 107,
  "Square142x142Logo.png": 142,
  "Square150x150Logo.png": 150,
  "Square284x284Logo.png": 284,
  "Square310x310Logo.png": 310,
}

await Promise.all(
  ["dev", "beta", "prod"].flatMap((channel) =>
    Object.entries(CHANNEL_FILES).map(async ([name, spec]) => {
      const target = path.join(root, "icons", channel, name)
      await mkdir(path.dirname(target), { recursive: true })

      if (spec === "ico") {
        await writeFile(target, icoImage([16, 24, 32, 48, 64, 128, 256]))

        return
      }

      if (spec === "icns") {
        await writeFile(target, icnsImage)

        return
      }

      await writeFile(target, at(spec))
    }),
  ),
)

await mkdir(uiAssets, { recursive: true })

await Promise.all([
  writeFile(path.join(uiAssets, "favicon.svg"), SVG),
  writeFile(path.join(uiAssets, "favicon-v3.svg"), SVG),
  writeFile(path.join(uiAssets, "favicon-96x96.png"), at(96)),
  writeFile(path.join(uiAssets, "favicon-96x96-v3.png"), at(96)),
  writeFile(path.join(uiAssets, "apple-touch-icon.png"), at(180)),
  writeFile(path.join(uiAssets, "apple-touch-icon-v3.png"), at(180)),
  writeFile(path.join(uiAssets, "web-app-manifest-192x192.png"), at(192)),
  writeFile(path.join(uiAssets, "web-app-manifest-512x512.png"), at(512)),
  writeFile(path.join(uiAssets, "favicon.ico"), icoImage([16, 24, 32, 48, 64])),
  writeFile(path.join(uiAssets, "favicon-v3.ico"), icoImage([16, 24, 32, 48, 64])),
])

console.log(`Sanzu icons written: ${cache.size} sizes, 3 channels, ico + icns, web favicons`)
