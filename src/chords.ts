/**
 * Tuning, chord shapes and pitch helpers.
 *
 * Every per-string array has six entries ordered from the 6th string (low E)
 * to the 1st string (high E). In `frets`, null = not played and 0 = open.
 * In `fingers`, null = not played, 0 = open, 1–4 = fretting-hand finger.
 * A capo raises every sounding note (and the chord name) by `capo` semitones
 * while the shape itself stays the same.
 */

export const STRING_COUNT = 6

/** Standard tuning as MIDI note numbers: E2 A2 D3 G3 B3 E4. */
export const TUNING: readonly number[] = [40, 45, 50, 55, 59, 64]

export const STRING_LABELS: readonly string[] = ['E', 'A', 'D', 'G', 'B', 'E']

export const MAX_CAPO = 7

/** Number of fret rows drawn in the fingering chart. */
export const CHART_FRETS = 5

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

export type Fret = number | null

export interface Chord {
  id: string
  /** Pitch class of the root, C = 0. */
  root: number
  minor: boolean
  frets: readonly Fret[]
  fingers: readonly (number | null)[]
}

const chord = (
  id: string,
  root: number,
  minor: boolean,
  frets: Fret[],
  fingers: (number | null)[],
): Chord => ({ id, root, minor, frets, fingers })

export const CHORDS: readonly Chord[] = [
  chord('C', 0, false, [null, 3, 2, 0, 1, 0], [null, 3, 2, 0, 1, 0]),
  chord('Am', 9, true, [null, 0, 2, 2, 1, 0], [null, 0, 2, 3, 1, 0]),
  chord('Dm', 2, true, [null, null, 0, 2, 3, 1], [null, null, 0, 2, 3, 1]),
  chord('F', 5, false, [1, 3, 3, 2, 1, 1], [1, 3, 4, 2, 1, 1]),
  chord('G', 7, false, [3, 2, 0, 0, 0, 3], [3, 2, 0, 0, 0, 4]),
  chord('Em', 4, true, [0, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0]),
  chord('D', 2, false, [null, null, 0, 2, 3, 2], [null, null, 0, 1, 3, 2]),
  chord('A', 9, false, [null, 0, 2, 2, 2, 0], [null, 0, 1, 2, 3, 0]),
  chord('E', 4, false, [0, 2, 2, 1, 0, 0], [0, 2, 3, 1, 0, 0]),
  chord('Bm', 11, true, [null, 2, 4, 4, 3, 2], [null, 1, 3, 4, 2, 1]),
]

export function chordById(id: string): Chord {
  return CHORDS.find((c) => c.id === id) ?? CHORDS[0]
}

/** MIDI note a string sounds for this chord, or null if the string is not played. */
export function stringMidi(c: Chord, string: number, capo = 0): number | null {
  const fret = c.frets[string]
  return fret === null || fret === undefined ? null : TUNING[string] + fret + capo
}

/** Sounding MIDI notes, low string to high, skipping strings that are not played. */
export function chordMidis(c: Chord, capo = 0): number[] {
  const out: number[] = []
  for (let s = 0; s < STRING_COUNT; s += 1) {
    const midi = stringMidi(c, s, capo)
    if (midi !== null) out.push(midi)
  }
  return out
}

export function noteName(pitchClass: number): string {
  return NOTE_NAMES[((pitchClass % 12) + 12) % 12]
}

export function midiToNote(midi: number): string {
  return `${noteName(midi)}${Math.floor(midi / 12) - 1}`
}

/** Name of the chord as it sounds with the capo on (e.g. C shape + capo 2 → D). */
export function chordName(c: Chord, capo = 0): string {
  return `${noteName(c.root + capo)}${c.minor ? 'm' : ''}`
}

export function chordLongName(c: Chord, capo = 0): string {
  return `${noteName(c.root + capo)} ${c.minor ? 'minor' : 'major'}`
}

/** Compact tab such as "x32010". */
export function tabText(c: Chord): string {
  return c.frets.map((f) => (f === null ? 'x' : String(f))).join('')
}
