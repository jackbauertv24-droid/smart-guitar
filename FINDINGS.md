# Findings and milestones

## Milestones

| | Milestone | Status |
| --- | --- | --- |
| M1 | Feature parity with the original prototype, rewritten without a framework; review fixes | done |
| M2 | Installable offline PWA (manifest + service worker) | |
| M3 | Real instrument look: canvas neck with CC0 photo textures | done |
| M4 | Re-plucking a string stops its previous note | done |
| M5 | Strum velocity and spread from swipe speed (switchable) | done |
| M6 | Palm mute (hold / toggle / off) | done |
| M7 | Strum patterns and tempo on the audio clock (configurable, auto strum can be switched off) | done |
| M8 | More chords (7ths, sus), left-handed mode | |

## Learned in M1

**Edge re-entry.** The prototype reset a finger's string zone to "outside"
without recording which side it left by, so a thumb that drifted off the right
edge and slid back swept all six strings from the left. Zones outside the pad
are now -1 (left) and 6 (right), and `crossedStrings` only returns strings
actually crossed. `test/strum.test.ts` fails on the old behaviour.

**Audio unlock on touch.** On touch screens a finger going *down* is not a user
activation; only pointerup/touchend/click are. Creating or resuming the
AudioContext inside `pointerdown` leaves the first hold silent. The context is
now created at load, any accepted gesture resumes it, and a tap-to-start screen
shows until it reports `running`. Resume also handles iOS's `interrupted`
state, and `navigator.audioSession.type = 'playback'` lets iOS play with the
silent switch on.

**Karplus–Strong tuning.** With the two-tap filter
`y = 0.68·x[n] + 0.32·x[next]`, the next slot was written one sample *later*,
so the loop delay is `period − 0.32` samples. The prototype used
`period = round(sampleRate / f)`, which made notes up to ~12 cents sharp.
Each voice now gets a `playbackRate` correction computed from the true loop
delay; `test/pluck.test.ts` measures the rendered pitch of every reachable note
(all chords × capo 0–7, at 44.1 and 48 kHz) and requires it within 3 cents.

**Boundary jitter.** A finger resting on a zone boundary re-plucked on every
1 px wobble. Zone changes now need the finger 6 px past the boundary.

**D chord fingering** was 2-4-1 in the prototype; it is now the standard 1-3-2.

## Learned in M3

**English only.** All text, labels and docs are English (separate commit
before M3).

**Layout.** The pop-up fingering chart is gone: a textured neck sits beside
the chord buttons and always shows the selected chord, so the fingering is
visible while holding. The strumming area is a textured top with strings that
visibly vibrate (decaying wobble, about 0.9 s).

**One geometry module for drawing and touch.** `src/geometry.ts` is used by
both the renderer and the tests, which check that every drawn pad string lies
inside the touch zone that plays it, and that every chord's finger dots land
between the correct fret wires at several canvas sizes. Fret wires use real
guitar spacing (each fret 2^(-1/12) of the previous).

**Art rule.** Wood, frets, nut and strings are only ever photo textures
(CC0, credited in ASSETS.md); flat or gradient fills are used only for UI
marks. Missing art (inlays, capo, soundhole, wound-string detail) is listed in
ASSETS.md under "Wanted" instead of being faked.

## Learned in M4

**One voice per string.** Each string keeps the note it is sounding. A new
pluck on that string, or a damp, decides via `chokePlan` (src/voices.ts):
nothing if the old note has ended, cancel it if it was only scheduled (a strum
spreads strings a few ms ahead), otherwise fade it from the new pluck time
with an 8 ms time constant and stop it 60 ms later.

**Muted strings are damped, not skipped.** On a real guitar the fretting hand
mutes the × strings, so strumming C after G must silence G's low E. A strum
now damps the chord's muted strings, and tapping a muted string on the pad
stops it ringing.

**Measured in real Web Audio.** Rendering the actual GuitarAudio graph into an
OfflineAudioContext in Chromium (48 kHz):

| Check | Result |
| --- | --- |
| Damp a ringing low E after 0.5 s: level 0.7–1.2 s vs. left ringing | −30 dB (only reverb tail left) |
| Re-pluck low E with A2 on the same string vs. on another string: E2 component 0.7–1.2 s | −28 dB |
| Largest sample-to-sample step at the choke vs. during normal ringing | 0.063 vs. 0.102 (no click) |

`GuitarAudio.init()` accepts an OfflineAudioContext for this.

## Learned in M7

**Book ahead on the audio clock.** A 25 ms scheduler books every strum that
falls in the next 300 ms at its exact AudioContext time. Held G for 8 s with
the page frozen for 200 ms every 450 ms (Chromium, touch emulation):

| Build | Page | Gap between strums | Worst drift from the beat |
| --- | --- | --- | --- |
| M4 (setInterval) | idle | 639–668 ms | 49 ms |
| M4 (setInterval) | frozen 200 ms / 450 ms | 450–850 ms | 231 ms |
| M7 (audio clock) | idle | 638 ms | 0.01 ms |
| M7 (audio clock) | frozen 200 ms / 450 ms | 638 ms | 0.01 ms |

