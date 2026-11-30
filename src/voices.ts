/**
 * One sounding note per string, like a real guitar: touching a string again
 * ends whatever it was still playing. Pure decision logic; audio.ts applies it.
 *
 * Times are AudioContext seconds.
 */

export interface VoiceTimes {
  /** When the note starts sounding. */
  start: number
  /** When it is scheduled to end on its own. */
  stop: number
}

export type ChokePlan =
  /** Nothing to do: no note, or it has already ended by then. */
  | { kind: 'none' }
  /** The note has not started yet at that time: drop it entirely. */
  | { kind: 'cancel' }
  /** The note is ringing at that time: fade it out quickly from `at`. */
  | { kind: 'fade'; at: number }

export function chokePlan(previous: VoiceTimes | null, at: number): ChokePlan {
  if (!previous || previous.stop <= at) return { kind: 'none' }
  if (previous.start >= at) return { kind: 'cancel' }
  return { kind: 'fade', at }
}

/** Time constant of the choke fade (seconds); ~5 τ to silence, short enough to feel instant, long enough not to click. */
export const CHOKE_TAU = 0.008

/** How long after a choke the old voice is stopped for good. */
export const CHOKE_TAIL = 0.06

/** Softest pluck an auto strum makes (upstroke 0.62 − 5 × 0.015); at or above this the tone is unchanged. */
export const BRIGHT_VELOCITY = 0.54
const DARKEST_CUTOFF = 1500
export const BRIGHT_CUTOFF = 20000

export interface VoiceTone {
  /** Output gain for the voice. */
  level: number
  /** Low-pass cutoff (Hz): softer plucks sound darker, as on a real string. */
  cutoff: number
}

/**
 * Loudness and brightness of a pluck from its velocity (0..1). From
 * BRIGHT_VELOCITY up the string is fully bright, so taps and auto strums sound
 * exactly as before; softer swipe plucks get quieter and darker (cutoff falls
 * log-linearly to 1.5 kHz at velocity 0.3).
 */
export function voiceTone(velocity: number): VoiceTone {
  const v = Math.min(1, Math.max(0, velocity))
  const level = Math.min(1, v * 0.55)
  if (v >= BRIGHT_VELOCITY) return { level, cutoff: BRIGHT_CUTOFF }
  const t = Math.max(0, (v - 0.3) / (BRIGHT_VELOCITY - 0.3))
  return { level, cutoff: DARKEST_CUTOFF * (BRIGHT_CUTOFF / DARKEST_CUTOFF) ** t }
}

/*
 * Palm mute: the picking hand rests on the strings at the bridge, so notes
 * are short, darker and a little quieter, and ringing strings are damped.
 */
export const PALM = {
  /** Notes hold their level this long before the mute pulls them down (s). */
  attack: 0.02,
  /** Decay time constant of a muted note (s): ~5 τ ≈ 0.35 s to silence. */
  tau: 0.07,
  /** A muted note is stopped for good after this long (s). */
  length: 0.6,
  /** Time constant for damping strings already ringing when the mute goes on (s). */
  dampTau: 0.03,
} as const

/** Tone of a palm-muted pluck: 15% quieter and capped at 700–1400 Hz. */
export function palmTone(velocity: number): VoiceTone {
  const v = Math.min(1, Math.max(0, velocity))
  const t = voiceTone(v)
  return { level: t.level * 0.85, cutoff: Math.min(t.cutoff, 700 + 700 * v) }
}

/** Level of a palm-muted note started at `start` (peak `level`) at time `t`. */
export function palmLevelAt(level: number, start: number, t: number): number {
  const held = start + PALM.attack
  if (t <= held) return level
  return level * Math.exp(-(t - held) / PALM.tau)
}
