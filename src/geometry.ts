/**
 * Where things are drawn, in CSS pixels. Pure functions shared by the
 * renderer and the tests, so the picture and the touch zones cannot drift
 * apart.
 */

import { CHART_FRETS, STRING_COUNT } from './chords'

export interface NeckLayout {
  /** x of each string, low E first. */
  stringX: number[]
  /** y of the nut's lower edge (fret 0). */
  nutY: number
  nutHeight: number
  /** y of fret wires 1..CHART_FRETS (index 0 = fret 1). */
  fretY: number[]
  /** Fretboard rectangle. */
  boardLeft: number
  boardRight: number
  boardBottom: number
  /** Row for open/muted markers above the nut. */
  markerY: number
  /** Left gutter centre for fret numbers. */
  fretNumberX: number
}

export const NECK = {
  markerRow: 22,
  nutHeight: 9,
  gutter: 18,
  sidePad: 8,
  bottomPad: 6,
} as const

/**
 * Fret wires use real guitar spacing (each fret 2^(-1/12) of the previous),
 * scaled so the last drawn fret sits at the bottom of the board.
 */
export function neckLayout(width: number, height: number): NeckLayout {
  const boardLeft = NECK.gutter
  const boardRight = width - NECK.sidePad
  const boardWidth = boardRight - boardLeft
  const spacing = boardWidth / STRING_COUNT
  const stringX = Array.from({ length: STRING_COUNT }, (_, s) => boardLeft + spacing * (s + 0.5))

  const nutTop = NECK.markerRow
  const nutY = nutTop + NECK.nutHeight
  const boardBottom = height - NECK.bottomPad
  const span = boardBottom - nutY
  const total = 1 - 2 ** (-CHART_FRETS / 12)
  const fretY = Array.from(
    { length: CHART_FRETS },
    (_, i) => nutY + (span * (1 - 2 ** (-(i + 1) / 12))) / total,
  )

  return {
    stringX,
    nutY,
    nutHeight: NECK.nutHeight,
    fretY,
    boardLeft,
    boardRight,
    boardBottom,
    markerY: NECK.markerRow / 2,
    fretNumberX: NECK.gutter / 2,
  }
}

/** Centre of the finger dot for `fret` (1-based) on `string`: midway between the wires. */
export function dotCenter(layout: NeckLayout, string: number, fret: number): { x: number; y: number } {
  const above = fret === 1 ? layout.nutY : layout.fretY[fret - 2]
  const below = layout.fretY[fret - 1]
  return { x: layout.stringX[string], y: (above + below) / 2 }
}

/** x of each string on the strumming pad: the centre of its touch zone. */
export function padStringX(width: number): number[] {
  return Array.from({ length: STRING_COUNT }, (_, s) => (width * (s + 0.5)) / STRING_COUNT)
}

/** String thickness in CSS px, low E first. */
export const NECK_GAUGE = [2.8, 2.4, 2.0, 1.6, 1.2, 1.0]
export const PAD_GAUGE = [4.2, 3.6, 3.0, 2.4, 1.8, 1.5]

/** Strings 6–3 are bronze-wound; 2 and 1 are plain steel. */
export const isWound = (s: number) => s <= 3

/** Height of the bridge strip at the bottom of the strumming pad (CSS px), when palm mute is enabled. */
export const BRIDGE_HEIGHT = 30

/** y where the strings end: the top of the bridge strip, or the pad bottom without one. */
export function padStringsBottom(height: number, bridge: boolean): number {
  return bridge ? Math.max(0, height - BRIDGE_HEIGHT) : height
}

/** Is a touch at `y` (relative to the pad top) on the bridge strip? */
export function inBridge(y: number, height: number, bridge: boolean): boolean {
  return bridge && y >= padStringsBottom(height, true) && y <= height
}
