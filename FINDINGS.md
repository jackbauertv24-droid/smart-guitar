# Findings and milestones

## Milestones

| | Milestone | Status |
| --- | --- | --- |
| M1 | Feature parity with the original prototype, rewritten without a framework; review fixes | done |
| M2 | Installable offline PWA (manifest + service worker) | |
| M3 | Real instrument look: canvas neck with CC0 photo textures | done |
| M4 | Re-plucking a string stops its previous note | |
| M5 | Strum velocity and spread from swipe speed | |
| M6 | Palm mute | |
| M7 | Strum patterns and tempo on the audio clock | |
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
