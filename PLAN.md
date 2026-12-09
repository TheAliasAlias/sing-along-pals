# Implementation Plan: Sing-Along Pals

Review of `DESIGN.md` (301 lines) + build plan. Vanilla HTML/CSS/JS, ES modules,
no build step, no npm runtime deps, static GitHub Pages, <500 KB, mobile-first.

**Status: all phases (0–4) implemented.** Phase 0 skeleton, Phase 1 toy core
(lyrics/melody/blips/backing), Phase 2 characters + Sing engine + 6 voices,
Phase 3 multi-performer + share/files/WAV/video, Phase 4 remaining styles +
voice lab + accessibility/deployment polish. The "no filters" question (§1.1)
was confirmed by the author as *no censorship; audio filters allowed*.

## 1. Verdict on the design

**Keep the core architecture. Cut the first ship to a much smaller slice.**

The design's best decision is *compile, then play* (§4): a pure
`compileSong(state) -> timeline`, played live by a lookahead scheduler and
rendered offline by `OfflineAudioContext` through the *same* engines. That one
choice buys determinism, testable melody/lyrics logic, a cappella/backing
mixing, and live/offline parity. The voice-registry-as-data (§7a), permanent
voice IDs, `textContent`-only rendering (§2), and the edge-case list (§13) are
all correct and should be kept verbatim.

The risk is scope, not quality. As written, §15 is three products:

| Product | Milestones in doc | Ship value |
|---|---|---|
| A charming playable toy | 1–4 | The whole point (§1: Play → charm in 10 s) |
| A shareable studio | 6–8 (multi-performer, WAV, links, video) | Retention/sharing |
| A customization suite | 5 (6 voices), 9 (4 species × styles), 10 (voice lab) | Polish |

If you build in doc order, you won't hear a singable toy until milestone 3–4
and won't know if it's charming until then. Reorder so an end-to-end,
press-Play-and-smile slice exists in week 1, then widen.

### Issues to resolve in the design before coding

1. **`"no filters"` — resolved (§2, §16).** Confirmed by the author:
   *no censorship of what can be said/sung; audio `BiquadFilter`s allowed.*
   So the Sing engine keeps its §7b formant design (sawtooth through 2–3
   parallel bandpass filters per vowel) — no additive-synthesis redesign
   needed. The only consequences are the ones §2 already states: render all
   user text with `textContent`, validate imported songs/links, and say so
   in the README.
2. **Timeline timing model is underspecified (§4, §6, §8).** "Tempo changes
   apply at the next bar" + "edits take effect at the next loop" + finite
   exports need one model. Adopt:
   - Timeline events are in **beats** (canonical, tempo-independent).
   - A play session compiles **once** at a fixed tempo; beat→second =
     `startCtxTime + beat * 60/bpm` (plus optional 1-bar count-in).
   - Live playback **loops the compiled timeline** until Stop; edits and
     tempo/granularity changes stop the current loop iteration and recompile
     at the next loop boundary (or immediately restart if paused/stopped).
   - Export/video render **exactly one pass** + 1 s tail. Song-length cap
     (recommend: 8 lines max, ~90 s computed, hard-stop render beyond that).
