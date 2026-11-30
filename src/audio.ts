/**
 * Web Audio playback for plucked strings.
 *
 * Browsers only let audio start after a user gesture, and on touch screens a
 * finger going *down* does not count — only lifting it (pointerup/touchend)
 * or a click does. So the context is created up front, `running` says whether
 * sound can actually play, and the UI shows a tap-to-start screen until it can.
 */

import { PLUCK_SECONDS, midiToFrequency, renderPluck } from './pluck'
import {
  BRIGHT_CUTOFF,
  CHOKE_TAIL,
  CHOKE_TAU,
  PALM,
  type VoiceTimes,
  chokePlan,
  palmLevelAt,
  palmTone,
  voiceTone,
} from './voices'

const MAX_CACHED = 48

type AudioCtor = typeof AudioContext

interface Voice extends VoiceTimes {
  source: AudioBufferSourceNode
  gain: GainNode
  /** Gain the voice was started at (to undo a scheduled choke). */
  level: number
  /** Played with the palm mute on: short decay envelope. */
  palm: boolean
}

/** Something booked ahead that cancelAfter() may take back. */
interface Booking {
  at: number
  undo: () => void
}

export class GuitarAudio {
  private ctx: BaseAudioContext | null = null
  private master: GainNode | null = null
  private input: AudioNode | null = null
  private cache = new Map<number, { buffer: AudioBuffer; rate: number }>()
  private muted = false
  private listeners = new Set<() => void>()
  /** The note each string is sounding (or has scheduled), low E first. */
  private voices: (Voice | null)[] = []
  /** Undo steps for strums booked ahead, in booking order. */
  private bookings: Booking[] = []
  private palmMuted = false

  /**
   * Creates the audio graph if possible. Returns false when Web Audio is
   * unavailable. `offline` renders into an OfflineAudioContext instead (used
   * to measure the output; see FINDINGS.md).
   */
  init(offline?: OfflineAudioContext): boolean {
    if (this.ctx) return true
    let ctx: BaseAudioContext
    if (offline) {
      ctx = offline
    } else {
      const Ctor: AudioCtor | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext
      if (!Ctor) return false
      // iOS: play even with the ring/silent switch on (Safari 16.4+).
      const nav = navigator as Navigator & { audioSession?: { type: string } }
      if (nav.audioSession) nav.audioSession.type = 'playback'
      ctx = new Ctor({ latencyHint: 'interactive' })
    }

    const master = ctx.createGain()
    master.gain.value = this.muted ? 0 : 1

    // Guitar body resonance, applied once for all strings.
    const body = ctx.createBiquadFilter()
    body.type = 'peaking'
    body.frequency.value = 200
    body.Q.value = 1
    body.gain.value = 2.5

    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -16
    compressor.knee.value = 18
    compressor.ratio.value = 4
    compressor.attack.value = 0.003
    compressor.release.value = 0.24

    const reverb = ctx.createConvolver()
    reverb.buffer = makeRoomImpulse(ctx)
    const wet = ctx.createGain()
    wet.gain.value = 0.18
    const dry = ctx.createGain()
    dry.gain.value = 0.95

    body.connect(dry).connect(compressor)
    body.connect(reverb).connect(wet).connect(compressor)
    compressor.connect(master).connect(ctx.destination)

    ctx.onstatechange = () => this.listeners.forEach((fn) => fn())
    this.ctx = ctx
    this.master = master
    this.input = body
    return true
  }

  get running(): boolean {
    if (typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext) return true
    return this.ctx?.state === 'running'
  }

  onStateChange(fn: () => void): void {
    this.listeners.add(fn)
  }

