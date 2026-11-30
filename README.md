# 智能吉他 · Smart Guitar

A six-string guitar for the phone, held upright. Hold a chord button to strum
it on a steady beat; swipe or tap the strings at the bottom to play them
yourself.

**Play it:** https://jackbauertv24-droid.github.io/smart-guitar/

## Features

- **Hold to strum** – 10 chords (C Am Dm F G Em D A E Bm). Holding one strums
  down/up every 640 ms; releasing stops. With two fingers on two chords, lifting
  the newer one hands the strum back to the one still held.
- **String pad** – six strings, low E on the left. Tap a string, or swipe across
  them; several fingers at once work. The strings always sound the selected
  chord; strings the chord does not use stay silent (×).
- **Capo 0–7** – the shape stays the same; chord names, pitches and the note
  shown under each string move up.
- **Fingering chart** – 指法 opens a 6-string × 5-fret diagram of the selected
  chord with open (○) and muted (×) strings and finger numbers.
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
| `src/audio.ts` | Web Audio graph, voice cache, audio unlock |
| `src/main.ts` | UI, hold-to-strum, string pad, chart |
| `test/` | Chord correctness, finger paths, measured pitch of every playable note |

See [FINDINGS.md](FINDINGS.md) for what was learned along the way and the
milestone plan.