3. **Engine signature lacks time (§7b).** `play(ctx, dest, noteEvent, voice)`
   must also take absolute `startSec` and `durSec` (converted from beats by
   the player/renderer). Engines must never read `currentTime` themselves
   off-schedule. Also cache one shared noise buffer **per context** (live and
   offline contexts can't share buffers).
4. **Melody placement needs one concrete rule (§6).** "One line =
   `max(2, ceil(units/8))` bars, 8th-note grid" overflows when punctuation
   rests are inserted. Concrete rule: lay units left-to-right on the grid;
   every 8 grid slots opens a new bar; a line therefore occupies as many bars
   as it needs (min 2). Stressed/last units get ×1.5 duration by *borrowing*
   from the following rest/slot, never by shifting later units. Unit tests
   pin this.
5. **Syllable heuristic needs a test corpus (§5).** Vowel-group counting is
   fine, but pin it with a fixed word list (`hello, banana, sing, queue,
   rythm→la fallback, happy, singalong`) in Node tests before tuning by ear.
6. **State schema/validation is named but not specified (§12).** Write the
   validator first (it guards links, files, and localStorage alike): clamp
   tempo 70–140, lines ≤8, total lyric chars ≤200, performers 1–4, whitelist
   enums (`granularity/style/key/scale/species/accessory`), unknown `voiceId`
   → default + notice flag, `seed` int32.
7. **Video/`MediaRecorder` and `CompressionStream` are the two flakiest
   APIs (§11).** iOS Safari support is late/partial for both. Feature-detect
   (`isTypeSupported`, `'CompressionStream' in window`), hide unsupported
   controls, and ship uncompressed base64url links in v1 — add deflate only
   if links exceed ~2,000 chars in practice. Don't let either block the toy.
8. **Character art is a workload, not a detail (§9).** 4 species × 3
   accessories × 4 visemes as hand-drawn Path2D is the largest single chunk
   of code. Parameterize: one `drawCharacter(ctx, x, y, scale, params,
   viseme, mood)` with species = ear/head params + colors. Ship 1 species
   parameterized well; the other three become data.
9. Minor: no self-hosted font in v1 (system rounded stack: `"Trebuchet MS",
   system-ui, …` keeps payload tiny and load instant); visual cues must be
   consumed by `requestAnimationFrame` comparing `audioCtx.currentTime`
   against cue events — never by the scheduler timer (§4 already says this,
   keep it literal in `player.js` vs `main.js`).

### Recommended defaults for §16 open questions

| Question | Recommendation |
|---|---|
| "No filters" meaning | **Confirmed:** no censorship of lyrics; audio filters allowed |
| Unison harmony | Fixed scale-step +2 (a third) for v1; expose later if asked |
| Watermark/title card | None |
| Song length cap | 8 lines / ≤200 chars; export renders one pass + 1 s tail |
| Default granularity | Syllable (§16's own recommendation) |

## 2. File plan (from §4, with additions in bold)

```
/index.html            layout + controls markup (empty containers; JS builds rows)
/voices.html           dev voice lab — Phase 3, stub in Phase 1
/css/style.css         palette vars, dark mode, 360px layout, focus/reduced-motion
/js/main.js            bootstrap, DOM wiring, rAF visual loop, karaoke highlight
/js/state.js           state object, subscribe/emit, validateState() (§12 schema)
/js/lyrics.js          text -> units (§5)          [pure, Node-tested]
/js/melody.js          units -> notes (§6)         [pure, Node-tested]
/js/compile.js         state -> timeline           [pure, Node-tested]
/js/backing.js         chords/drums/bass events + instrument synths (§8)
/js/voices.js          voice registry, data only (§7a)
/js/engine-blip.js     animalese blips (§7b)
/js/engine-sing.js     sustained vowels (§7b)
/js/player.js          lookahead scheduler, per-session gain, cue queue (§4)
/js/render.js          OfflineAudioContext render (§11)
/js/export-wav.js      16-bit WAV encoder
/js/record.js          canvas.captureStream + MediaRecorder (feature-detected)
/js/character.js       parametric Canvas creatures + stage (§9)
/js/share.js           hash/file encode-decode-validate (§11)
/tests/*.test.mjs      node:test — lyrics, melody, compile, share round-trip
/README.md             how to run, add a voice, the no-filtering statement
```

Rules that keep this testable with zero tooling: pure modules (`lyrics`,
`melody`, `compile`, share encode/decode, WAV encoder) must not reference
`window`/`document`; browser-only imports stay in `main/player/record/
character`. Tests run with the built-in runner: `node --test tests/`.

## 3. Core interfaces (fix these before writing engines)

```js
// compile.js — the contract everything else hangs off
compileSong(state) -> {
  bpm, totalBeats, countInBeats,
  events: [ // sorted by beat; types:
    { type:"vocal", beat, durBeats, midi, velocity, performerIndex,
      voiceId, unit:{text,kind,vowel,...}, lineIndex, accent:"!"|"?"|null },
    { type:"kick"|"snare"|"hat", beat, velocity },
    { type:"bass"|"chord", beat, durBeats, midis:[...], style },
    { type:"cue", beat, kind:"unit-start"|"line-start"|"beat", ... } // visuals/karaoke
  ]
}

// engines — same call live and offline
engineBlip.play(ctx, dest, startSec, durSec, noteEvent, voice)
engineSing.play(ctx, dest, startSec, durSec, noteEvent, voice)
// backing instruments likewise: playDrum(ctx,dest,startSec,kind,vel), etc.

// player.js
new Player(ctx) .play(timeline, {voices, style, vols}) .stop()  // generation-token + session gain node
                .onCue(cb)  // fired from rAF visual loop, not the scheduler timer
```

Master chain (both live & offline): per-voice gains → session gain →
`DynamicsCompressor` → dry → master; wet tap → feedback `DelayNode` (~120 ms)
→ master. Recording taps master via `MediaStreamDestination` (live only).

## 4. Phased build order (replaces §15 ordering)

Each phase ends at a runnable page `python3 -m http.server` + green
`node --test`. Payload check (<500 KB total) at every phase.

### Phase 0 — Skeleton & contracts (milestone 1)
- `index.html` + `style.css`: stage canvas, lyrics rows, Play/Stop, "Tap to
  start" overlay; mobile-first 360 px, palette variables, focus styles.
- `state.js` with full validator + defaults + example lyrics; localStorage
  (`singalong.v1`, try/catch) load/save.
- `compile.js` emitting a trivial fixed timeline (4 blip notes/bar);
  `player.js` lookahead scheduler (25 ms tick, 100 ms horizon) against
  `audioCtx.currentTime`; Play beeps. *Exit: Play/Stop works, rapid toggling
  leaks no nodes/styles, no console errors.* (Acceptance 1, 12, 13 partial)

### Phase 1 — The toy core: lyrics → melody → blip (milestones 2–3, trimmed)
- `lyrics.js`: normalization, syllable heuristic, letter mode, punctuation
  rests/accents, "la" fallback. Node tests first (corpus from §1.5 above).
- `melody.js`: mulberry32 seeded by lyrics-hash + `state.seed`; pentatonic
  scales; stepwise contour, chord-tone downbeats, tonic/fifth endings,
  `?` rising ending; letter offsets snapped to scale. Node tests: same
  input+seed ⇒ identical notes (Acceptance 3), range/grid invariants.
- `engine-blip.js` + shared noise buffer; `voices.js` with **2 voices**
  (high bubbly, low mumbly) so the picker/registry proves itself early.
- `backing.js`: **one style** (Sunny Town) — kick/hat/bass/chord synths,
  4-bar loop aligned to phrase bars; backing toggle + volume.
- Syllables/Letters toggle wired live (recompile at loop boundary).
  *Exit: type words → Play → recognizable tune ≤3 s; toggle audibly changes
sound (Acceptance 1, 4). This is the first shippable toy — deploy here.*

### Phase 2 — Looks & sing engine (milestones 4–5, trimmed)
- `character.js`: parameterized creature (1 species, 8 colors from day one —
  colors are data), visemes from `unit.vowel`, blink/breathe idle, beat bob,
  `!`/`?` expressions; karaoke highlight spans built with `textContent`;
  `prefers-reduced-motion` disables hop/particles. Visuals driven by cue
  queue vs audio clock (Acceptance 2 within ~50 ms).
- `engine-sing.js`: sawtooth + vibrato LFO
  + 2–3 formant bandpasses interpolated per vowel, glide scoop, breath noise.
  Add 3 more voices (robotic blip, deep sing, squeaky) — registry-only edits
  prove Acceptance 5. Voices ship: 6 total, but only after engines sound good.
- Voice picker UI generated from registry. *Exit: both engines charming;
  adding a voice = editing `voices.js` only.*

### Phase 3 — Song structure & sharing (milestones 6–8)
- Multi-performer: line→performer chips, paste-splits-to-rows, 1–4 on stage,
  "all" = unison + scale-step +2; only the singing character mouths
  (Acceptance 6).
- `share.js`: song-file save/load (validate, 20 KB cap, drag-drop) first —
  it's simple and testable; then `#s=` link (base64url, uncompressed v1;
  `CompressionStream` deflate-raw as progressive enhancement). Round-trip
  Node tests (Acceptance 7, 8).
- `render.js` + `export-wav.js`: `OfflineAudioContext` at 44100 Hz, same
  engines, 16-bit WAV blob download, progress + Cancel (Acceptance 9).
- `record.js` last: `captureStream` + `MediaStreamDestination` →
  `MediaRecorder` (probe `video/webm` then `video/mp4`), auto-stop at end
  +1 s, hide button if unsupported; native share via `navigator.canShare`
  where available (Acceptance 10).
  *Exit: a song made on desktop plays identically from a link on a phone.*

### Phase 4 — Breadth & polish (milestones 9–10)
- Remaining species (ear/head params), accessories, nameplates.
- Backing styles 2–3 (Lazy Lofi, Silly March) as data objects; key/scale/
  tempo controls exposed (already in state since Phase 0).
- `voices.html` lab: sliders per §7a field, test phrase, Copy-as-JSON.
- Accessibility pass (44 px targets, aria-live lyric line, keyboard-only
  full flow), iOS/Android/Safari/Firefox manual matrix (§14), hidden-tab
  suspend/resume resync, README + Pages deployment from repo root/subpath.

## 5. Testing & acceptance mapping

- **Automated (Node, no deps):** syllable corpus, letter offsets, seeded
  melody determinism + range, `compileSong` bar alignment, validator
  rejects/clamps bad state, share/file round-trips, WAV header bytes.
- **Manual (per §14):** Chrome/Firefox/Safari desktop, Chrome Android, iOS
  Safari — mapped to Acceptance 1–13; the gates that most often fail are
  2 (sync), 10 (video on iOS — acceptable to hide), 12 (clipping at max vol
  with 4 performers + backing: check compressor), 13 (subpath: use only
  relative `./` paths and ES modules, verify under
  `http://localhost:8000/subdir/` locally before pushing).

## 6. Payload budget (guardrail, §2 <500 KB)

JS ~120–180 KB, CSS ~15 KB, HTML ~10 KB, no fonts/images in v1. If it grows,
the voice lab and extra species are the first things to lazy-load/split —
never the core toy.

## 7. First implementation steps (do these next)

1. Phase 0 skeleton with the §3 contracts frozen (`compileSong` timeline,
   engine signatures, player/session-gain stop semantics). The §1.1
   "no filters" question is resolved — no censorship, audio filters allowed.
2. `lyrics.js` + its Node test corpus — smallest pure module, de-risks melody.
