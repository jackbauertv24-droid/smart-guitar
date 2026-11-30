import { describe, expect, it } from 'vitest'

import {
  CHORDS,
  MAX_CAPO,
  STRING_COUNT,
  TUNING,
  chordLongName,
  chordMidis,
  chordName,
  midiToNote,
  stringMidi,
} from '../src/chords'

describe('chord shapes', () => {
  for (const c of CHORDS) {
    it(`${c.id} sounds exactly its triad`, () => {
      const third = c.minor ? 3 : 4
      const triad = new Set([c.root, c.root + third, c.root + 7].map((p) => p % 12))
      const heard = new Set(chordMidis(c).map((m) => m % 12))
      expect([...heard].sort()).toEqual([...triad].sort())
    })

    it(`${c.id} has the root as its lowest note`, () => {
      expect(chordMidis(c)[0] % 12).toBe(c.root)
    })

    it(`${c.id} fingers agree with frets`, () => {
      expect(c.frets).toHaveLength(STRING_COUNT)
      expect(c.fingers).toHaveLength(STRING_COUNT)
      c.frets.forEach((fret, s) => {
        const finger = c.fingers[s]
        if (fret === null) expect(finger).toBeNull()
        else if (fret === 0) expect(finger).toBe(0)
        else expect(finger).toBeGreaterThanOrEqual(1)
      })
    })
  }

  it('D uses the standard 1-3-2 fingering', () => {
    expect(CHORDS.find((c) => c.id === 'D')!.fingers).toEqual([null, null, 0, 1, 3, 2])
  })
})

describe('capo', () => {
  it('raises every sounding note by the capo amount', () => {
    for (const c of CHORDS) for (let capo = 0; capo <= MAX_CAPO; capo += 1) {
      expect(chordMidis(c, capo)).toEqual(chordMidis(c).map((m) => m + capo))
    }
  })

  it('renames the chord to what is heard', () => {
    const C = CHORDS.find((c) => c.id === 'C')!
    const Am = CHORDS.find((c) => c.id === 'Am')!
    expect(chordName(C, 2)).toBe('D')
    expect(chordName(Am, 3)).toBe('Cm')
    expect(chordLongName(Am, 3)).toBe('C minor')
    expect(chordName(C, 0)).toBe('C')
  })

  it('leaves muted strings muted', () => {
    const C = CHORDS.find((c) => c.id === 'C')!
    expect(stringMidi(C, 0, 5)).toBeNull()
  })
})

describe('note names', () => {
  it('names the open strings in standard tuning', () => {
    expect(TUNING.map(midiToNote)).toEqual(['E2', 'A2', 'D3', 'G3', 'B3', 'E4'])
  })
})
