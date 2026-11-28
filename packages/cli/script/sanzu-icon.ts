#!/usr/bin/env bun
// Generates the SanzuCode icon from the upstream OpenCode mark: same geometry
// (full-bleed 512 plate, recessed core, white nested frame), pink field.
// Outputs an .ico (PNG-compressed frames) and a 512px .png.
import { deflateSync } from "node:zlib"
import { writeFileSync } from "node:fs"
import path from "node:path"

const OUT_DIR = path.resolve(import.meta.dirname)
const ICO = path.join(OUT_DIR, "sanzu.ico")
const PNG = path.join(OUT_DIR, "sanzu-512.png")

// Upstream palette is #131010 plate / #5A5858 core / #FFFFFF frame. Only the plate moves: the Sanzu build is the
// same mark on a pink field, so the recessed core keeps its upstream grey and still reads against the plate.
const PLATE = [255, 46, 136] as const
const CORE = [90, 88, 88] as const
const FRAME = [255, 255, 255] as const

type RGB = readonly [number, number, number]
type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

// Every path in favicon.svg is axis-aligned, so the mark rasterizes exactly.
const OUTER: Box = { x: 128, y: 96, w: 256, h: 320 }
const INNER: Box = { x: 192, y: 160, w: 128, h: 192 }
const RECESS: Box = { x: 192, y: 224, w: 128, h: 128 }

const inside = (x: number, y: number, box: Box) =>
  x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h

const shade = (x: number, y: number): RGB => {
  if (inside(x, y, OUTER) && !inside(x, y, INNER)) return FRAME
  if (inside(x, y, RECESS)) return CORE
  return PLATE
}

// 4x4 supersampling keeps the 16px frame from crumbling when Windows scales it.
const SAMPLE = 4

function render(size: number) {
  const scale = size / 512
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let sy = 0; sy < SAMPLE; sy++) {
        for (let sx = 0; sx < SAMPLE; sx++) {
          const color = shade((x + (sx + 0.5) / SAMPLE) / scale, (y + (sy + 0.5) / SAMPLE) / scale)
          r += color[0]
          g += color[1]
          b += color[2]
        }
      }
      const offset = (y * size + x) * 4
      const total = SAMPLE * SAMPLE
      pixels[offset] = Math.round(r / total)
      pixels[offset + 1] = Math.round(g / total)
      pixels[offset + 2] = Math.round(b / total)
      pixels[offset + 3] = 255
    }
  }
  return pixels
}

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer: Buffer) {
  let c = 0xffffffff
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, "ascii"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function encodePNG(size: number, pixels: Buffer) {
  // Filter type 0 on every scanline: the icon is flat enough that PNG's own deflate does the work.
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // truecolor with alpha
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

const sizes = [256, 128, 96, 64, 48, 32, 24, 16]
const frames = sizes.map((size) => ({ size, png: encodePNG(size, render(size)) }))

function encodeICO(frames: { size: number; png: Buffer }[]) {
  const directory = Buffer.alloc(6 + frames.length * 16)
  directory.writeUInt16LE(0, 0)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(frames.length, 4)

  let offset = directory.length
  frames.forEach((frame, index) => {
    const entry = 6 + index * 16
    const dimension = frame.size >= 256 ? 0 : frame.size
    directory[entry] = dimension
    directory[entry + 1] = dimension
    directory[entry + 2] = 0
    directory[entry + 3] = 0
    directory.writeUInt16LE(1, entry + 4)
    directory.writeUInt16LE(32, entry + 6)
    directory.writeUInt32LE(frame.png.length, entry + 8)
    directory.writeUInt32LE(offset, entry + 12)
    offset += frame.png.length
  })

  return Buffer.concat([directory, ...frames.map((frame) => frame.png)])
}

writeFileSync(ICO, encodeICO(frames))
writeFileSync(PNG, encodePNG(512, render(512)))

// The Electron desktop app ships its own icon set; electron-builder reads
// resources/icons, which script/copy-icons.ts populates from icons/<channel>.
const DESKTOP_ICONS = ["dev", "prod"].map((channel) =>
  path.resolve(OUT_DIR, "..", "..", "desktop", "icons", channel),
)

for (const directory of DESKTOP_ICONS) {
  writeFileSync(path.join(directory, "icon.ico"), encodeICO(frames))
  writeFileSync(path.join(directory, "icon.png"), encodePNG(512, render(512)))
  writeFileSync(path.join(directory, "128x128.png"), encodePNG(128, render(128)))
  writeFileSync(path.join(directory, "128x128@2x.png"), encodePNG(256, render(256)))
  writeFileSync(path.join(directory, "64x64.png"), encodePNG(64, render(64)))
  writeFileSync(path.join(directory, "32x32.png"), encodePNG(32, render(32)))
}

console.log(`wrote ${path.basename(ICO)}, ${path.basename(PNG)}, and the desktop icon set`)
