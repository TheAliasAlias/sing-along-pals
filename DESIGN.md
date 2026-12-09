# Design Doc: "Sing-Along Pals" (working title)

## 1. Overview

A browser toy where the player writes short lyrics, chooses one or more characters and voices, picks a backing track, and watches the characters sing the lyrics over simple music. The vocal feel is inspired by Animal Crossing (babbly, pitched "animalese" blips) and Tomodachi Life (synthesized sung vowels that follow a melody). Everything is generated in the browser: no audio files, no backend, no accounts.

**Primary goal:** type words, press Play, and get something charming within 10 seconds.

**Non-goals:** accurate speech synthesis, a full DAW, user accounts, multiplayer, server-hosted recordings.

**Key features**
- Lyrics are sung as either **syllables** or **individual letters** (global toggle, switchable live).
- **Multiple voices**, defined as data in a single registry file so new voices are trivial to add.
- Up to 4 **performers** per song, with lyric lines assigned to performers.
- Sharing and recording: share links, song files, audio export (WAV), video export, and native share on mobile.

## 2. Hard constraints

- Static site only, deployable to GitHub Pages from the repo root or `/docs`.
- Vanilla HTML/CSS/JS with ES modules. No build step and no npm runtime dependencies.
- Audio is Web Audio API only: oscillators, noise buffers, gain envelopes, and the engines described below. No audio samples.
- Visuals are Canvas 2D drawn procedurally. No image assets are required. Fonts are system fonts or one self-hosted font file under 50 KB.
- Relative paths only, so it works under `username.github.io/repo-name/`.
- `AudioContext` must be created or resumed on a user gesture (autoplay policy). Show a "Tap to start" state.
- Mobile-first. Must work at 360px wide with touch input.
- Total payload under 500 KB.

