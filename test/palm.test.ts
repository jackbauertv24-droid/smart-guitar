import { describe, expect, it } from 'vitest'

import { BRIDGE_HEIGHT, inBridge, padStringsBottom } from '../src/geometry'
import { PALM, palmLevelAt, palmTone, voiceTone } from '../src/voices'

describe('palm-muted notes', () => {
  it('are quieter and much darker than open notes', () => {
    for (const v of [0.3, 0.6, 0.82, 1]) {
      expect(palmTone(v).level).toBeLessThan(voiceTone(v).level)
      expect(palmTone(v).cutoff).toBeLessThanOrEqual(1400)
    }
  })

  it('hold, then die away quickly', () => {
    expect(palmLevelAt(0.5, 1, 1)).toBe(0.5)
    expect(palmLevelAt(0.5, 1, 1 + PALM.attack)).toBe(0.5)
    expect(palmLevelAt(0.5, 1, 1 + PALM.attack + PALM.tau)).toBeCloseTo(0.5 / Math.E, 9)
    // practically silent well before the voice is stopped
    expect(palmLevelAt(0.5, 0, PALM.length) / 0.5).toBeLessThan(0.001)
  })
})

describe('bridge strip', () => {
  it('takes the bottom of the pad when palm mute is on', () => {
    expect(padStringsBottom(100, true)).toBe(100 - BRIDGE_HEIGHT)
    expect(inBridge(100 - BRIDGE_HEIGHT + 1, 100, true)).toBe(true)
    expect(inBridge(100, 100, true)).toBe(true)
    expect(inBridge(100 - BRIDGE_HEIGHT - 1, 100, true)).toBe(false)
  })

  it('does not exist when palm mute is off: the strings use the whole pad', () => {
    expect(padStringsBottom(100, false)).toBe(100)
    expect(inBridge(99, 100, false)).toBe(false)
  })
})
