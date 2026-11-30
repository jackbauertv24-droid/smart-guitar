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
