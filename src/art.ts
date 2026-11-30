/**
 * Draws the instrument on canvases using CC0 photo textures (see ASSETS.md).
 * Wood, frets, nut and strings are always photo textures — never flat or
 * gradient fills. Only UI marks (finger dots, ○/× markers, numbers) are plain.
 */

import { CHART_FRETS, STRING_COUNT, type Chord } from './chords'
import { NECK_GAUGE, PAD_GAUGE, dotCenter, isWound, neckLayout, padStringX, padStringsBottom } from './geometry'

const TEXTURES = {
  fretboard: 'textures/fretboard.webp',
  top: 'textures/top.webp',
  steel: 'textures/steel.webp',
  bronze: 'textures/bronze.webp',
} as const

type TextureName = keyof typeof TEXTURES

const images = new Map<TextureName, HTMLImageElement>()

export async function loadTextures(): Promise<void> {
  await Promise.all(
    (Object.keys(TEXTURES) as TextureName[]).map(async (name) => {
      const img = new Image()
      img.src = new URL(TEXTURES[name], document.baseURI).href
      await img.decode()
      images.set(name, img)
    }),
  )
}

export const texturesReady = () => images.size === Object.keys(TEXTURES).length

function pattern(g: CanvasRenderingContext2D, name: TextureName, scale: number, rotate = 0): CanvasPattern {
  const p = g.createPattern(images.get(name)!, 'repeat')!
  p.setTransform(new DOMMatrix().rotate(rotate).scale(scale))
  return p
}

/** Sizes the canvas backing store to its CSS box × devicePixelRatio. Returns CSS size. */
export function fitCanvas(canvas: HTMLCanvasElement): { w: number; h: number; g: CanvasRenderingContext2D } {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  const bw = Math.round(w * dpr)
  const bh = Math.round(h * dpr)
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw
    canvas.height = bh
  }
  const g = canvas.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  return { w, h, g }
}

const ACCENT = '#e0a458'
const ACCENT_INK = '#1b140c'
const MUTED_TEXT = '#a3968a'

// ------------------------------------------------------------------ neck

export interface NeckState {
  chord: Chord
  capo: number
  holding: boolean
}

