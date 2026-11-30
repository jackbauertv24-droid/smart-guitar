/** User settings, remembered on this device. Anything unreadable falls back to defaults. */

import { PATTERNS, TEMPO_DEFAULT, clampTempo } from './rhythm'

export type PalmMuteMode = 'hold' | 'toggle' | 'off'
export const PALM_MUTE_MODES: readonly PalmMuteMode[] = ['hold', 'toggle', 'off']

export interface Settings {
  /** Holding a chord strums it automatically. Off: holding only frets the chord. */
  autoStrum: boolean
  patternId: string
  bpm: number
  /** Swipe speed sets loudness, brightness and string spread. Off: every pluck is the same. */
  swipeDynamics: boolean
  /** Palm mute bridge: hold it to mute, tap to switch mute on/off, or hide it. */
  palmMute: PalmMuteMode
}

export const DEFAULT_SETTINGS: Settings = {
  autoStrum: true,
  patternId: PATTERNS[0].id,
  bpm: TEMPO_DEFAULT,
  swipeDynamics: true,
  palmMute: 'hold',
}

const KEY = 'smart-guitar.settings.v1'

export function parseSettings(raw: string | null): Settings {
  if (!raw) return { ...DEFAULT_SETTINGS }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
  const o = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>
  return {
    autoStrum: typeof o.autoStrum === 'boolean' ? o.autoStrum : DEFAULT_SETTINGS.autoStrum,
    patternId:
      typeof o.patternId === 'string' && PATTERNS.some((p) => p.id === o.patternId)
        ? o.patternId
        : DEFAULT_SETTINGS.patternId,
    bpm: typeof o.bpm === 'number' && Number.isFinite(o.bpm) ? clampTempo(o.bpm) : DEFAULT_SETTINGS.bpm,
    swipeDynamics: typeof o.swipeDynamics === 'boolean' ? o.swipeDynamics : DEFAULT_SETTINGS.swipeDynamics,
    palmMute: PALM_MUTE_MODES.includes(o.palmMute as PalmMuteMode)
      ? (o.palmMute as PalmMuteMode)
      : DEFAULT_SETTINGS.palmMute,
  }
}

export function loadSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Settings {
  try {
    return parseSettings(storage?.getItem(KEY) ?? null)
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(s: Settings, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(s))
  } catch {
    // Private mode or storage full: settings just won't persist.
  }
}
