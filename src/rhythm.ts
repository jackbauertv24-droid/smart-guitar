/**
 * Strum patterns and the beat clock that drives hold-to-strum.
 *
 * A pattern is one bar of 8 eighth-note steps. The clock turns steps into
 * AudioContext times; the scheduler in main.ts books the steps that fall in a
 * short look-ahead window onto the audio clock, so timing does not depend on
 * when the main thread happens to run. Pure code, no Web Audio.
 */

export type Stroke = 'down' | 'up' | null

export interface Pattern {
  id: string
  name: string
  steps: readonly Stroke[]
}

export const STEPS_PER_BAR = 8

const D: Stroke = 'down'
const U: Stroke = 'up'
const _: Stroke = null

export const PATTERNS: readonly Pattern[] = [
  { id: 'classic', name: 'Classic', steps: [D, _, U, _, D, _, U, _] },
  { id: 'downs', name: 'Downs', steps: [D, _, D, _, D, _, D, _] },
  { id: 'eighths', name: 'Eighths', steps: [D, U, D, U, D, U, D, U] },
  { id: 'folk', name: 'Folk', steps: [D, _, D, U, _, U, D, U] },
  { id: 'rock', name: 'Rock', steps: [D, _, D, U, D, _, D, U] },
  { id: 'ballad', name: 'Ballad', steps: [D, _, _, U, _, U, D, U] },
  { id: 'reggae', name: 'Off-beat', steps: [_, U, _, U, _, U, _, U] },
]

export function patternById(id: string): Pattern {
  return PATTERNS.find((p) => p.id === id) ?? PATTERNS[0]
}

/** "↓·↑·↓·↑·" */
export function patternGlyphs(p: Pattern): string {
  return p.steps.map((s) => (s === 'down' ? '↓' : s === 'up' ? '↑' : '·')).join('')
}

export const TEMPO_MIN = 50
export const TEMPO_MAX = 180
export const TEMPO_DEFAULT = 94

export const clampTempo = (bpm: number): number =>
  Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, Math.round(bpm)))

/** Length of one eighth-note step in seconds. */
export const stepSeconds = (bpm: number): number => 30 / bpm

/** Loudness multiplier for a step: the first beat of the bar is a little stronger. */
export const stepAccent = (step: number): number => (step % STEPS_PER_BAR === 0 ? 1.1 : 1)

export interface ClockStep {
  step: number
  time: number
}

/**
 * Step times are anchorTime + (step − anchorStep) × stepDuration. A tempo
 * change re-anchors at the next unbooked step, so the beat never jumps.
 */
export class StrumClock {
  private anchorTime = 0
  private anchorStep = 0
  private duration = stepSeconds(TEMPO_DEFAULT)
  private next = 0
  private active = false

  get running(): boolean {
    return this.active
  }

  /** Next step that has not been handed out yet. */
  get nextStep(): number {
    return this.next
  }

  timeOf(step: number): number {
    return this.anchorTime + (step - this.anchorStep) * this.duration
  }

  /** Starts the bar with step 0 at `at`. */
  start(at: number, bpm: number): void {
    this.anchorTime = at
    this.anchorStep = 0
    this.next = 0
    this.duration = stepSeconds(bpm)
    this.active = true
  }

  stop(): void {
    this.active = false
  }

  /** Hands out every not-yet-booked step that starts before `until`. */
  take(until: number): ClockStep[] {
    const out: ClockStep[] = []
    while (this.active && this.timeOf(this.next) < until) {
      out.push({ step: this.next, time: this.timeOf(this.next) })
      this.next += 1
    }
    return out
  }

  /**
   * Forgets booked steps that start after `t`, so take() hands them out again.
   * Same boundary as GuitarAudio.cancelAfter(t).
   */
  rewind(t: number): void {
    while (this.next > this.anchorStep && this.timeOf(this.next - 1) > t) this.next -= 1
  }

  /** New tempo from the next unbooked step on; that step keeps its time. */
  setTempo(bpm: number): void {
    const t = this.timeOf(this.next)
    this.anchorTime = t
    this.anchorStep = this.next
    this.duration = stepSeconds(bpm)
  }
}

/**
 * Tap tempo: BPM from the median gap between recent taps (seconds, ascending).
 * Taps more than 2 s apart start a new series. Needs at least two taps.
 */
export function tapTempo(taps: readonly number[]): number | null {
  let start = taps.length - 1
  while (start > 0 && taps[start] - taps[start - 1] <= 2) start -= 1
  const recent = taps.slice(Math.max(start, taps.length - 5))
  if (recent.length < 2) return null
  const gaps = recent.slice(1).map((t, i) => t - recent[i]).sort((a, b) => a - b)
  const median = gaps[Math.floor(gaps.length / 2)]
  return clampTempo(60 / median)
}
