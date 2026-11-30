# Smart Guitar

A six-string guitar for the phone, held upright. Hold a chord button to strum
it on a steady beat; swipe or tap the strings at the bottom to play them
yourself.

**Play it:** https://jackbauertv24-droid.github.io/smart-guitar/

## Features

- **Hold to strum** – 10 chords (C Am Dm F G Em D A E Bm). Holding one strums
  it in a rhythm; releasing stops at once. With two fingers on two chords,
  lifting the newer one hands the strum back to the one still held, without
  losing the beat.
- **Rhythm controls** (remembered on the device; auto strum is also in Settings):
  - **Auto strum** on/off. Off: holding a chord only frets it (the neck shows
    the shape) and you play the strings yourself.
  - **Pattern** – Classic ↓·↑·↓·↑·, Downs, Eighths, Folk, Rock, Ballad,
    Off-beat. The beat cells under the chord name show the bar as it plays.
  - **Tempo** 50–180 BPM with − / +, or tap the BPM number in time.
  - Strums are timed on the audio clock, so the rhythm stays exact even when
    the phone is busy.
- **String pad** – six strings, low E on the left. Tap a string, or swipe across
  them; several fingers at once work. The strings always sound the selected
  chord; strings the chord does not use stay silent (×).
- **Capo 0–7** – the shape stays the same; chord names, pitches and the note
  shown under each string move up.
- **Neck** – a fretboard beside the chords shows the selected chord as you
  hold it: finger positions with finger numbers, open (○) and muted (×)
  strings. It is drawn from CC0 photo textures (see [ASSETS.md](ASSETS.md)).
- **Strings vibrate** in the strumming area when they are plucked or strummed.
- **Swipe dynamics** – how fast you swipe sets how loud and bright the strings
  are and how tightly they follow each other: a slow swipe is soft and dark, a
  quick flick is loud and bright. Can be switched off in Settings (⚙).
- **Palm mute** – a rosewood bridge strip under the strings. Hold it (with
  another finger, or while auto strum plays) and everything you play is short,
  dark and muted; strings already ringing are damped. Settings: **Hold**
  (mute while touched), **Toggle** (tap on/off) or **Off** (strip hidden).
- **One note per string**, like a real guitar: plucking a string again cuts
  off what it was still ringing, and strings a chord mutes (×) are damped when
  you strum or touch them, so changing chords never leaves stray notes.
- **Mute**, keyboard play (Enter/Space on a chord), and a build stamp in the
  bottom-right corner so you can tell which version is loaded.

The sound is synthesised live (Karplus–Strong plucked-string model, body EQ,
room reverb, compressor); there are no audio files.

## Develop

```bash
npm install
npm run dev     # local server
npm test        # unit tests
npm run build   # type-check + production build into dist/
```

Every push to `main` runs the tests, builds, and deploys to GitHub Pages.

## Layout

| File | What it does |
| --- | --- |
| `src/chords.ts` | Tuning, chord shapes, capo and note-name maths |
| `src/strum.ts` | String-pad touch geometry: zones, edge handling, hysteresis, swept strings |
| `src/pluck.ts` | Plucked-string rendering with exact tuning (pure, testable) |
| `src/geometry.ts` | Where the neck, dots and pad strings are drawn (pure, shared with the tests) |
| `src/art.ts` | Canvas drawing of the neck and strumming area from textures |
| `src/voices.ts` | One-note-per-string decision: fade, cancel or leave the previous note |
| `src/rhythm.ts` | Strum patterns, beat clock, tap tempo |
| `src/settings.ts` | Saved settings with safe defaults |
| `src/audio.ts` | Web Audio graph, voice cache, audio unlock |
| `src/main.ts` | UI, hold-to-strum, string pad |
| `test/` | Chord correctness, finger paths, measured pitch of every playable note, drawing geometry |

See [FINDINGS.md](FINDINGS.md) for what was learned along the way and the
milestone plan.