**Decision: "no filters".** Confirmed by the author: this means **no censorship of what can be said/sung** — no profanity or content filtering of lyrics. It does *not* restrict audio processing: `BiquadFilter` nodes (e.g. the Sing engine's formants) are allowed. Consequently, all user text must be rendered with `textContent` (never `innerHTML`), and song files and share links must be validated, since they can carry arbitrary text.

## 3. User flow

1. Landing screen shows the character idling, a lyrics editor pre-filled with example lines, and a big Play button.
2. The player edits lyrics (one row per line, max about 8 lines, about 200 characters in total) and optionally assigns lines to performers.
3. The player optionally changes characters, voices, Syllables/Letters mode, song style, tempo, or key.
4. Play starts the backing music and the performers sing. The current unit (syllable or letter) highlights karaoke-style.
5. Stop returns everyone to idle. Edits made during playback take effect at the next loop or restart (granularity changes at the next line boundary).
6. The player can Share (link), Save song (file), Export audio (WAV), or Record video.

## 4. Architecture

```
/index.html
/voices.html          // dev-only voice lab
/css/style.css
/js/main.js           // bootstrap, UI wiring
/js/state.js          // single state object + subscribe/emit + validation
/js/lyrics.js         // text -> units (syllables or letters)
/js/melody.js         // units -> notes (pure, seeded)
/js/compile.js        // state -> timeline (pure)
/js/voices.js         // voice registry (data only)
/js/engine-blip.js    // animalese-style engine
/js/engine-sing.js    // sustained-vowel engine
/js/backing.js        // drums/bass/chords event generation + instrument voices
/js/player.js         // live lookahead scheduler against audio clock
/js/render.js         // offline render (OfflineAudioContext)
/js/export-wav.js     // WAV encoder
/js/record.js         // video capture (MediaRecorder)
/js/character.js      // Canvas drawing + animation
/js/share.js          // link/file encode, decode, validate
/README.md
```

### Core principle: compile, then play

1. `compileSong(state)` is a **pure function** returning a **timeline**: a sorted array of events (notes, drum hits, chords, visual cues) expressed in beats or seconds. Same state and seed produce the same timeline.
2. The **live player** schedules timeline events on a lookahead clock (a 25 ms timer scheduling about 100 ms ahead) against `audioCtx.currentTime`.
3. The **offline renderer** schedules the entire timeline into an `OfflineAudioContext` for export.

Audio engines accept any `BaseAudioContext` and never know whether they are live or offline.

The Web Audio clock is the single source of truth. Visuals consume the same timeline and fire when the audio clock reaches an event. Never drive audio from `setTimeout` or `requestAnimationFrame`.

## 5. Lyrics processing (`lyrics.js`)

Input is lyric lines. Output is, per line, an array of **units**. A unit is either a syllable or a letter depending on `granularity`.

```js
{ text, kind: "syllable"|"letter", vowel, isStress, wordIndex, lineIndex, restAfter, letter? }
```

**Normalization:** lowercase, trim, collapse whitespace, strip emoji.

**Syllable mode**
- Split into words, then syllables with a lightweight heuristic: count vowel groups, handle silent trailing "e", split VCV as V-CV. Perfect accuracy is not required; slightly wrong syllables are charming.
- Extract a dominant vowel per syllable (a, e, i, o, u, with `y` as i/e) to drive mouth shape and sing formants.

**Letter mode (Animal Crossing-style)**
- Each alphabetic character is one unit. Spaces become a short rest (1/4 beat). Digits and symbols are skipped.
- Each letter gets a fixed pitch offset in scale steps (a to z mapped across about 5 scale steps, repeating), so the same word always sounds the same.
- Vowels are slightly longer and louder than consonants.

**Punctuation (both modes)**
- `,` adds a short rest (half a beat).
- `.` adds a full-beat rest.
- `!` makes the unit louder with a pitch accent and an excited character animation.
- `?` makes the last unit of the line rise in pitch and the character tilt its head.
- `...` adds a long rest and a slight slow-down.

**Fallbacks:** non-English or unknown characters become generic "la" units. Empty input falls back to "la la la".

## 6. Melody generation (`melody.js`)

Goal: always pleasant and singable, with no music theory required from the player. Pure functions only.

- **Deterministic:** seed a small PRNG (mulberry32) from a hash of the lyrics plus `state.seed`. A "Remix tune" button bumps the seed.
- **Scales:** major pentatonic by default. Options: minor pentatonic, major.
- **Key:** selectable (C, D, F, G, A) via transposition.
- **Structure:** one lyric line is one phrase of `max(2, ceil(units / 8))` bars in 4/4. Units are distributed on an 8th-note grid in syllable mode and a 16th-note grid in letter mode. Longer notes land on stressed units and on the last unit of the line.
- **Contour rules:**
  - Prefer stepwise motion (±1 scale step), with occasional ±2 or ±3 leaps.
  - On downbeats, snap to a chord tone of the current chord.
  - Phrase ends resolve to the tonic or fifth. `?` ends on the second or fifth, rising.
  - Range stays within about one octave plus a fifth.
- **Letter mode:** the seeded melody supplies the underlying contour. Each letter's fixed offset is added on top and snapped to the scale, so tunes stay pleasant while sounding like babble.
- **Output note event:**
  `{ beat, midi, durBeats, unit, velocity, performerIndex, voiceId }`

## 7. Voice system

### 7a. Voice registry (`voices.js`)

All voices live in one file exporting an array of plain objects. The UI voice picker is generated from it. Adding a voice means adding one object, with no other code changes.

```js
{
  id: "bloop",            // unique and permanent; stored in share links, never rename
  name: "Bloop",
  engine: "blip",         // "blip" | "sing"
  waveform: "triangle",   // sine | triangle | square | sawtooth
  transpose: 12,          // semitones relative to the melody
  jitterCents: 15,        // random pitch wobble per unit
  env: { attack: 0.005, decay: 0.06, sustain: 0, release: 0.02 },
  blipMs: { syllable: 90, letter: 45 },
  vibrato: { rate: 5.5, depthCents: 0, delay: 0.15 },
  vowelPitch: { a: 0, e: 1, i: 2, o: -1, u: -2 },   // semitone nudges (blip engine)
  vowels: { a: [800,1200], e: [400,2000], i: [300,2300], o: [500,900], u: [350,700] }, // sing engine formants (Hz)
  formantScale: 1.0,
  consonantNoise: 0.5,    // 0-1 level of plosive/sibilant bursts
  glide: 0.03,            // seconds of pitch scoop into each note
  defaultCharacter: { species: "cat", colorIndex: 2 }  // optional
}
```

- Any missing field falls back to engine defaults, so a minimal voice can be three lines.
- Ship **6 voices:** two Animalese-style (high bubbly, low mumbly), one robotic (square wave, no jitter), one Tomodachi-style sung, one deep sung, and one squeaky silly voice.
- Deprecated voices must keep working. An unknown `voiceId` in a link or file falls back to the default voice with a small notice.
- **Voice lab (`/voices.html`, dev-only):** sliders for every field, a test phrase, a Syllables/Letters toggle, and a "Copy as JSON" button for pasting into the registry.

### 7b. Engines

Both engines expose `play(ctx, destination, noteEvent, voice)` and accept any `BaseAudioContext`.

**Blip engine (Animalese)**
- Each unit triggers a very short oscillator burst (about 40 to 90 ms, from `blipMs`) with a fast attack and quick decay.
- Pitch is the melody note's frequency plus `transpose`, the `vowelPitch` nudge, and random jitter.
- Consonant flavor: plosives (p, t, k, b, d, g) get a roughly 10 ms noise click. Sibilants (s, sh, ch, f) get a short noise burst. Scaled by `consonantNoise`.
- In letter mode it uses the shorter `blipMs.letter`.

**Sing engine (Tomodachi-style)**
- Sustained vowel for the full note duration: a sawtooth oscillator with a vibrato LFO (fading in after `vibrato.delay`) feeding 2 to 3 parallel formant bands set from `vowels` scaled by `formantScale`. Interpolate between consecutive vowels over about 30 to 50 ms (`exponentialRampToValueAtTime`).
- ADSR from `env`. A tiny noise component at onset adds breathiness. Pitch scoop (starting slightly flat and gliding in over `glide`) adds the characteristic wobbly-cute feel.
- In letter mode, notes are shortened and consonants use a neutral "uh" formant.
- **Implementation note:** unaffected by the "no filters" decision in section 2 (confirmed: no censorship, audio filters allowed), so the formant design stands as written.

**Shared output**
- Per-voice gain into a master bus with a limiter (`DynamicsCompressor`) and a small feedback-delay "room" (about 120 ms, low feedback).
- No clipping when many units stack. Always schedule stop times so oscillators never leak.

### 7c. Multiple voices in one song

- A song has **1 to 4 performers**, each `{ voiceId, character }`.
- Each lyric line is assigned to a performer or to **"all"** (unison, with the other performers singing a third above).
- **Lyrics editor:** a list of line rows, each with a text input and a performer chip. "Add line" appends a row. Pasting multi-line text splits into rows.

## 8. Backing music (`backing.js`)

- Tempo 70 to 140 BPM, default 100. Tempo changes apply at the next bar.
- **Three styles to start,** each a data object with chord progression, drum pattern, bass pattern, and chord voicing:
  1. **Sunny Town:** I–vi–IV–V, soft kick and hat, plucky bass, bell-like chord stabs. Bright and cozy.
  2. **Lazy Lofi:** ii–V–I–vi, brushed hats, mellow electric-piano-ish chords (triangle plus gentle envelope). Chill.
  3. **Silly March:** I–IV–I–V, oompah bass and snare, kazoo-ish square chords. Goofy.
- **Instruments, all synthesized:** kick (sine with fast pitch drop), snare and hat (noise bursts), bass (triangle), chords (detuned triangles or squares with a plucky envelope).
- The progression loops every 4 bars, and melody phrases align to bar boundaries. Optional 1-bar count-in.
- Backing has its own volume and a Mute toggle ("a cappella").
- Backing events are part of the compiled timeline, like vocal events.

## 9. Characters (`character.js`)

Chunky, rounded, cute blob animals in the Animal Crossing and Tomodachi spirit. **Create original designs; do not copy any existing game's characters or IP.**

- **Rendering:** Canvas 2D with procedural shapes (Path2D), so the stage can be captured as video. Draw at device pixel ratio and scale cleanly.
- **Customization (v1):** 4 species silhouettes (cat-ish, bear-ish, bunny-ish, bird-ish), 8 body color swatches, an optional accessory (bow, hat, glasses), and a name field shown on a small nameplate.
- **Mouth shapes (visemes)** driven by the unit's vowel: closed (idle and rests), small-open (e, i), wide-open (a), round (o, u). The mouth opens on note start (scaled by velocity) and closes shortly before note end, interpolated over about 60 ms.
- **Idle:** slow breathing (scale 1.00 to 1.02), blink every 3 to 5 seconds, subtle sway.
- **Singing:** head bob on each beat, a small hop on stressed units, eye squint on held notes, cheek puff on `!`, head tilt on `?`.
- **Rests:** look around or tilt head.
- **Multiple performers:** the stage shows 1 to 4 characters. Only the performer singing the current line animates its mouth; others bob quietly. "All" lines animate everyone.
- **Stage:** a simple backdrop (soft gradient plus a few shapes) and optional floating music notes spawning from the mouth.
- **Lyric display:** karaoke-style line under the stage with the active unit highlighted.
- Respect `prefers-reduced-motion`: disable hops and floating notes, keep mouth movement and highlighting.

## 10. UI/UX

- **Layout (mobile first):** stage on top (about 50% height), then the line-row lyrics editor, a control row, and a large thumb-reachable Play/Stop button.
- **Controls:** Syllables/Letters toggle, per-performer picker (character, color, accessory, voice), song style cards, tempo slider, key dropdown, Remix tune, backing on/off with volume, and a Share/Export menu.
- **Visual direction:** warm, rounded, playful, and readable. One friendly rounded typeface (system rounded stack or one small self-hosted font). The characters are the visual hero; controls stay quiet. Define a 5 to 6 color palette as CSS variables with a dark-mode variant. Avoid generic template styling.
- **Microcopy:** short, plain, active ("Play", "Remix tune", "Copy link", "Tap to start"). Errors say what went wrong and how to fix it.
- **Accessibility:** everything keyboard-operable with visible focus, aria-labels on icon buttons, `aria-live` for the current lyric, touch targets of at least 44px, sufficient contrast.
- **Empty state:** pre-filled example lyrics so the first Play always works.
- **Persistence:** last-used settings in `localStorage` (wrapped in try/catch), overridden by a share hash if present.

## 11. Sharing and recording

| Method | How |
|---|---|
| **Link** | State to JSON, compressed with `CompressionStream("deflate-raw")`, base64url in `location.hash` (`#s=...`). Falls back to uncompressed if unsupported. Warn if the URL exceeds about 2,000 characters. |
| **Song file** | "Save song" downloads `name.singalong.json`. "Load song" accepts the file or drag-and-drop. Validate schema and cap size (about 20 KB) before loading. |
| **Audio file** | "Export audio" runs the offline render (faster than real time), encodes **16-bit WAV** in JS, and downloads it. |
| **Video** | "Record video" plays the song live while `canvas.captureStream()` plus an `AudioContext` `MediaStreamDestination` feed `MediaRecorder`. Output is WebM or MP4 depending on browser support (feature-detect with `MediaRecorder.isTypeSupported`). |
| **Native share** | Where `navigator.canShare({ files })` is true (mostly mobile), offer the Web Share sheet for the exported audio or video file. |

Notes:
- Recording stops automatically at song end plus a 1 second tail.
- Export UI shows progress and a Cancel button.
- If video recording is unsupported, hide the button rather than showing an error.
- Consider a song length cap (for example 2 minutes) to keep exports and links manageable.
- All imported text (links and files) is untrusted: validate, cap lengths, render with `textContent`.

## 12. State model

```js
{
  lines: [{ text: "string", performer: 0 }],   // performer index, or "all"
  performers: [{ voiceId: "bloop", character: { species, colorIndex, accessory, name } }],
  granularity: "syllable" | "letter",
  seed: 12345,
  style: "sunny" | "lofi" | "march",
  tempo: 100,
  key: "C",
  scale: "majorPent",
  backingOn: true,
  backingVol: 0.6,
  voiceVol: 0.9,
  playing: false
}
```

All modules read from this single state and subscribe to changes. UI events mutate it through setters only. Persisted and shared state excludes `playing`. Share links store `voiceId` values, so voice IDs are permanent.

## 13. Edge cases

- Lyrics blank, too long, or non-English (unknown characters become "la" units).
- Unknown `voiceId` in a link or file: use the default voice and show a small notice.
- Malformed hash or song file: fall back to defaults, with a clear message.
- Lyrics always rendered with `textContent`. No profanity filtering is applied (deliberate); state this in the README.
- Tab hidden mid-playback: suspend and resume the `AudioContext` cleanly and resync visuals.
- iOS Safari: unlock audio on first tap, mind the mute switch, and test `MediaRecorder` support early (it is limited).
- Rapid Play/Stop toggling must cancel all scheduled nodes (track and stop them, or use a per-session gain node that gets disconnected).
- Tempo and granularity changes during playback apply at the next bar or line boundary.
- Very long notes must not leak oscillators.
- Offline render must match live playback. Verify by comparing compiled timelines rather than audio.

## 14. Testing and acceptance

Manual checklist on Chrome, Firefox, Safari (desktop and iOS), and Chrome Android. Pure functions (syllable splitting, seeded melody, timeline compilation, hash encode/decode) are unit-testable with plain Node scripts.

**Acceptance criteria**
1. A first-time visitor presses Play and hears a recognizable sung version of the default lyrics within 3 seconds of interaction.
2. Mouth movement is visibly synced to audio (within about 50 ms).
3. The same lyrics and seed always produce the same melody.
4. Toggling Letters/Syllables changes how the same lyrics sound, and mouths follow the units.
5. Adding a new voice requires editing only `voices.js`, and it appears in the picker with no other changes.
6. A song with 2 or more performers assigns lines correctly, and each character animates only on its own lines.
7. A shared link reproduces the exact song and characters.
8. A saved song file reloads to an identical song.
9. An exported WAV plays in a standard player with the same notes as live playback.
10. Video recording produces a playable file where supported, and the control is hidden where not.
11. Works at 360px width with no horizontal scroll.
12. No console errors, and no clipping or glitches at maximum volume.
13. Loads and works from a GitHub Pages subpath.

## 15. Milestones

1. **Skeleton:** page layout, state, and the compile, timeline, live player split, with a test beep on Play.
2. **Backing track:** one style playing in tempo with start/stop.
3. **Lyrics to units to melody:** console-verified, then audible via the blip engine, with the Syllables/Letters toggle.
4. **Canvas character v1:** one species with visemes and beat bob synced to timeline events.
5. **Voice registry and all 6 voices,** then the sing engine.
6. **Multi-performer lyrics editor** and multi-character stage.
7. **Offline render and WAV export,** plus song file save/load.
8. **Link sharing with compression,** then video recording and native share.
9. **Customization and styles:** remaining species, palettes, and backing styles.
10. **Voice lab page, accessibility, mobile pass, README, and deployment** (Pages settings and a "how to add a voice" guide).

## 16. Open questions

- ~~Confirm the "no filters" interpretation (section 2).~~ Resolved: "no filters" means no censorship of lyrics; audio filters are allowed (see section 2).
- Should "all" (unison) lines use a fixed third above, or let the player choose the harmony interval?
- Should video export include a watermark or title card? This doc assumes none.
- Is a hard cap on song length wanted (and what value)?
- Is per-syllable or per-letter the better default? This doc recommends per-syllable.
