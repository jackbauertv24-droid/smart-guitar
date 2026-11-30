import './style.css'

import { GuitarAudio } from './audio'
import {
  CHART_FRETS,
  CHORDS,
  MAX_CAPO,
  STRING_COUNT,
  STRING_LABELS,
  chordById,
  chordLongName,
  chordMidis,
  chordName,
  midiToNote,
  stringMidi,
  tabText,
} from './chords'
import { crossedStrings, zoneAt, zoneWithHysteresis } from './strum'

declare const __BUILD__: string

const STRUM_INTERVAL_MS = 640

const SPEAKER = '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" stroke="none"/>'
const ICON_SOUND = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${SPEAKER}<path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>`
const ICON_MUTED = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${SPEAKER}<path d="M16 9l5 6M21 9l-5 6"/></svg>`
const SWEEP_SPREAD_S = 0.012
const ZONE_MARGIN_PX = 6

// ---------------------------------------------------------------- state

const state = {
  chordId: CHORDS[0].id,
  capo: 0,
  chartOpen: false,
  /** Chord buttons currently held, by pointer id; the latest press wins. */
  holds: new Map<number, string>(),
}

const audio = new GuitarAudio()
const holding = () => state.holds.size > 0
const currentChord = () => chordById(state.chordId)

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

/** Restart a one-shot CSS animation on an element. */
function flash(node: Element, className: string): void {
  node.classList.remove(className)
  void (node as HTMLElement).offsetWidth
  node.classList.add(className)
}

// ---------------------------------------------------------------- layout

const app = $<HTMLDivElement>('#app')

app.append(
  el(
    'header',
    { class: 'topbar' },
    el('div', { class: 'brand' }, el('strong', {}, 'Smart Guitar'), el('span', {}, 'Standard tuning · E A D G B E')),
    el(
      'div',
      { class: 'topbar-actions' },
      el('button', { type: 'button', class: 'pill', id: 'chart-toggle', 'aria-expanded': 'false' }, 'Chart'),
      el('button', { type: 'button', class: 'icon-btn', id: 'mute', 'aria-pressed': 'false', 'aria-label': 'Mute' }),
    ),
  ),
  el(
    'section',
    { class: 'now' },
    el(
      'div',
      { class: 'now-text' },
      el('div', { class: 'now-name' }, el('span', { id: 'chord-name' }), el('span', { id: 'chord-long' })),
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
  el('section', { class: 'chords', id: 'chords', 'aria-label': 'Chords: hold to strum' }),
  el(
    'section',
    { class: 'pad-wrap' },
    el('div', { class: 'pad-head' }, el('span', {}, 'Strings'), el('span', {}, 'Tap or swipe across')),
    el('div', { class: 'pad', id: 'pad', role: 'group', 'aria-label': 'Six strings: tap one or swipe across them' }),
  ),
  el('footer', { class: 'build' }, __BUILD__),
)

// Chord buttons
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

// Strings
const pad = $<HTMLElement>('#pad')
for (let s = 0; s < STRING_COUNT; s += 1) {
  pad.append(
    el(
      'div',
      { class: 'string', 'data-string': String(s) },
      el('span', { class: 'string-label' }, STRING_LABELS[s]),
      el('span', { class: 'string-line' }, el('span', { class: 'string-glow' })),
      el('span', { class: 'string-note' }),
    ),
  )
  ;(pad.lastElementChild as HTMLElement).style.setProperty('--gauge', `${[3, 2.5, 2, 1.6, 1.3, 1][s]}px`)
}

// Fingering chart overlay
const chartOverlay = el(
  'div',
  { class: 'overlay', id: 'chart', hidden: '' },
  el(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'chart-title' },
    el(
      'div',
      { class: 'sheet-head' },
      el('div', {}, el('p', { id: 'chart-sub' }), el('h2', { id: 'chart-title' })),
      el('button', { type: 'button', class: 'icon-btn', id: 'chart-close', 'aria-label': 'Close chart' }, '×'),
    ),
    el('div', { class: 'diagram', id: 'diagram' }),
  ),
)
app.append(chartOverlay)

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

  pad.querySelectorAll<HTMLElement>('.string').forEach((node, s) => {
    const midi = stringMidi(c, s, capo)
    node.classList.toggle('muted', midi === null)
    node.classList.toggle('fretted', (c.frets[s] ?? 0) > 0)
    $('.string-note', node).textContent = midi === null ? '×' : midiToNote(midi)
  })

  const muteBtn = $<HTMLButtonElement>('#mute')
  muteBtn.innerHTML = audio.isMuted ? ICON_MUTED : ICON_SOUND
  muteBtn.setAttribute('aria-pressed', String(audio.isMuted))
  muteBtn.setAttribute('aria-label', audio.isMuted ? 'Unmute' : 'Mute')

  const toggle = $<HTMLButtonElement>('#chart-toggle')
  toggle.classList.toggle('on', state.chartOpen)
  toggle.setAttribute('aria-expanded', String(state.chartOpen))
  chartOverlay.hidden = !state.chartOpen
  if (state.chartOpen) renderChart()
}

