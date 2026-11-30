/**
 * Web Audio playback for plucked strings.
 *
 * Browsers only let audio start after a user gesture, and on touch screens a
 * finger going *down* does not count — only lifting it (pointerup/touchend)
 * or a click does. So the context is created up front, `running` says whether
 * sound can actually play, and the UI shows a tap-to-start screen until it can.
 */

import { PLUCK_SECONDS, midiToFrequency, renderPluck } from './pluck'

const MAX_CACHED = 48

type AudioCtor = typeof AudioContext

export class GuitarAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private input: AudioNode | null = null
  private cache = new Map<number, { buffer: AudioBuffer; rate: number }>()
  private muted = false
  private listeners = new Set<() => void>()

  /** Creates the audio graph if possible. Returns false when Web Audio is unavailable. */
  init(): boolean {
    if (this.ctx) return true
    const Ctor: AudioCtor | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext
    if (!Ctor) return false

    // iOS: play even with the ring/silent switch on (Safari 16.4+).
    const nav = navigator as Navigator & { audioSession?: { type: string } }
    if (nav.audioSession) nav.audioSession.type = 'playback'

    const ctx = new Ctor({ latencyHint: 'interactive' })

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
    return this.ctx?.state === 'running'
  }

  onStateChange(fn: () => void): void {
    this.listeners.add(fn)
  }

  /** Call from a gesture that browsers accept (pointerup, touchend, click, keydown). */
  unlock(): void {
    if (!this.init() || !this.ctx) return
    // Covers 'suspended' and iOS's 'interrupted' (after a call or alarm).
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume().catch(() => {})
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

  pluck(midi: number, velocity = 0.8, delaySeconds = 0): void {
    if (this.muted || !this.running || !this.ctx || !this.input) return
    const ctx = this.ctx
    const { buffer, rate } = this.voice(midi)
    const when = ctx.currentTime + 0.005 + delaySeconds

    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    const gain = ctx.createGain()
    gain.gain.value = Math.min(1, velocity * 0.55)
    source.connect(gain).connect(this.input)
    source.onended = () => {
      source.disconnect()
      gain.disconnect()
    }
    source.start(when)
    source.stop(when + PLUCK_SECONDS / rate + 0.05)
  }

  strum(midis: number[], direction: 'down' | 'up', spread = 0.026): void {
    const ordered = direction === 'down' ? midis : [...midis].reverse()
    const strength = direction === 'down' ? 0.72 : 0.62
    ordered.forEach((midi, i) => this.pluck(midi, strength - i * 0.015, i * spread))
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

function makeRoomImpulse(ctx: AudioContext): AudioBuffer {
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