  /** Call from a gesture that browsers accept (pointerup, touchend, click, keydown). */
  unlock(): void {
    if (!this.init() || !this.ctx) return
    // Covers 'suspended' and iOS's 'interrupted' (after a call or alarm).
    const ctx = this.ctx
    if (ctx instanceof AudioContext && ctx.state !== 'running' && ctx.state !== 'closed') {
      void ctx.resume().catch(() => {})
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (!this.ctx || !this.master) return
    const g = this.master.gain
    g.cancelScheduledValues(this.ctx.currentTime)
    g.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02)
  }

  get isMuted(): boolean {
    return this.muted
  }

  /** Current audio-clock time (seconds). */
  get now(): number {
    return this.ctx?.currentTime ?? 0
  }

  /**
   * Plays `midi` on `string` right away (plus `delaySeconds`), ending
   * whatever that string was still sounding.
   */
  pluck(string: number, midi: number, velocity = 0.8, delaySeconds = 0): void {
    if (!this.ctx) return
    this.play(string, midi, velocity, this.ctx.currentTime + 0.005 + delaySeconds, null)
  }

  /** Touching a string without fretting a note (a muted string): it stops ringing. */
  damp(string: number, delaySeconds = 0): void {
    if (!this.ctx) return
    this.choke(string, this.ctx.currentTime + 0.005 + delaySeconds, null)
  }

  /** Strums now. See strumAt. */
  strum(notes: readonly (number | null)[], direction: 'down' | 'up'): void {
    if (!this.ctx) return
    this.strumAt(notes, direction, this.ctx.currentTime + 0.005)
  }

  /**
   * Strums all six strings starting at audio time `at`. `notes` has one entry
   * per string, low E first; null strings are muted by the fretting hand, so
   * they are damped, not played. With `bookAhead`, cancelAfter() can take the
   * strum back (and un-choke the notes it would have cut) until it sounds.
   */
  strumAt(
    notes: readonly (number | null)[],
    direction: 'down' | 'up',
    at: number,
    opts: { accent?: number; bookAhead?: boolean; spread?: number } = {},
  ): void {
    const spread = opts.spread ?? 0.026
    const accent = opts.accent ?? 1
    // Every string of a booked strum is filed under the strum's start time, so
    // cancelAfter() takes a strum back whole or not at all.
    const bookedAt = opts.bookAhead ? at : null
    const order = notes.map((_, s) => s)
    if (direction === 'up') order.reverse()
    const strength = (direction === 'down' ? 0.72 : 0.62) * accent
    let i = 0
    for (const s of order) {
      const midi = notes[s]
      if (midi === null) {
        this.choke(s, at + i * spread, bookedAt)
      } else {
        this.play(s, midi, strength - i * 0.015, at + i * spread, bookedAt)
        i += 1
      }
    }
  }

  /** Takes back every booked-ahead strum that starts after audio time `t`. */
  cancelAfter(t: number): void {
    const keep: Booking[] = []
    const undo: Booking[] = []
    for (const b of this.bookings) (b.at > t ? undo : keep).push(b)
    for (const b of undo.reverse()) b.undo()
    // Bookings that have sounded can no longer be taken back.
    const horizon = this.now - 0.05
    this.bookings = keep.filter((b) => b.at > horizon)
  }

  get isPalmMuted(): boolean {
    return this.palmMuted
  }

  /**
   * Palm mute on/off. Turning it on damps every string still ringing (a soft
   * thud, not a click); notes played while it is on are short and dark.
   */
  setPalmMute(on: boolean): void {
    if (on === this.palmMuted) return
    this.palmMuted = on
    if (!on || !this.ctx) return
    const now = this.ctx.currentTime
    this.voices.forEach((v, string) => {
      if (!v || v.stop <= now) return
      if (v.start >= now) {
        v.source.stop(0)
      } else {
        v.gain.gain.cancelScheduledValues(now)
        v.gain.gain.setValueAtTime(this.levelAt(v, now), now)
        v.gain.gain.setTargetAtTime(0, now, PALM.dampTau)
        v.source.stop(now + PALM.dampTau * 8)
      }
      this.voices[string] = null
    })
  }

