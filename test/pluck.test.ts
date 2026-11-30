import { describe, expect, it } from 'vitest'

import { CHORDS, MAX_CAPO, chordMidis } from '../src/chords'
import { midiToFrequency, renderPluck } from '../src/pluck'

/** Deterministic PRNG so renders are repeatable. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** Fundamental of a signal by autocorrelation with parabolic peak interpolation. */
function measureFrequency(x: Float32Array, sampleRate: number, expected: number): number {
  const start = Math.floor(sampleRate * 0.05)
  const span = Math.floor(sampleRate * 0.3)
  const expectedLag = sampleRate / expected
  const lo = Math.floor(expectedLag * 0.8)
  const hi = Math.ceil(expectedLag * 1.25)
  const corr = (lag: number) => {
    let sum = 0
    for (let i = start; i < start + span; i += 1) sum += x[i] * x[i + lag]
    return sum
  }
  let bestLag = lo
  let best = -Infinity
  for (let lag = lo; lag <= hi; lag += 1) {
    const c = corr(lag)
    if (c > best) {
      best = c
      bestLag = lag
    }
  }
  const a = corr(bestLag - 1)
  const b = corr(bestLag)
  const c = corr(bestLag + 1)
  const shift = (0.5 * (a - c)) / (a - 2 * b + c)
  return sampleRate / (bestLag + shift)
}

const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref)

describe('plucked string tuning', () => {
  // Every note the app can play: all chords at every capo position.
  const notes = new Set<number>()
  for (const c of CHORDS) for (let capo = 0; capo <= MAX_CAPO; capo += 1) {
    for (const m of chordMidis(c, capo)) notes.add(m)
  }

  for (const sampleRate of [44100, 48000]) {
    it(`plays every reachable note within 3 cents at ${sampleRate} Hz`, () => {
      const worst: { midi: number; off: number }[] = []
      for (const midi of [...notes].sort((a, b) => a - b)) {
        const target = midiToFrequency(midi)
        const r = renderPluck(sampleRate, target, seeded(midi))
        const raw = measureFrequency(r.samples, sampleRate, r.rawFrequency)
        const heard = raw * r.playbackRate
        const off = cents(heard, target)
        if (Math.abs(off) > 3) worst.push({ midi, off: Math.round(off * 10) / 10 })
      }
      expect(worst).toEqual([])
    })
  }

  it('the raw loop really sounds at rawFrequency (guards the delay model)', () => {
    const sampleRate = 48000
    const target = midiToFrequency(76) // E5, highest note at capo 7
    const r = renderPluck(sampleRate, target, seeded(1))
    const raw = measureFrequency(r.samples, sampleRate, r.rawFrequency)
    expect(Math.abs(cents(raw, r.rawFrequency))).toBeLessThan(2)
  })
})
