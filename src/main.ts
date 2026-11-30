import './style.css'

import { type Vibration, drawNeck, drawPad, loadTextures, padIsVibrating } from './art'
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
import { crossedStrings, zoneAt, zoneWithHysteresis } from './strum'

declare const __BUILD__: string

const STRUM_INTERVAL_MS = 640
const SWEEP_SPREAD_S = 0.012
const ZONE_MARGIN_PX = 6

const SPEAKER = '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" stroke="none"/>'
const ICON_SOUND = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${SPEAKER}<path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>`
const ICON_MUTED = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${SPEAKER}<path d="M16 9l5 6M21 9l-5 6"/></svg>`

// ---------------------------------------------------------------- state

const state = {
  chordId: CHORDS[0].id,
  capo: 0,
  /** Chord buttons currently held, by pointer id; the latest press wins. */
  holds: new Map<number, string>(),
}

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
    el('button', { type: 'button', class: 'icon-btn', id: 'mute', 'aria-pressed': 'false', 'aria-label': 'Mute' }),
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

// ---------------------------------------------------------------- render

function render(): void {
  const c = currentChord()
  const capo = state.capo

  $('#chord-name').textContent = chordName(c, capo)
  $('#chord-long').textContent = chordLongName(c, capo)
  $('#chord-tab').textContent = tabText(c)
  $('#hint').textContent = holding()
    ? 'Strumming · release to stop'
    : capo > 0
      ? `Capo ${capo} · playing the ${c.id} shape`
      : 'Hold a chord to strum, or play the strings below'
  $('#capo').textContent = String(capo)
  ;($('#capo-down') as HTMLButtonElement).disabled = capo === 0
  ;($('#capo-up') as HTMLButtonElement).disabled = capo === MAX_CAPO
  app.classList.toggle('is-holding', holding())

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
  drawPad(padCanvas, currentChord(), vibrations, now)
  if (padIsVibrating(vibrations, now)) requestPadFrame()
}

function vibrate(s: number, strength: number, delaySeconds = 0): void {
  vibrations[s] = { start: performance.now() + delaySeconds * 1000, strength }
  requestPadFrame()
}

new ResizeObserver(() => render()).observe(app)

// ---------------------------------------------------------------- hold-to-strum

let strumTimer: number | null = null
let strumUp = false

function strumNow(direction: 'down' | 'up'): void {
  const c = currentChord()
  const notes = Array.from({ length: STRING_COUNT }, (_, s) => stringMidi(c, s, state.capo))
  audio.strum(notes, direction)
  const order = direction === 'down' ? [0, 1, 2, 3, 4, 5] : [5, 4, 3, 2, 1, 0]
  let i = 0
  for (const s of order) {
    if (notes[s] === null) {
      vibrations[s] = null // muted by the fretting hand
      continue
    }
    vibrate(s, direction === 'down' ? 1 : 0.85, i * 0.026)
    i += 1
  }
}

function restartStrumLoop(): void {
  if (strumTimer !== null) window.clearInterval(strumTimer)
  strumUp = false
  strumNow('down')
  strumTimer = window.setInterval(() => {
    strumUp = !strumUp
    strumNow(strumUp ? 'up' : 'down')
  }, STRUM_INTERVAL_MS)
}

function stopStrumLoop(): void {
  if (strumTimer !== null) window.clearInterval(strumTimer)
  strumTimer = null
}

function releaseHold(pointerId: number): void {
  if (!state.holds.delete(pointerId)) return
  if (holding()) {
    // Another finger is still on a chord: hand the strum over to it.
    state.chordId = [...state.holds.values()].at(-1)!
  } else {
    stopStrumLoop()
  }
  render()
}

function releaseAllHolds(): void {
  state.holds.clear()
  stopStrumLoop()
  render()
}

chordGrid.addEventListener('pointerdown', (event) => {
  const btn = (event.target as Element).closest<HTMLButtonElement>('.chord')
  if (!btn) return
  event.preventDefault()
  btn.setPointerCapture(event.pointerId)
  state.holds.set(event.pointerId, btn.dataset.chord!)
  state.chordId = btn.dataset.chord!
  restartStrumLoop()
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
  if (document.hidden) releaseAllHolds()
})

// ---------------------------------------------------------------- string pad

const padFingers = new Map<number, number>()

function pluckString(s: number, delay = 0): void {
  const midi = stringMidi(currentChord(), s, state.capo)
  if (midi === null) {
    // A string the chord mutes: touching it just stops it ringing.
    audio.damp(s, delay)
    vibrations[s] = null
    requestPadFrame()
    return
  }
  vibrate(s, 0.9, delay)
  audio.pluck(s, midi, 0.82, delay)
}

padCanvas.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  const rect = padCanvas.getBoundingClientRect()
  const zone = zoneAt(event.clientX, rect.left, rect.width, STRING_COUNT)
  if (zone < 0 || zone >= STRING_COUNT) return
  padCanvas.setPointerCapture(event.pointerId)
  padFingers.set(event.pointerId, zone)
  pluckString(zone)
})

padCanvas.addEventListener('pointermove', (event) => {
  const current = padFingers.get(event.pointerId)
  if (current === undefined) return
  const rect = padCanvas.getBoundingClientRect()
  // Coalesced events keep fast swipes from skipping over a string.
  const samples = event.getCoalescedEvents?.() ?? []
  let zone = current
  let order = 0
  for (const e of samples.length > 0 ? samples : [event]) {
    const next = zoneWithHysteresis(e.clientX, rect.left, rect.width, STRING_COUNT, zone, ZONE_MARGIN_PX)
    for (const s of crossedStrings(zone, next, STRING_COUNT)) {
      pluckString(s, order * SWEEP_SPREAD_S)
      order += 1
    }
    zone = next
  }
  padFingers.set(event.pointerId, zone)
})

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  padCanvas.addEventListener(type, (event) => padFingers.delete(event.pointerId))
}
padCanvas.addEventListener('contextmenu', (event) => event.preventDefault())

// ---------------------------------------------------------------- controls

$('#capo-down').addEventListener('click', () => {
  state.capo = Math.max(0, state.capo - 1)
  render()
})
$('#capo-up').addEventListener('click', () => {
  state.capo = Math.min(MAX_CAPO, state.capo + 1)
  render()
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
