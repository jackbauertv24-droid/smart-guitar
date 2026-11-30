import { describe, expect, it } from 'vitest'

import { OUTSIDE_LEFT, crossedStrings, zoneAt, zoneWithHysteresis } from '../src/strum'

const LEFT = 20
const WIDTH = 600 // six 100 px zones: 20–120, 120–220, … 520–620
const N = 6
const zone = (x: number) => zoneAt(x, LEFT, WIDTH, N)

/** Replays a finger path the way the pad does and returns every string plucked. */
function playPath(xs: number[], margin = 6): number[] {
  const plucked: number[] = []
  let current = zone(xs[0])
  if (current >= 0 && current < N) plucked.push(current)
  for (const x of xs.slice(1)) {
    const next = zoneWithHysteresis(x, LEFT, WIDTH, N, current, margin)
    plucked.push(...crossedStrings(current, next, N))
    current = next
  }
  return plucked
}

describe('zoneAt', () => {
  it('maps positions to string zones, low E on the left', () => {
    expect(zone(25)).toBe(0)
    expect(zone(219)).toBe(1)
    expect(zone(619)).toBe(5)
  })
  it('reports which side a finger left from', () => {
    expect(zone(5)).toBe(OUTSIDE_LEFT)
    expect(zone(620)).toBe(N)
    expect(zone(900)).toBe(N)
  })
})

describe('finger paths', () => {
  it('a full left-to-right swipe plucks 6→1 once each', () => {
    expect(playPath([30, 130, 230, 330, 430, 530])).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('a fast swipe that skips zones still plucks every string in order', () => {
    expect(playPath([30, 590])).toEqual([0, 1, 2, 3, 4, 5])
    expect(playPath([590, 30])).toEqual([5, 4, 3, 2, 1, 0])
  })

  // Review bug 1: off the right edge and back used to replay all six strings.
  it('sliding off the right edge and back re-plucks only string 1', () => {
    expect(playPath([570, 640, 680, 600])).toEqual([5, 5])
  })

  it('sliding off the left edge and back re-plucks only string 6', () => {
    expect(playPath([60, 0, -30, 40])).toEqual([0, 0])
  })

  it('a swipe that runs off the edge still plucks the strings it crossed', () => {
    expect(playPath([330, 700])).toEqual([3, 4, 5])
  })

  it('a finger jittering on a zone boundary does not re-pluck', () => {
    expect(playPath([110, 118, 121, 117, 123, 119, 122])).toEqual([0])
  })

  it('moving clearly past a boundary and back re-plucks, like a real string', () => {
    expect(playPath([100, 140, 100])).toEqual([0, 1, 0])
  })

  it('a touch that starts off the pad plucks nothing until it enters', () => {
    expect(playPath([640])).toEqual([])
    expect(playPath([640, 600])).toEqual([5])
  })
})
