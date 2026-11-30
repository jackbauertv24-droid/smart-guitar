/**
 * Touch geometry for the string pad: which string zone a finger is in, and
 * which strings a moving finger crosses. Pure functions, no DOM.
 *
 * The pad is split into `count` equal vertical zones, one per string, low E on
 * the left. A finger entering a zone plucks that zone's string. Positions
 * outside the pad are reported as OUTSIDE_LEFT (-1) or OUTSIDE_RIGHT (count),
 * so a finger that slides off one edge and comes back only plucks the strings
 * it actually crosses on the way back in.
 */

export const OUTSIDE_LEFT = -1

export const outsideRight = (count: number): number => count

/** Zone index for an x position: -1 left of the pad, 0..count-1 inside, count right of it. */
export function zoneAt(x: number, left: number, width: number, count: number): number {
  if (!(width > 0)) return OUTSIDE_LEFT
  const ratio = (x - left) / width
  if (ratio < 0) return OUTSIDE_LEFT
  if (ratio >= 1) return count
  return Math.min(count - 1, Math.floor(ratio * count))
}

/**
 * Like zoneAt, but stays in `current` until the finger is at least `margin`
 * pixels past the current zone's boundary. Stops a finger resting on a zone
 * boundary from re-plucking on every tiny jitter.
 */
export function zoneWithHysteresis(
  x: number,
  left: number,
  width: number,
  count: number,
  current: number,
  margin: number,
): number {
  const raw = zoneAt(x, left, width, count)
  if (raw === current) return current
  const zoneWidth = width / count
  if (current === OUTSIDE_LEFT) {
    return x < left + margin ? current : raw
  }
  if (current >= count) {
    return x > left + width - margin ? current : raw
  }
  const lo = left + current * zoneWidth
  const hi = lo + zoneWidth
  return x >= lo - margin && x <= hi + margin ? current : raw
}

/**
 * Strings crossed when a finger moves from zone `from` to zone `to`, in the
 * order they are crossed. Zones outside the pad are passed through but never
 * returned.
 */
export function crossedStrings(from: number, to: number, count: number): number[] {
  if (from === to) return []
  const step = to > from ? 1 : -1
  const out: number[] = []
  for (let z = from + step; z !== to + step; z += step) {
    if (z >= 0 && z < count) out.push(z)
  }
  return out
}
