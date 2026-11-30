import { describe, expect, it } from 'vitest'

import {
  FAST_SWIPE,
  MAX_STRENGTH,
  MIN_STRENGTH,
  SLOW_SWIPE,
  TAP_STRENGTH,
  smoothSpeed,
  sweepSpread,
  swipeStrength,
} from '../src/strum'
import { BRIGHT_VELOCITY, voiceTone } from '../src/voices'

describe('swipe dynamics', () => {
  it('slow swipes are soft, fast flicks are full strength', () => {
    expect(swipeStrength(SLOW_SWIPE)).toBeCloseTo(MIN_STRENGTH, 9)
    expect(swipeStrength(FAST_SWIPE)).toBeCloseTo(MAX_STRENGTH, 9)
    expect(swipeStrength(0.1)).toBe(MIN_STRENGTH)
    expect(swipeStrength(100)).toBe(MAX_STRENGTH)
    expect(swipeStrength(0)).toBe(MIN_STRENGTH)
  })

  it('strength rises steadily with speed', () => {
    let last = -1
    for (let s = 0.25; s <= 16; s *= 1.3) {
      const v = swipeStrength(s)
      expect(v).toBeGreaterThanOrEqual(last)
      last = v
    }
  })

  it('a medium swipe lands near a normal tap', () => {
    expect(Math.abs(swipeStrength(4) - TAP_STRENGTH)).toBeLessThan(0.1)
  })

  it('fast swipes pack strings tightly, slow ones spread them', () => {
    expect(sweepSpread(FAST_SWIPE * 10, 6)).toBe(0.004)
    expect(sweepSpread(FAST_SWIPE, 6)).toBeCloseTo(1 / 48, 9)
    expect(sweepSpread(SLOW_SWIPE, 6)).toBe(0.04)
    expect(sweepSpread(5, 6)).toBeCloseTo(1 / 30, 9)
  })

  it('speed is per pad width, so a swipe feels the same on any screen', () => {
    // 300 px in 100 ms on a 300 px pad == 600 px in 100 ms on a 600 px pad
    expect(smoothSpeed(0, 300, 100, 300)).toBeCloseTo(smoothSpeed(0, 600, 100, 600), 9)
    expect(smoothSpeed(0, 300, 100, 300)).toBeCloseTo(10, 9)
  })

  it('speed smoothing ignores zero-time samples and blends the rest', () => {
    expect(smoothSpeed(5, 100, 0, 300)).toBe(5)
    expect(smoothSpeed(4, 30, 10, 300)).toBeCloseTo(4 * 0.5 + 10 * 0.5, 9)
  })
})

describe('tone from velocity', () => {
  it('every pluck an auto strum or tap makes stays fully bright (no change from before)', () => {
    const strumVelocities: number[] = []
    for (const strength of [0.72, 0.62]) for (const accent of [1, 1.1]) {
      for (let i = 0; i < 6; i += 1) strumVelocities.push(strength * accent - i * 0.015)
    }
    for (const v of [...strumVelocities, TAP_STRENGTH, 1]) expect(voiceTone(v).cutoff).toBe(20000)
    expect(voiceTone(0.72).level).toBeCloseTo(0.72 * 0.55, 9)
  })

  it('softer plucks are quieter and darker', () => {
    const soft = voiceTone(0.3)
    const mid = voiceTone((0.3 + BRIGHT_VELOCITY) / 2)
    const hard = voiceTone(1)
    expect(soft.cutoff).toBeCloseTo(1500, 6)
    expect(soft.cutoff).toBeLessThan(mid.cutoff)
    expect(mid.cutoff).toBeLessThan(hard.cutoff)
    expect(soft.level).toBeLessThan(hard.level)
  })
})