function renderChart(): void {
  const c = currentChord()
  $('#chart-title').textContent = chordLongName(c, state.capo)
  $('#chart-sub').textContent =
    state.capo > 0 ? `Capo ${state.capo} · ${c.id} shape · ${tabText(c)}` : `Fingering · ${tabText(c)}`

  const diagram = $<HTMLElement>('#diagram')
  diagram.replaceChildren()
  diagram.classList.toggle('is-holding', holding())
  for (let s = 0; s < STRING_COUNT; s += 1) {
    const fret = c.frets[s]
    const col = el(
      'div',
      { class: 'd-string' },
      el('span', { class: 'd-label' }, STRING_LABELS[s]),
      el('span', { class: 'd-open' }, fret === null ? '×' : fret === 0 ? '○' : ''),
    )
    col.style.setProperty('--gauge', `${[3, 2.5, 2, 1.6, 1.3, 1][s]}px`)
    if (fret === null) col.classList.add('muted')
    for (let row = 1; row <= CHART_FRETS; row += 1) {
      const cell = el('div', { class: 'd-cell' })
      if (s === 0) cell.append(el('span', { class: 'd-fretno' }, String(row)))
      if (fret === row) cell.append(el('span', { class: 'd-dot' }, String(c.fingers[s] ?? '')))
      col.append(cell)
    }
    diagram.append(col)
  }
}

// ---------------------------------------------------------------- hold-to-strum

let strumTimer: number | null = null
let strumUp = false

function strumNow(direction: 'down' | 'up'): void {
  audio.strum(chordMidis(currentChord(), state.capo), direction)
  pad.querySelectorAll('.string:not(.muted) .string-glow').forEach((g) => flash(g, 'pluck'))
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
  const node = pad.children[s]
  if (node) flash($('.string-glow', node), 'pluck')
  const midi = stringMidi(currentChord(), s, state.capo)
  if (midi !== null) audio.pluck(midi, 0.82, delay)
}

pad.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  const rect = pad.getBoundingClientRect()
  const zone = zoneAt(event.clientX, rect.left, rect.width, STRING_COUNT)
  if (zone < 0 || zone >= STRING_COUNT) return
  pad.setPointerCapture(event.pointerId)
  padFingers.set(event.pointerId, zone)
  pluckString(zone)
})

pad.addEventListener('pointermove', (event) => {
  const current = padFingers.get(event.pointerId)
  if (current === undefined) return
  const rect = pad.getBoundingClientRect()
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
  pad.addEventListener(type, (event) => padFingers.delete(event.pointerId))
}
pad.addEventListener('contextmenu', (event) => event.preventDefault())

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
$('#chart-toggle').addEventListener('click', () => {
  state.chartOpen = !state.chartOpen
  render()
})
$('#chart-close').addEventListener('click', () => {
  state.chartOpen = false
  render()
})
chartOverlay.addEventListener('click', (event) => {
  if (event.target === chartOverlay) {
    state.chartOpen = false
    render()
  }
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.chartOpen) {
    state.chartOpen = false
    render()
  }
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