**Taking back what was booked.** Releasing, switching chords, or changing
pattern, tempo or capo cancels the strums booked after "now" and re-books from
the same place in the bar. A booked strum had already scheduled a fade on the
notes still ringing; cancelling restores them (cancelScheduledValues, original
gain, original stop time). Every string of a strum is filed under the strum's
start, so a strum is taken back whole. Rendered offline, a booked-then-cancelled
strum leaves the output identical to never booking it (−106 dB residual).
`StrumClock.rewind(t)` and `GuitarAudio.cancelAfter(t)` share one boundary
(strictly after t) so a step is never played twice or dropped.

**Late steps are skipped, not played late.** If the page is frozen longer than
the 300 ms look-ahead, steps more than 30 ms overdue are dropped so the rhythm
does not stumble.

**Settings** (auto strum, pattern, BPM) live in localStorage under
`smart-guitar.settings.v1`; unreadable or out-of-range values fall back to
defaults, and storage that throws (private mode) does not break the app.

**Small screens.** The new rhythm row squeezed the chord buttons on an
iPhone SE until their text overlapped. Short screens now hide the tuning
subtitle and chord tabs and use a shorter strumming area; the pattern menu
shows names only (the beat cells show the arrows), checked to fit for every
pattern at 375 px.

**Test harness note.** Counting `AudioBufferSourceNode.start()` calls
over-counts once strums are booked ahead; the smoke check now counts only
notes not cancelled before they start.

## Learned in M5

**Speed in pad widths per second.** Finger speed is smoothed from the
pointer events' own timestamps and divided by the pad width, so a swipe feels
the same on any screen. Strength rises with log speed from 0.3 (0.5 widths/s,
about 2 s across) to 1.0 (8 widths/s); strings crossed within one input frame
are spaced by the time the finger takes to cross a string zone (4–40 ms).
Upstrokes are 10% lighter.

**Soft is darker, not just quieter.** A per-voice low-pass follows velocity
down to 1.5 kHz at the softest. It only applies below 0.54 — the softest note
an auto strum makes — so taps and auto strums go through exactly the old path.
Rendered offline: soft vs hard pluck −10.9 dB, spectral centroid 1540 Hz vs
3970 Hz; a G strum renders the same as in M4 (largest sample difference
3.5e-6, float noise).

**Measured in the UI with real event timestamps** (Chromium touch emulation,
CDP `timestamp` set per event):

| Swipe across the pad | Level | Low-pass |
| --- | --- | --- |
| 2 s | 0.165 | 1.5 kHz |
| 600 ms | 0.329 | off |
| 250 ms | 0.451 (= a tap) | off |
| 120 / 60 ms | 0.55 (max) | off |

With dynamics off every pluck is 0.451, fully bright, as before.

**Harness limits found on the way.** CDP touch events take ~25 ms each to
deliver, so without explicit timestamps a "60 ms flick" really took ~650 ms;
and string gaps inside a flick cannot be measured this way (they follow the
harness's delivery rate). After a very fast synthetic swipe the first button
tap loses its click (any button, including ones unchanged since M1) — a
Chromium gesture-emulation effect; slow swipes do not trigger it. Worth
checking on a real phone.

**Settings sheet.** A ⚙ button opens Settings (Escape, × or the backdrop
close it): Auto strum and Swipe dynamics, both remembered. Settings saved by
an older version keep their values and get defaults for new options.

## Learned in M6

**What a palm-muted note is.** Same pluck, but 15% quieter, low-passed to
700–1400 Hz, held for 20 ms and then pulled down with a 70 ms time constant
(stopped after 0.6 s). Engaging the mute damps strings already ringing with a
30 ms fade. Rendered offline (G strum):

| Check | Result |
| --- | --- |
| Muted vs open, first 0.2 s | −7 dB (keeps a clear attack) |
| Muted vs open, 0.4–1.0 s | −39 dB |
| Spectral centroid | 1280 Hz muted vs 6680 Hz open |
| Mute engaged on a ringing strum, 0.7–1.2 s | −29 dB, no click (max sample step 0.078 vs 0.146 while ringing) |

**Undo must respect the envelope.** When a booked strum is taken back, the
notes it would have cut are restored. For a palm-muted note "restore" means
continuing its decay from where it should be now, not jumping back to full
level; both the not-started and mid-decay cases render identical to never
booking (−96 dB).

**Auto strum follows the mute.** Changing the mute re-books the strums
booked ahead, so the next beat is already muted (or open). Measured in the UI:
18/18 notes muted with the bridge held, 18/18 open after lifting it while the
chord stayed held.

**Bridge strip.** 30 px at the bottom of the strumming area, drawn from the
existing rosewood and maple textures (no new art). Strings end at its saddle.
With palm mute Off the strip is hidden and the strings use the whole area.

**Harness: lifting one of several fingers.** In this Chromium build
`Input.dispatchTouchEvent` `touchEnd` releases exactly the points listed;
an empty list releases all, and a `touchMove` that omits a point does not
release it. The first palm test "failed" because the harness lifted the chord
finger together with the palm finger.
