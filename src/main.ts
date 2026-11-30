import './style.css'

import { type Vibration, drawNeck, drawPad, loadTextures, padIsVibrating } from './art'
import { inBridge } from './geometry'
import { GuitarAudio } from './audio'
import {
  CHORDS,
  MAX_CAPO,
  STRING_COUNT,
  STRING_LABELS,
  chordById,
  chordLongName,
  chordName,
  midiToNote,
  stringMidi,
  tabText,
} from './chords'
import {
  PATTERNS,
  STEPS_PER_BAR,
  StrumClock,
  TEMPO_MAX,
  TEMPO_MIN,
  clampTempo,
  patternById,
  patternGlyphs,
  stepAccent,
  tapTempo,
} from './rhythm'
import { PALM_MUTE_MODES, type PalmMuteMode, loadSettings, saveSettings } from './settings'
import {
  TAP_STRENGTH,
  crossedStrings,
  smoothSpeed,
  sweepSpread,
  swipeStrength,
  zoneAt,
  zoneWithHysteresis,
} from './strum'

declare const __BUILD__: string

/** How far ahead strums are booked on the audio clock, and how often the scheduler runs. */
const LOOKAHEAD_S = 0.3
const SCHEDULER_MS = 25
/** A step missed by more than this (page was frozen) is skipped rather than played late. */
const LATE_S = 0.03
const STRUM_SPREAD_S = 0.026
const SWEEP_SPREAD_S = 0.012
const ZONE_MARGIN_PX = 6