  /** Where a voice's level is at time t, following its own envelope. */
  private levelAt(v: Voice, t: number): number {
    return v.palm ? palmLevelAt(v.level, v.start, t) : v.level
  }

  private play(string: number, midi: number, velocity: number, when: number, bookedAt: number | null): void {
    if (this.muted || !this.running || !this.ctx || !this.input) return
    const ctx = this.ctx
    const { buffer, rate } = this.voice(midi)
    this.choke(string, when, bookedAt)

    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    const gain = ctx.createGain()
    const palm = this.palmMuted
    const tone = palm ? palmTone(velocity) : voiceTone(velocity)
    const level = tone.level
    gain.gain.value = level
    if (palm) gain.gain.setTargetAtTime(0, when + PALM.attack, PALM.tau)
    // Soft plucks pass through a low-pass (darker); full-strength ones skip it, unchanged.
    let filter: BiquadFilterNode | null = null
    if (tone.cutoff < BRIGHT_CUTOFF) {
      filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = tone.cutoff
      filter.Q.value = 0.5
      source.connect(filter).connect(gain)
    } else {
      source.connect(gain)
    }
    gain.connect(this.input)
    const stop = palm ? when + PALM.length : when + PLUCK_SECONDS / rate + 0.05
    const voice: Voice = { source, gain, level, palm, start: when, stop }
    source.onended = () => {
      source.disconnect()
      filter?.disconnect()
      gain.disconnect()
      if (this.voices[string] === voice) this.voices[string] = null
    }
    source.start(when)
    source.stop(stop)
    this.voices[string] = voice
    if (bookedAt !== null) {
      this.bookings.push({
        at: bookedAt,
        undo: () => {
          source.stop(0)
          if (this.voices[string] === voice) this.voices[string] = null
        },
      })
    }
  }

  private choke(string: number, at: number, bookedAt: number | null): void {
    const previous = this.voices[string] ?? null
    const plan = chokePlan(previous, at)
    if (!previous || plan.kind === 'none') return
    if (plan.kind === 'cancel') {
      previous.source.stop(0)
    } else {
      previous.gain.gain.setTargetAtTime(0, plan.at, CHOKE_TAU)
      previous.source.stop(plan.at + CHOKE_TAIL)
      if (bookedAt !== null) {
        this.bookings.push({
          at: bookedAt,
          undo: () => {
            // Let the note ring on as if the strum had never been booked,
            // continuing its own envelope (a palm-muted note keeps decaying).
            const g = previous.gain.gain
            g.cancelScheduledValues(0)
            if (previous.palm && this.ctx) {
              const now = this.ctx.currentTime
              if (now <= previous.start) {
                g.value = previous.level
                g.setTargetAtTime(0, previous.start + PALM.attack, PALM.tau)
              } else {
                g.setValueAtTime(palmLevelAt(previous.level, previous.start, now), now)
                g.setTargetAtTime(0, Math.max(now, previous.start + PALM.attack), PALM.tau)
              }
            } else {
              g.value = previous.level
            }
            previous.source.stop(previous.stop)
            if (this.voices[string] === null) this.voices[string] = previous
          },
        })
      }
    }
    this.voices[string] = null
  }

  private voice(midi: number): { buffer: AudioBuffer; rate: number } {
    const hit = this.cache.get(midi)
    if (hit) return hit
    const ctx = this.ctx!
    const r = renderPluck(ctx.sampleRate, midiToFrequency(midi))
    const buffer = ctx.createBuffer(1, r.samples.length, ctx.sampleRate)
    buffer.getChannelData(0).set(r.samples)
    if (this.cache.size >= MAX_CACHED) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
    const entry = { buffer, rate: r.playbackRate }
    this.cache.set(midi, entry)
    return entry
  }
}

function makeRoomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 1.5)
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.8 * 0.5
    }
  }
  return buffer
}
