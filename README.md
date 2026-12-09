# Sing-Along Pals (working title)

## ▶ [Play now](https://thealiasalias.github.io/sing-along-pals/)

A browser toy: write short lyrics, pick characters and voices, choose a
backing track, and hear your pals sing it back — animalese blips or
sustained sung vowels, all synthesized live with the Web Audio API.
No audio files, no backend, no accounts.

See `DESIGN.md` for the full design and `PLAN.md` for the phased build plan
(all phases implemented).

## Features

- **Write lyrics** (up to 8 lines / 200 characters), one row per line, each
  assigned to a performer or to **Everyone** (harmony a third above the lead).
- **Syllables or Letters** singing mode, switchable live (applies at the next
  loop, like other edits).
- **Up to 4 performers**, each with a voice, species (cat/bear/bunny/bird),
  body color, accessory, and name. Characters mouth vowel shapes synced to
  the audio clock, hop on stressed beats, and react to `!` and `?`.
- **7 voices.** The default, **Pip**, and **Momo**/**Baritone** are a
  source-filter *formant synthesizer*: a glottal-pulse excitation driving a
  cascade of four formant resonators, with articulatory consonants (nasal
  murmurs, stop bursts, fricative noise), legato portamento, vibrato and
  breath — the same architecture speech/singing synthesizers use, so it
  reads as a sung voice rather than a tone. **Bloop**, **Mumbly** and
  **Squeaks** are animalese-style babble; **Beepo** is a deliberate square
  robot.
- **3 backing styles** — Sunny Town, Lazy Lofi, Silly March — all synthesized
  (kick/hat/snare/bass/chords), with key, scale, and tempo controls, plus
  independent voice/backing volumes and a backing mute (a cappella).
- **Share** a link (`#s=…`, compressed where supported), **save/load** a
  `.singalong.json` song file (button or drag-and-drop), **export WAV**
  audio, **record video** (WebM/MP4 where supported), and native share on
  mobile where available.
- Settings persist in `localStorage`; a shared link's state overrides them.
- Works at 360px wide, keyboard-operable, dark-mode aware, and honors
  `prefers-reduced-motion` (no hops/particles; mouths still move).

## How the voices work

Three layers, in the order the audio flows:

1. **Studio voices** (default: *Islander*, plus *Tiny* and *Deep*) are sung by
   **eSpeak NG**, the open-source speech synthesizer, compiled to WebAssembly.
   Each syllable is synthesized by eSpeak at a pitch near the song's melody,
   split out of a batched utterance, then replayed at the note's pitch. That
   gives real consonant and vowel articulation — the "island voice" character
   comes from the DSP stage, not from samples.
2. **Formant voices** (*Pip*, *Momo*, *Baritone*) are a dependency-free
   source-filter synthesizer: glottal pulse → four formant resonators, with
   articulatory consonants and vibrato. Instant, no download.
3. **Animalese voices** (*Bloop*, *Mumbly*, *Squeaks*) and the robot
   (*Beepo*) are short, stylized babble.

All voices then pass through the per-performer character bus (nasal
resonance, chorus, echo, muffle, soft clip) and the shared mixer.

**Studio voices download the ~18 MB eSpeak engine the first time they're
used**, then it is cached by the browser. The app shows progress while it
loads, and falls back to the formant synth for that take if the engine can't
load (for example offline).

## Licence

**GPL-3.0-or-later.** This app distributes a combined work with eSpeak NG,
which is GPL-3.0-or-later, so the whole project is licensed the same way.
See `LICENSE` and `NOTICE`. No Nintendo audio or other game assets are
included.

## Run it locally

No build step and no dependencies — any static server works:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

## Working on this repo

Everything is static: no install, no build step, no dependencies.

```bash
python3 -m http.server 8000    # then open http://localhost:8000/
```

**Tests** (pure modules: lyrics, melody, compile, state validation, tuning,
share round-trips, WAV encoding, scheduling). Uses the built-in Node runner:

```bash
node --test tests/
# or, with Bun instead of Node:
bun test tests/
```

**After editing any file in `js/`**, bump the cache-busting version so
browsers load the new modules instead of a cached mix of old and new:

```bash
node scripts/bump-version.mjs 20261210b
```

Every relative import carries that `?v=` tag; the script rewrites them all.

Note: `js/vendor/espeak/` is ~18 MB, so clones and the first page load are
large by design. The engine is only fetched when a Studio voice is used.

## Layout

| Path | Purpose |
|---|---|
| `js/lyrics.js` | text → syllables/letters (pure) |
| `js/melody.js` | units → notes, seeded (pure) |
| `js/compile.js` | state → timeline (pure) |
| `js/espeak-engine.js` | eSpeak NG loading, batched synthesis, speech bank |
| `js/engine-*.js` | speak / sing / blip playback engines |
| `js/voices.js` | voice registry (data only) |
| `js/tuning.js` | per-performer voice controls + presets |
| `js/voice-fx.js`, `js/mix.js` | character DSP bus and mixer |
| `js/player.js`, `js/render.js` | live scheduler and offline render |
| `js/share.js`, `js/export-wav.js`, `js/record.js` | sharing and export |
| `js/character.js` | Canvas characters and stage |
| `voices.html`, `js/voice-lab.js` | dev voice lab |

## Adding a voice

1. Add one object to `VOICES` in `js/voices.js` (see the existing voices for
   the field list; missing fields fall back to engine defaults). It appears
   in the picker automatically — no other code changes.
2. Use the **voice lab** at `voices.html` to tune by ear: sliders for every
   field, a test phrase in syllables/letters mode, and *Copy JSON* to paste
   into the registry.
3. **Voice IDs are permanent** — they're stored in share links and song
   files. Never rename an existing ID; unknown IDs in links fall back to the
   default voice with a notice.

## Notes

- **No filters:** lyrics are never censored. Whatever you type is sung
  as-is (subject to the 8-line / 200-character limits). Imported songs and
  links are still validated for shape and size, and all lyric text is
  rendered with `textContent` — that's about safety, not language.
- **Audio start:** browsers require a user gesture before sound — the first
  tap on Play creates/resumes the `AudioContext`.
- **Video recording** uses `MediaRecorder` + `canvas.captureStream()`. Where
  unsupported (e.g. older iOS Safari) the Record button is hidden.
- Everything is generated in the browser: no samples, no uploads, and a song
  file or link is the whole state (minus the transient playing flag).
- The voice-character DSP was informed by the *measured analysis* published in
  the open-source `tomodachi-life-tts` project (GPL-3.0). No code or audio from
  it is included here — the implementation is fresh Web Audio, and no Nintendo
  audio is used or redistributed. That project contains **no voice samples**:
  it synthesizes speech with eSpeak NG plus this kind of DSP.