const SPEAKER = '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" stroke="none"/>'
const ICON_SOUND = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${SPEAKER}<path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>`
const ICON_GEAR = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>`
const ICON_MUTED = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${SPEAKER}<path d="M16 9l5 6M21 9l-5 6"/></svg>`

// ---------------------------------------------------------------- state

const state = {
  chordId: CHORDS[0].id,
  capo: 0,
  /** Chord buttons currently held, by pointer id; the latest press wins. */
  holds: new Map<number, string>(),
}

const settings = loadSettings()
const audio = new GuitarAudio()
const holding = () => state.holds.size > 0
const currentChord = () => chordById(state.chordId)
const vibrations: (Vibration | null)[] = Array(STRING_COUNT).fill(null)

// ---------------------------------------------------------------- dom helpers

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v
    else node.setAttribute(k, v)
  }
  node.append(...children)
  return node
}

const $ = <T extends Element>(selector: string, root: ParentNode = document) =>
  root.querySelector(selector) as T

// ---------------------------------------------------------------- layout

const app = $<HTMLDivElement>('#app')

const neckCanvas = el('canvas', { class: 'neck', id: 'neck', role: 'img' })
const padCanvas = el('canvas', {
  class: 'pad',
  id: 'pad',
  role: 'group',
  'aria-label': 'Six strings: tap one or swipe across them',
})

app.append(
  el(
    'header',
    { class: 'topbar' },
    el('div', { class: 'brand' }, el('strong', {}, 'Smart Guitar'), el('span', {}, 'Standard tuning · E A D G B E')),
    el(
      'div',
      { class: 'topbar-actions' },
      el('button', { type: 'button', class: 'icon-btn', id: 'settings-btn', 'aria-label': 'Settings', 'aria-haspopup': 'dialog' }),
      el('button', { type: 'button', class: 'icon-btn', id: 'mute', 'aria-pressed': 'false', 'aria-label': 'Mute' }),
    ),
  ),
  el(
    'section',
    { class: 'now' },
    el(
      'div',
      { class: 'now-text' },
      el(
        'div',
        { class: 'now-name' },
        el('span', { id: 'chord-name' }),
        el('span', { id: 'chord-long' }),
        el('span', { id: 'chord-tab' }),
      ),
      el('p', { id: 'hint' }),
      el('p', { class: 'beats', id: 'beats', 'aria-hidden': 'true' }),
    ),
    el(
      'div',
      { class: 'capo', role: 'group', 'aria-label': 'Capo' },
      el('button', { type: 'button', id: 'capo-down', 'aria-label': 'Capo down' }, '−'),
      el('div', { class: 'capo-value' }, el('small', {}, 'CAPO'), el('span', { id: 'capo' })),
      el('button', { type: 'button', id: 'capo-up', 'aria-label': 'Capo up' }, '+'),
    ),
  ),
  el(
    'section',
    { class: 'rhythm', 'aria-label': 'Rhythm' },
    el(
      'button',
      { type: 'button', class: 'switch', id: 'auto', role: 'switch', 'aria-checked': 'true' },
      el('span', { class: 'switch-track' }, el('span', { class: 'switch-thumb' })),
      el('span', { class: 'switch-label' }, 'Auto strum'),
    ),
    el(
      'label',
      { class: 'pattern' },
      el('span', { class: 'visually-hidden' }, 'Strum pattern'),
      el(
        'select',
        { id: 'pattern' },
        ...PATTERNS.map((p) => el('option', { value: p.id }, p.name)),
      ),
    ),
    el(
      'div',
      { class: 'tempo', role: 'group', 'aria-label': 'Tempo' },
      el('button', { type: 'button', id: 'tempo-down', 'aria-label': 'Slower' }, '−'),
      el(
        'button',
        { type: 'button', class: 'tempo-value', id: 'tap', 'aria-label': 'Tempo in BPM. Tap repeatedly to set it.' },
        el('small', {}, 'BPM · TAP'),
        el('span', { id: 'bpm' }),
      ),
      el('button', { type: 'button', id: 'tempo-up', 'aria-label': 'Faster' }, '+'),
    ),
  ),
  el(
    'section',
    { class: 'play' },
    el('div', { class: 'neck-wrap' }, neckCanvas),
    el('div', { class: 'chords', id: 'chords', role: 'group', 'aria-label': 'Chords: hold to strum' }),
  ),
  el(
    'section',
    { class: 'pad-wrap' },
    el('div', { class: 'pad-labels', id: 'pad-names' }),
    padCanvas,
    el('div', { class: 'pad-labels', id: 'pad-notes' }),
  ),
  el('footer', { class: 'build' }, __BUILD__),
)

const chordGrid = $<HTMLElement>('#chords')
for (const c of CHORDS) {
  chordGrid.append(
    el(
      'button',
      { type: 'button', class: 'chord', 'data-chord': c.id, 'aria-pressed': 'false' },
      el('span', { class: 'chord-name' }),
      el('span', { class: 'chord-tab' }, tabText(c)),
    ),
  )
}

const padNames = $<HTMLElement>('#pad-names')
const padNotes = $<HTMLElement>('#pad-notes')
for (let s = 0; s < STRING_COUNT; s += 1) {
  padNames.append(el('span', {}, STRING_LABELS[s]))
  padNotes.append(el('span'))
}

// Tap-to-start screen (audio needs a gesture before it may play)
const startOverlay = el(
  'button',
  { type: 'button', class: 'start', id: 'start', hidden: '' },
  el('strong', {}, 'Tap to start'),
  el('span', {}, 'Your browser needs one tap before it can play sound'),
)
app.append(startOverlay)

/** A labelled on/off switch row for the settings sheet. */
function settingRow(id: string, title: string, detail: string): HTMLElement {
  return el(
    'div',
    { class: 'setting' },
    el('div', { class: 'setting-text' }, el('strong', { id: `${id}-title` }, title), el('span', {}, detail)),
    el(
      'button',
      { type: 'button', class: 'switch bare', id, role: 'switch', 'aria-checked': 'false', 'aria-labelledby': `${id}-title` },
      el('span', { class: 'switch-track' }, el('span', { class: 'switch-thumb' })),
    ),
  )
}

const settingsOverlay = el(
  'div',
  { class: 'overlay', id: 'settings', hidden: '' },
  el(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'settings-title' },
    el(
      'div',
      { class: 'sheet-head' },
      el('h2', { id: 'settings-title' }, 'Settings'),
      el('button', { type: 'button', class: 'icon-btn', id: 'settings-close', 'aria-label': 'Close settings' }, '×'),
    ),
    settingRow('set-auto', 'Auto strum', 'Holding a chord strums it in the chosen pattern. Off: holding only frets the chord.'),
    settingRow('set-dynamics', 'Swipe dynamics', 'Faster swipes play louder, brighter and tighter. Off: every pluck is the same.'),
    el(
      'div',
      { class: 'setting stacked' },
      el(
        'div',
        { class: 'setting-text' },
        el('strong', { id: 'set-palm-title' }, 'Palm mute'),
        el('span', {}, 'The bridge strip under the strings. Hold: mute while you touch it. Toggle: tap to switch the mute on or off. Off: hide it.'),
      ),
      el(
        'div',
        { class: 'segmented', role: 'radiogroup', 'aria-labelledby': 'set-palm-title' },
        ...PALM_MUTE_MODES.map((m) =>
          el('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'data-palm': m }, m[0].toUpperCase() + m.slice(1)),
        ),
      ),
    ),
  ),
)
app.append(settingsOverlay)

// ---------------------------------------------------------------- render

function render(): void {
  const c = currentChord()
  const capo = state.capo

  $('#chord-name').textContent = chordName(c, capo)
  $('#chord-long').textContent = chordLongName(c, capo)
  $('#chord-tab').textContent = tabText(c)
  $('#hint').textContent =
    holding() && settings.autoStrum
      ? 'Strumming · release to stop'
      : holding()
        ? `Fretting ${c.id} · play the strings below`
        : capo > 0
          ? `Capo ${capo} · playing the ${c.id} shape`
          : settings.autoStrum
            ? 'Hold a chord to strum, or play the strings below'
            : 'Hold a chord to fret it, then play the strings below'
  $('#capo').textContent = String(capo)
  ;($('#capo-down') as HTMLButtonElement).disabled = capo === 0
  ;($('#capo-up') as HTMLButtonElement).disabled = capo === MAX_CAPO
  app.classList.toggle('is-holding', holding())

  const auto = $<HTMLButtonElement>('#auto')
  auto.setAttribute('aria-checked', String(settings.autoStrum))
  auto.classList.toggle('on', settings.autoStrum)
  const patternSelect = $<HTMLSelectElement>('#pattern')
  patternSelect.value = settings.patternId
  patternSelect.disabled = !settings.autoStrum
  $('#bpm').textContent = String(settings.bpm)
  ;($('#tap') as HTMLButtonElement).disabled = !settings.autoStrum
  ;($('#tempo-down') as HTMLButtonElement).disabled = !settings.autoStrum || settings.bpm <= TEMPO_MIN
  ;($('#tempo-up') as HTMLButtonElement).disabled = !settings.autoStrum || settings.bpm >= TEMPO_MAX
  renderBeats()

  for (const btn of chordGrid.querySelectorAll<HTMLButtonElement>('.chord')) {
    const shape = chordById(btn.dataset.chord!)
    const active = shape.id === c.id
    btn.classList.toggle('active', active)
    btn.setAttribute('aria-pressed', String(active))
    $('.chord-name', btn).textContent = chordName(shape, capo)
    btn.setAttribute('aria-label', `${chordLongName(shape, capo)}, hold to strum`)
  }

  padNotes.querySelectorAll('span').forEach((node, s) => {
    const midi = stringMidi(c, s, capo)
    node.textContent = midi === null ? '×' : midiToNote(midi)
    node.classList.toggle('muted', midi === null)
  })

  for (const [id, on] of [
    ['#set-auto', settings.autoStrum],
    ['#set-dynamics', settings.swipeDynamics],
  ] as const) {
    const sw = $<HTMLButtonElement>(id)
    sw.setAttribute('aria-checked', String(on))
    sw.classList.toggle('on', on)
  }
  $('#settings-btn').innerHTML = ICON_GEAR
  for (const b of settingsOverlay.querySelectorAll<HTMLButtonElement>('[data-palm]')) {
    const on = b.dataset.palm === settings.palmMute
    b.setAttribute('aria-checked', String(on))
    b.classList.toggle('on', on)
  }
  padCanvas.setAttribute(
    'aria-label',
    settings.palmMute === 'off'
      ? 'Six strings: tap one or swipe across them'
      : `Six strings: tap one or swipe across them. Bridge strip at the bottom: ${settings.palmMute === 'hold' ? 'hold' : 'tap'} to palm mute${audio.isPalmMuted ? ' (muted)' : ''}.`,
  )

  const muteBtn = $<HTMLButtonElement>('#mute')
  muteBtn.innerHTML = audio.isMuted ? ICON_MUTED : ICON_SOUND
  muteBtn.setAttribute('aria-pressed', String(audio.isMuted))
  muteBtn.setAttribute('aria-label', audio.isMuted ? 'Unmute' : 'Mute')

  neckCanvas.setAttribute('aria-label', `Fingering for ${chordLongName(c, capo)}: ${tabText(c)}`)
  drawNeck(neckCanvas, { chord: c, capo, holding: holding() })
  requestPadFrame()
}

// ---------------------------------------------------------------- pad animation

let padFrame = 0

function requestPadFrame(): void {
  if (!padFrame) padFrame = requestAnimationFrame(paintPad)
}

function paintPad(now: number): void {
  padFrame = 0
  drawPad(padCanvas, currentChord(), vibrations, now, {
    show: settings.palmMute !== 'off',
    muted: audio.isPalmMuted,
    hint: settings.palmMute === 'toggle' ? 'TAP HERE TO PALM MUTE' : 'HOLD HERE TO PALM MUTE',
  })
  if (padIsVibrating(vibrations, now)) requestPadFrame()
}

function vibrate(s: number, strength: number, delaySeconds = 0): void {
  vibrations[s] = { start: performance.now() + delaySeconds * 1000, strength }
  requestPadFrame()
}

new ResizeObserver(() => render()).observe(app)

// ---------------------------------------------------------------- hold-to-strum
//
// While a chord is held (and auto strum is on), a scheduler wakes every 25 ms
// and books the pattern's strums for the next 300 ms onto the audio clock, so
// timing stays exact even if the page stutters. Releasing, switching chords or
// changing the pattern/tempo takes back what was booked ahead and re-books it.

const clock = new StrumClock()
let schedulerTimer: number | null = null
let beatStep: number | null = null

/** Booked strums waiting for their moment to show on screen. */
interface BookedVisual {
  time: number
  step: number
  stroke: 'down' | 'up' | null
  notes: (number | null)[]
}
let bookedVisuals: BookedVisual[] = []
let visualFrame = 0

const currentNotes = () => {
  const c = currentChord()
  return Array.from({ length: STRING_COUNT }, (_, s) => stringMidi(c, s, state.capo))
}

function showStrum(direction: 'down' | 'up', notes: (number | null)[], strength = 1): void {
  const order = direction === 'down' ? [0, 1, 2, 3, 4, 5] : [5, 4, 3, 2, 1, 0]
  let i = 0
  for (const s of order) {
    if (notes[s] === null) {
      vibrations[s] = null // muted by the fretting hand
      continue
    }
    vibrate(s, (direction === 'down' ? 1 : 0.85) * strength * (audio.isPalmMuted ? 0.35 : 1), i * STRUM_SPREAD_S)
    i += 1
  }
  requestPadFrame()
}

/** One immediate strum (keyboard). */
function strumNow(direction: 'down' | 'up'): void {
  const notes = currentNotes()
  audio.strum(notes, direction)
  showStrum(direction, notes)
}

function schedule(): void {
  if (!clock.running) return
  const now = audio.now
  const pattern = patternById(settings.patternId)
  for (const { step, time } of clock.take(now + LOOKAHEAD_S)) {
    if (time < now - LATE_S) continue
    const stroke = pattern.steps[step % STEPS_PER_BAR]
    const notes = currentNotes()
    if (stroke) {
      audio.strumAt(notes, stroke, Math.max(time, now), { accent: stepAccent(step), bookAhead: true })
    }
    bookedVisuals.push({ time, step, stroke, notes })
  }
  requestVisualFrame()
}

function requestVisualFrame(): void {
  if (!visualFrame) visualFrame = requestAnimationFrame(showDueVisuals)
}

function showDueVisuals(): void {
  visualFrame = 0
  const now = audio.now
  let changed = false
  while (bookedVisuals.length > 0 && bookedVisuals[0].time <= now) {
    const v = bookedVisuals.shift()!
    beatStep = v.step % STEPS_PER_BAR
    if (v.stroke) showStrum(v.stroke, v.notes, stepAccent(v.step))
    changed = true
  }
  if (changed) renderBeats()
  if (bookedVisuals.length > 0) requestVisualFrame()
}

/** Takes back everything booked after now; the clock re-books it on the next tick. */
function unbookFuture(): number {
  const now = audio.now
  audio.cancelAfter(now)
  clock.rewind(now)
  bookedVisuals = bookedVisuals.filter((v) => v.time <= now)
  return now
}

function startStrumming(): void {
  if (!settings.autoStrum || clock.running) return
  clock.start(audio.now + 0.005, settings.bpm)
  schedulerTimer = window.setInterval(schedule, SCHEDULER_MS)
  schedule()
}

/** Chord, pattern or capo changed while strumming: keep the bar position, re-book with the new values. */
function rebook(): void {
  if (!clock.running) return
  unbookFuture()
  schedule()
}

function stopStrumming(): void {
  if (schedulerTimer !== null) window.clearInterval(schedulerTimer)
  schedulerTimer = null
  if (clock.running) unbookFuture()
  clock.stop()
  beatStep = null
  renderBeats()
}

function setTempo(bpm: number): void {
  settings.bpm = clampTempo(bpm)
  saveSettings(settings)
  if (clock.running) {
    unbookFuture()
    clock.setTempo(settings.bpm)
    schedule()
  }
  render()
}

function renderBeats(): void {
  const beats = $<HTMLElement>('#beats')
  beats.hidden = !settings.autoStrum
  const glyphs = [...patternGlyphs(patternById(settings.patternId))]
  if (beats.childElementCount !== STEPS_PER_BAR) {
    beats.replaceChildren(...glyphs.map(() => el('span')))
  }
  glyphs.forEach((g, i) => {
    const cell = beats.children[i] as HTMLElement
    cell.textContent = g
    cell.classList.toggle('now', clock.running && beatStep === i)
  })
}

function releaseHold(pointerId: number): void {
  if (!state.holds.delete(pointerId)) return
  if (holding()) {
    // Another finger is still on a chord: hand the strum over to it.
    state.chordId = [...state.holds.values()].at(-1)!
    rebook()
  } else {
    stopStrumming()
  }
  render()
}

function releaseAllHolds(): void {
  state.holds.clear()
  stopStrumming()
  render()
}

chordGrid.addEventListener('pointerdown', (event) => {
  const btn = (event.target as Element).closest<HTMLButtonElement>('.chord')
  if (!btn) return
  event.preventDefault()
  btn.setPointerCapture(event.pointerId)
  state.holds.set(event.pointerId, btn.dataset.chord!)
  state.chordId = btn.dataset.chord!
  if (clock.running) rebook()
  else startStrumming()
  render()
})
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  chordGrid.addEventListener(type, (event) => releaseHold(event.pointerId))
}
chordGrid.addEventListener('contextmenu', (event) => event.preventDefault())

// Keyboard: Enter/Space on a chord button strums it once and selects it.
chordGrid.addEventListener('keydown', (event) => {
  const btn = (event.target as Element).closest<HTMLButtonElement>('.chord')
  if (!btn || (event.key !== 'Enter' && event.key !== ' ') || event.repeat) return
  event.preventDefault()
  audio.unlock()
  state.chordId = btn.dataset.chord!
  strumNow('down')
  render()
})

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    releaseAllHolds()
    if (settings.palmMute === 'hold') {
      palmFingers.clear()
      setPalm(false)
    }
  }
})

// ---------------------------------------------------------------- palm mute

/** Fingers resting on the bridge strip (hold mode). */
const palmFingers = new Set<number>()

function setPalm(on: boolean): void {
  if (on === audio.isPalmMuted) return
  audio.setPalmMute(on)
  if (on) vibrations.fill(null) // ringing strings are damped
  rebook() // booked auto strums pick up the new mute state
  render()
}

function setPalmMode(mode: PalmMuteMode): void {
  settings.palmMute = mode
  saveSettings(settings)
  palmFingers.clear()
  setPalm(false)
  render()
}

// ---------------------------------------------------------------- string pad

/** Each finger on the pad: its string zone, last position/time and smoothed speed (pad widths/s). */
interface PadFinger {
  zone: number
  x: number
  t: number
  speed: number
}
const padFingers = new Map<number, PadFinger>()

function pluckString(s: number, delay = 0, strength = TAP_STRENGTH): void {
  const midi = stringMidi(currentChord(), s, state.capo)
  if (midi === null) {
    // A string the chord mutes: touching it just stops it ringing.
    audio.damp(s, delay)
    vibrations[s] = null
    requestPadFrame()
    return
  }
  vibrate(s, Math.min(1, strength * 1.1) * (audio.isPalmMuted ? 0.35 : 1), delay)
  audio.pluck(s, midi, strength, delay)
}

padCanvas.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  const rect = padCanvas.getBoundingClientRect()
  if (inBridge(event.clientY - rect.top, rect.height, settings.palmMute !== 'off')) {
    padCanvas.setPointerCapture(event.pointerId)
    if (settings.palmMute === 'hold') {
      palmFingers.add(event.pointerId)
      setPalm(true)
    } else {
      setPalm(!audio.isPalmMuted)
    }
    return
  }
  const zone = zoneAt(event.clientX, rect.left, rect.width, STRING_COUNT)
  if (zone < 0 || zone >= STRING_COUNT) return
  padCanvas.setPointerCapture(event.pointerId)
  padFingers.set(event.pointerId, { zone, x: event.clientX, t: event.timeStamp, speed: 0 })
  pluckString(zone)
})

padCanvas.addEventListener('pointermove', (event) => {
  const finger = padFingers.get(event.pointerId)
  if (!finger) return
  const rect = padCanvas.getBoundingClientRect()
  // Coalesced events keep fast swipes from skipping over a string.
  const samples = event.getCoalescedEvents?.() ?? []
  let delay = 0
  for (const e of samples.length > 0 ? samples : [event]) {
    finger.speed = smoothSpeed(finger.speed, e.clientX - finger.x, e.timeStamp - finger.t, rect.width)
    finger.x = e.clientX
    finger.t = e.timeStamp
    const next = zoneWithHysteresis(e.clientX, rect.left, rect.width, STRING_COUNT, finger.zone, ZONE_MARGIN_PX)
    const crossed = crossedStrings(finger.zone, next, STRING_COUNT)
    if (crossed.length > 0) {
      // Moving right (low E towards high E) is a downstroke; upstrokes are a touch lighter.
      const down = next > finger.zone
      const strength = settings.swipeDynamics ? swipeStrength(finger.speed) * (down ? 1 : 0.9) : TAP_STRENGTH
      const spread = settings.swipeDynamics ? sweepSpread(finger.speed, STRING_COUNT) : SWEEP_SPREAD_S
      for (const s of crossed) {
        pluckString(s, delay, strength)
        delay += spread
      }
    }
    finger.zone = next
  }
})

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  padCanvas.addEventListener(type, (event) => {
    padFingers.delete(event.pointerId)
    if (palmFingers.delete(event.pointerId) && palmFingers.size === 0 && settings.palmMute === 'hold') setPalm(false)
  })
}
padCanvas.addEventListener('contextmenu', (event) => event.preventDefault())

// ---------------------------------------------------------------- controls

$('#capo-down').addEventListener('click', () => {
  state.capo = Math.max(0, state.capo - 1)
  rebook()
  render()
})
$('#capo-up').addEventListener('click', () => {
  state.capo = Math.min(MAX_CAPO, state.capo + 1)
  rebook()
  render()
})

function setAutoStrum(on: boolean): void {
  settings.autoStrum = on
  saveSettings(settings)
  if (!settings.autoStrum) stopStrumming()
  else if (holding()) startStrumming()
  render()
}

function setSettingsOpen(open: boolean): void {
  settingsOverlay.hidden = !open
  if (open) $<HTMLButtonElement>('#settings-close').focus()
  else $<HTMLButtonElement>('#settings-btn').focus()
}
$('#settings-btn').addEventListener('click', () => setSettingsOpen(true))
$('#settings-close').addEventListener('click', () => setSettingsOpen(false))
settingsOverlay.addEventListener('click', (event) => {
  if (event.target === settingsOverlay) setSettingsOpen(false)
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !settingsOverlay.hidden) setSettingsOpen(false)
})
$('#set-auto').addEventListener('click', () => setAutoStrum(!settings.autoStrum))
for (const b of settingsOverlay.querySelectorAll<HTMLButtonElement>('[data-palm]')) {
  b.addEventListener('click', () => setPalmMode(b.dataset.palm as PalmMuteMode))
}
$('#set-dynamics').addEventListener('click', () => {
  settings.swipeDynamics = !settings.swipeDynamics
  saveSettings(settings)
  render()
})

$('#auto').addEventListener('click', () => setAutoStrum(!settings.autoStrum))
$<HTMLSelectElement>('#pattern').addEventListener('change', (event) => {
  settings.patternId = patternById((event.target as HTMLSelectElement).value).id
  saveSettings(settings)
  rebook()
  render()
})
$('#tempo-down').addEventListener('click', () => setTempo(settings.bpm - 2))
$('#tempo-up').addEventListener('click', () => setTempo(settings.bpm + 2))

let taps: number[] = []
$('#tap').addEventListener('click', () => {
  const t = performance.now() / 1000
  taps = [...taps.filter((x) => t - x < 8), t]
  const bpm = tapTempo(taps)
  if (bpm !== null) setTempo(bpm)
})
$('#mute').addEventListener('click', () => {
  audio.setMuted(!audio.isMuted)
  render()
})

// ---------------------------------------------------------------- audio unlock

function syncStartScreen(): void {
  startOverlay.hidden = audio.running
}

if (audio.init()) {
  audio.onStateChange(syncStartScreen)
  // Any accepted gesture anywhere unlocks audio (finger-down on touch does not count).
  for (const type of ['pointerup', 'touchend', 'click', 'keydown'] as const) {
    document.addEventListener(type, () => audio.unlock(), { capture: true, passive: true })
  }
  startOverlay.addEventListener('click', () => audio.unlock())
  // Give an already-allowed context a moment to report 'running' before showing the screen.
  window.setTimeout(syncStartScreen, 150)
} else {
  startOverlay.hidden = false
  startOverlay.disabled = true
  $('strong', startOverlay).textContent = 'This browser cannot play Web Audio'
  $('span', startOverlay).textContent = 'Please use a current version of Chrome, Safari or Edge'
}

render()
loadTextures()
  .then(render)
  .catch((err) => console.error('texture load failed', err))
