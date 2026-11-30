import { describe, expect, it } from 'vitest'

import {
  PATTERNS,
  STEPS_PER_BAR,
  StrumClock,
  TEMPO_MAX,
  TEMPO_MIN,
  patternGlyphs,
  stepSeconds,
  tapTempo,
} from '../src/rhythm'
import { DEFAULT_SETTINGS, loadSettings, parseSettings, saveSettings } from '../src/settings'

/** Drives the clock like the scheduler: every 25 ms, book what falls in the next 300 ms. */
function runScheduler(clock: StrumClock, from: number, to: number, lookahead = 0.3, tick = 0.025) {
  const booked: { step: number; time: number }[] = []
  for (let now = from; now < to; now += tick) booked.push(...clock.take(now + lookahead))
  return booked
}

describe('patterns', () => {
  it('every pattern is one bar of 8 steps and has at least one stroke', () => {
    for (const p of PATTERNS) {
      expect(p.steps).toHaveLength(STEPS_PER_BAR)
      expect(p.steps.some((s) => s !== null)).toBe(true)
    }
  })

  it('pattern ids are unique', () => {
    expect(new Set(PATTERNS.map((p) => p.id)).size).toBe(PATTERNS.length)
  })

  it('the default pattern at the default tempo keeps the original 640 ms feel', () => {
    const p = PATTERNS[0]
    expect(patternGlyphs(p)).toBe('↓·↑·↓·↑·')
    expect(stepSeconds(DEFAULT_SETTINGS.bpm) * 2).toBeCloseTo(0.638, 3)
  })
})

describe('beat clock', () => {
  it('first step plays at once and steps follow the tempo exactly', () => {
    const clock = new StrumClock()
    clock.start(10, 120)
    const steps = runScheduler(clock, 10, 14)
    expect(steps[0]).toEqual({ step: 0, time: 10 })
    steps.forEach((s, i) => {
      expect(s.step).toBe(i)
      expect(s.time).toBeCloseTo(10 + i * 0.25, 9)
    })
  })

  it('books each step exactly once however the ticks fall', () => {
    const clock = new StrumClock()
    clock.start(0, 97)
    const steps = runScheduler(clock, 0, 6, 0.3, 0.0137)
    expect(steps.map((s) => s.step)).toEqual(steps.map((_, i) => i))
  })

  it('a long main-thread stall does not drop or shift steps (look-ahead covers it)', () => {
    const clock = new StrumClock()
    clock.start(0, 100)
    // ticks at 0, then nothing until 0.25 s (a 250 ms stall), then normal
    const a = clock.take(0.3)
    const b = clock.take(0.25 + 0.3)
    const c = runScheduler(clock, 0.275, 3)
    const all = [...a, ...b, ...c]
    all.forEach((s, i) => expect(s.time).toBeCloseTo(i * 0.3, 9))
  })

  it('changing tempo mid-bar keeps the next beat in place, then uses the new spacing', () => {
    const clock = new StrumClock()
    clock.start(0, 120) // 0.25 s steps
    const before = runScheduler(clock, 0, 1.0) // booked up to < 1.3
    const now = 1.0
    clock.rewind(now)
    clock.setTempo(60) // 0.5 s steps
    const after = runScheduler(clock, now, 3)
    const last = before.filter((s) => s.time <= now).at(-1)! // a step exactly at "now" stays booked
    expect(after[0].step).toBe(last.step + 1)
    expect(after[0].time).toBeGreaterThan(now - 1e-9)
    expect(after[0].time).toBeCloseTo(last.time + 0.25, 9) // next beat unchanged
    expect(after[1].time - after[0].time).toBeCloseTo(0.5, 9) // then the new tempo
  })

  it('rewind hands cancelled steps out again, with the bar position kept', () => {
    const clock = new StrumClock()
    clock.start(0, 120)
    clock.take(1.3) // steps 0..5 booked (0, 0.25 .. 1.25)
    clock.rewind(0.6) // a chord change at 0.6 s: steps at 0.75+ must be rebooked
    const again = clock.take(1.3)
    expect(again.map((s) => s.step)).toEqual([3, 4, 5])
    expect(again[0].time).toBeCloseTo(0.75, 9)
  })

  it('a step exactly at the rewind time stays booked (matches cancelAfter keeping it)', () => {
    const clock = new StrumClock()
    clock.start(0, 120)
    clock.take(1.3)
    clock.rewind(0.5)
    expect(clock.take(1.3).map((s) => s.step)).toEqual([3, 4, 5])
  })

  it('stop books nothing more', () => {
    const clock = new StrumClock()
    clock.start(0, 120)
    clock.take(0.3)
    clock.stop()
    expect(clock.take(5)).toEqual([])
  })
})

describe('tap tempo', () => {
  it('needs two taps', () => {
    expect(tapTempo([])).toBeNull()
    expect(tapTempo([1])).toBeNull()
  })
  it('uses the median gap of recent taps', () => {
    expect(tapTempo([0, 0.5, 1.0, 1.5])).toBe(120)
    expect(tapTempo([0, 0.5, 1.02, 1.5, 2.0])).toBe(120) // one sloppy tap ignored
  })
  it('a pause of more than 2 s starts a new series', () => {
    expect(tapTempo([0, 0.3, 5, 5.75])).toBe(80)
    expect(tapTempo([0, 0.3, 5])).toBeNull()
  })
  it('clamps to the tempo range', () => {
    expect(tapTempo([0, 0.1, 0.2])).toBe(TEMPO_MAX)
    expect(tapTempo([0, 1.9, 3.8])).toBe(TEMPO_MIN)
  })
})

describe('settings', () => {
  it('round-trips through storage', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    const s = { autoStrum: false, patternId: 'folk', bpm: 132, swipeDynamics: false, palmMute: 'toggle' as const }
    saveSettings(s, storage)
    expect(loadSettings(storage)).toEqual(s)
  })

  it('falls back to defaults for missing, broken or out-of-range values', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('{not json')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('{"autoStrum":"yes","patternId":"polka","bpm":"fast","swipeDynamics":1,"palmMute":"sometimes"}')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('{"bpm":999}').bpm).toBe(TEMPO_MAX)
    expect(parseSettings('{"bpm":3}').bpm).toBe(TEMPO_MIN)
  })

  it('settings saved before a new option existed keep their values and get its default', () => {
    expect(parseSettings('{"autoStrum":false,"patternId":"rock","bpm":120}')).toEqual({ ...DEFAULT_SETTINGS, autoStrum: false, patternId: 'rock', bpm: 120 })
  })

  it('a storage that throws (private mode) does not break the app', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    }
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS)
    expect(() => saveSettings(DEFAULT_SETTINGS, broken)).not.toThrow()
  })
})
