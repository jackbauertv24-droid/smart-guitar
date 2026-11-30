/**
 * Karplus–Strong plucked-string rendering, as pure functions (no Web Audio),
 * so the tuning can be measured in tests.
 *
 * A delay line is filled with filtered noise and fed back through a two-tap
 * averaging filter: each slot is replaced by OLDER_WEIGHT × itself plus
 * NEWER_WEIGHT × the next slot. The next slot holds a sample written one step
 * later, so the loop delay is (period − NEWER_WEIGHT) samples, not `period`.
 * Because the period must be a whole number of samples the raw pitch is a
 * little off; the returned playbackRate corrects it exactly.
 */

export const PLUCK_SECONDS = 2.2

const OLDER_WEIGHT = 0.68
const NEWER_WEIGHT = 1 - OLDER_WEIGHT

/** Fraction of amplitude left after one second. */
const DECAY_PER_SECOND = 0.42

export interface PluckRender {
  samples: Float32Array
  /** Frequency the raw samples actually sound at. */
  rawFrequency: number
  /** Playback rate that brings rawFrequency to the requested frequency. */
  playbackRate: number
}

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

export function loopPeriod(sampleRate: number, frequency: number): number {
  return Math.max(2, Math.round(sampleRate / frequency + NEWER_WEIGHT))
}

export function rawFrequency(sampleRate: number, period: number): number {
  return sampleRate / (period - NEWER_WEIGHT)
}

export function renderPluck(
  sampleRate: number,
  frequency: number,
  random: () => number = Math.random,
): PluckRender {
  const length = Math.floor(sampleRate * PLUCK_SECONDS)
  const samples = new Float32Array(length)
  const period = loopPeriod(sampleRate, frequency)
  const actual = rawFrequency(sampleRate, period)
  const line = new Float32Array(period)

  // Excitation: lightly low-passed noise, normalised to a peak of 1.
  let smoothed = 0
  let peak = 0
  for (let i = 0; i < period; i += 1) {
    smoothed = smoothed * 0.55 + (random() * 2 - 1) * 0.45
    line[i] = smoothed
    peak = Math.max(peak, Math.abs(smoothed))
  }
  if (peak > 0) for (let i = 0; i < period; i += 1) line[i] /= peak

  // One loop pass per period, `actual` passes per second.
  const decay = DECAY_PER_SECOND ** (1 / actual)
  const fadeSamples = Math.floor(sampleRate * 0.12)
  const fadeStart = length - fadeSamples

  let index = 0
  for (let i = 0; i < length; i += 1) {
    const current = line[index]
    const next = line[index + 1 === period ? 0 : index + 1]
    line[index] = (current * OLDER_WEIGHT + next * NEWER_WEIGHT) * decay
    samples[i] = i >= fadeStart ? (current * (length - i)) / fadeSamples : current
    index = index + 1 === period ? 0 : index + 1
  }

  return { samples, rawFrequency: actual, playbackRate: frequency / actual }
}
