import { describe, expect, it } from 'vitest'

import { chokePlan } from '../src/voices'

describe('one note per string', () => {
  it('a fresh string has nothing to choke', () => {
    expect(chokePlan(null, 1)).toEqual({ kind: 'none' })
  })

  it('re-plucking a ringing string fades the old note at the new pluck time', () => {
    expect(chokePlan({ start: 0, stop: 2.2 }, 0.5)).toEqual({ kind: 'fade', at: 0.5 })
  })

  it('a note that already finished is left alone', () => {
    expect(chokePlan({ start: 0, stop: 2.2 }, 3)).toEqual({ kind: 'none' })
  })

  // A strum schedules later strings a few ms ahead; a tap before that lands must drop it.
  it('a note scheduled to start after the new pluck is cancelled outright', () => {
    expect(chokePlan({ start: 1.1, stop: 3.3 }, 1.0)).toEqual({ kind: 'cancel' })
  })

  it('a pluck at exactly the old start time cancels the old one', () => {
    expect(chokePlan({ start: 1, stop: 3.2 }, 1)).toEqual({ kind: 'cancel' })
  })
})