export function drawNeck(canvas: HTMLCanvasElement, s: NeckState): void {
  const { w, h, g } = fitCanvas(canvas)
  g.clearRect(0, 0, w, h)
  if (!texturesReady() || w === 0 || h === 0) return
  const L = neckLayout(w, h)

  // Fretboard
  g.fillStyle = pattern(g, 'fretboard', 0.42)
  g.fillRect(L.boardLeft, L.nutY, L.boardRight - L.boardLeft, L.boardBottom - L.nutY)

  // Nut (pale maple standing in for bone)
  g.fillStyle = pattern(g, 'top', 0.3)
  g.fillRect(L.boardLeft, L.nutY - L.nutHeight, L.boardRight - L.boardLeft, L.nutHeight)

  // Fret wires
  g.fillStyle = pattern(g, 'steel', 0.25)
  for (const y of L.fretY.slice(0, CHART_FRETS - 1)) {
    g.fillRect(L.boardLeft, y - 1.5, L.boardRight - L.boardLeft, 3)
  }

  // Strings
  for (let i = 0; i < STRING_COUNT; i += 1) {
    const muted = s.chord.frets[i] === null
    g.globalAlpha = muted ? 0.35 : 1
    g.fillStyle = pattern(g, isWound(i) ? 'bronze' : 'steel', 0.25, 90)
    const gw = NECK_GAUGE[i]
    g.fillRect(L.stringX[i] - gw / 2, L.nutY - L.nutHeight, gw, L.boardBottom - L.nutY + L.nutHeight)
  }
  g.globalAlpha = 1

  // UI marks: fret numbers, open/muted markers, finger dots
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = '11px system-ui, sans-serif'
  g.fillStyle = MUTED_TEXT
  L.fretY.forEach((y, i) => {
    const above = i === 0 ? L.nutY : L.fretY[i - 1]
    g.fillText(String(i + 1), L.fretNumberX, (above + y) / 2)
  })

  g.font = '13px system-ui, sans-serif'
  for (let i = 0; i < STRING_COUNT; i += 1) {
    const fret = s.chord.frets[i]
    if (fret === null) {
      g.fillStyle = MUTED_TEXT
      g.fillText('×', L.stringX[i], L.markerY)
    } else if (fret === 0) {
      g.strokeStyle = ACCENT
      g.lineWidth = 1.5
      g.beginPath()
      g.arc(L.stringX[i], L.markerY, 5, 0, Math.PI * 2)
      g.stroke()
    }
  }

  const spacing = L.stringX[1] - L.stringX[0]
  const radius = Math.min(13, spacing * 0.42) * (s.holding ? 1.08 : 1)
  g.font = `600 ${Math.round(radius * 0.95)}px system-ui, sans-serif`
  for (let i = 0; i < STRING_COUNT; i += 1) {
    const fret = s.chord.frets[i]
    if (!fret) continue
    const { x, y } = dotCenter(L, i, fret)
    g.fillStyle = ACCENT
    g.beginPath()
    g.arc(x, y, radius, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = ACCENT_INK
    g.fillText(String(s.chord.fingers[i] ?? ''), x, y + 0.5)
  }
}

// ------------------------------------------------------------------ strumming pad

/** Per-string vibration: start time (ms) and strength 0..1. */
export interface Vibration {
  start: number
  strength: number
}

const VIBRATE_MS = 900
const VIBRATE_HZ = [11, 12.5, 14, 15.5, 17, 18.5]

export function padIsVibrating(v: (Vibration | null)[], now: number): boolean {
  return v.some((x) => x !== null && now - x.start < VIBRATE_MS)
}

export interface BridgeState {
  /** Draw the palm-mute bridge strip at the bottom. */
  show: boolean
  /** Palm mute is engaged. */
  muted: boolean
  /** Label shown on the bridge while not muted (depends on hold/toggle mode). */
  hint: string
}

export function drawPad(
  canvas: HTMLCanvasElement,
  chord: Chord,
  vib: (Vibration | null)[],
  now: number,
  bridge: BridgeState = { show: false, muted: false, hint: '' },
): void {
  const { w, h, g } = fitCanvas(canvas)
  g.clearRect(0, 0, w, h)
  if (!texturesReady() || w === 0 || h === 0) return
  const bottom = padStringsBottom(h, bridge.show)

  // Spruce-like top
  g.fillStyle = pattern(g, 'top', 0.55)
  g.fillRect(0, 0, w, h)

  if (bridge.show) {
    // Rosewood bridge with a pale saddle the strings rest on.
    g.fillStyle = pattern(g, 'fretboard', 0.42)
    g.fillRect(0, bottom, w, h - bottom)
    g.fillStyle = pattern(g, 'top', 0.3)
    g.fillRect(0, bottom + 3, w, 3)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = '600 11px system-ui, sans-serif'
    g.fillStyle = bridge.muted ? ACCENT : MUTED_TEXT
    g.fillText(bridge.muted ? 'PALM MUTED' : bridge.hint, w / 2, bottom + (h - bottom) / 2 + 3)
  }

  const xs = padStringX(w)
  for (let i = 0; i < STRING_COUNT; i += 1) {
    const muted = chord.frets[i] === null
    const v = vib[i]
    let d = 0
    if (v) {
      const t = now - v.start
      if (t >= 0 && t < VIBRATE_MS) {
        const env = Math.exp(-t / 220) * v.strength
        d = 4.5 * env * Math.sin((2 * Math.PI * VIBRATE_HZ[i] * t) / 1000)
      }
    }
    g.globalAlpha = muted ? 0.35 : 1
    g.strokeStyle = pattern(g, isWound(i) ? 'bronze' : 'steel', 0.25, 90)
    g.lineWidth = PAD_GAUGE[i]
    g.lineCap = 'butt'
    g.beginPath()
    g.moveTo(xs[i], 0)
    // Quadratic through the midpoint: peak displacement d at mid-height.
    const end = bridge.show ? bottom + 4 : h
    g.quadraticCurveTo(xs[i] + 2 * d, end / 2, xs[i], end)
    g.stroke()
  }
  g.globalAlpha = 1
}
