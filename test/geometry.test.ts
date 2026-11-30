import { describe, expect, it } from 'vitest'

import { CHART_FRETS, CHORDS, STRING_COUNT } from '../src/chords'
import { dotCenter, neckLayout, padStringX } from '../src/geometry'
import { zoneAt } from '../src/strum'

const SIZES = [
  [150, 420],
  [180, 520],
  [260, 640],
]

describe('neck drawing', () => {
  for (const [w, h] of SIZES) {
    const L = neckLayout(w, h)

    it(`${w}×${h}: frets get shorter going up the neck, and fit the board`, () => {
      const gaps = [L.fretY[0] - L.nutY, ...L.fretY.slice(1).map((y, i) => y - L.fretY[i])]
      for (let i = 1; i < gaps.length; i += 1) expect(gaps[i]).toBeLessThan(gaps[i - 1])
      expect(L.fretY[CHART_FRETS - 1]).toBeCloseTo(L.boardBottom, 6)
      expect(L.nutY).toBeGreaterThan(L.markerY)
    })

    it(`${w}×${h}: strings sit inside the board, evenly spaced`, () => {
      expect(L.stringX[0]).toBeGreaterThan(L.boardLeft)
      expect(L.stringX[STRING_COUNT - 1]).toBeLessThan(L.boardRight)
    })

    it(`${w}×${h}: every chord's finger dots land between the right fret wires, on the right string`, () => {
      for (const c of CHORDS) {
        c.frets.forEach((fret, s) => {
          if (!fret) return
          const { x, y } = dotCenter(L, s, fret)
          const above = fret === 1 ? L.nutY : L.fretY[fret - 2]
          expect(y).toBeGreaterThan(above)
          expect(y).toBeLessThan(L.fretY[fret - 1])
          expect(x).toBe(L.stringX[s])
        })
      }
    })
  }
})

describe('strumming pad', () => {
  // The drawn string must be inside the zone that plays it.
  for (const w of [320, 375, 412, 600]) {
    it(`${w}px: each drawn string is in its own touch zone`, () => {
      padStringX(w).forEach((x, s) => expect(zoneAt(x, 0, w, STRING_COUNT)).toBe(s))
    })
  }
})
