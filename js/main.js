// Bootstrap + UI wiring (DESIGN §3, §10, §11).
// Phase 3: per-line lyric rows with performer assignment, performer cards,
// share links/files, WAV export, video recording, native share.
// Visuals: the rAF loop drains player.pollCues() and drives mouths, hops,
// particles, and the karaoke highlight off the audio clock.
// All user text reaches the DOM via textContent/value properties only.

import { compileSong } from "./compile.js?v=20261210a";
import { createState, toPersistable } from "./state.js?v=20261210a";
import { Player } from "./player.js?v=20261210a";
import { VOICES, getVoice } from "./voices.js?v=20261210a";
import { BODY_COLORS, NoteParticles, drawStage } from "./character.js?v=20261210a";
import { TUNING_CONTROLS, VOICE_PRESETS, applyTuning, resolveTuning } from "./tuning.js?v=20261210a";
import { prepareSpeakBank, prepareSpeechBank } from "./espeak-engine.js?v=20261210a";
import {
  SHARE_URL_WARN_LENGTH,
  decodeShareTokenAsync,
  decodeSongFile,
  encodeShareTokenAsync,
  encodeSongFile,
  hashForToken,
  shareTokenFromHash,
  songFileName,
} from "./share.js?v=20261210a";
import { renderSongWav } from "./render.js?v=20261210a";
import {
  isVideoRecordingSupported,
  pickVideoMimeType,
  startRecording,
  videoFileExtension,
} from "./record.js?v=20261210a";

// v2: the default voice became a sung formant voice. Bumping the key drops
// stale v1 settings so returning visitors hear the new engine instead of
// the old cached "bloop" blips. Shared links still carry explicit voices.
const STORAGE_KEY = "singalong.v2";
const SPECIES_OPTIONS = [
  ["cat", "Cat"],
  ["bear", "Bear"],
  ["bunny", "Bunny"],
  ["bird", "Bird"],
];
const ACCESSORY_OPTIONS = [
  ["none", "None"],
  ["bow", "Bow"],
  ["hat", "Hat"],
  ["glasses", "Glasses"],
];

function loadPersisted() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function persist(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toPersistable(state)));
  } catch {
    // Non-fatal.
  }
}

// --- DOM refs ------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const lineRowsEl = $("line-rows");
const lyricsCountEl = $("lyrics-count");
const addLineBtn = $("add-line");
const performerCardsEl = $("performer-cards");
const addPerformerBtn = $("add-performer");
const karaokeEl = $("karaoke");
const canvas = $("stage");
const stageCtx = canvas.getContext("2d");
const statusEl = $("status");
const playButton = $("play-toggle");
const modeSingBtn = $("mode-sing");
const modeSpeakBtn = $("mode-speak");
const modeSyllableBtn = $("mode-syllable");
const modeLetterBtn = $("mode-letter");
const styleSelect = $("style-select");
const keySelect = $("key-select");
const scaleSelect = $("scale-select");
const tempoRange = $("tempo-range");
const tempoValue = $("tempo-value");
const backingToggle = $("backing-toggle");
const backingVolEl = $("backing-vol");
const voiceVolEl = $("voice-vol");
const remixButton = $("remix-tune");
const shareLinkBtn = $("share-link");
const saveSongBtn = $("save-song");
const songFileInput = $("song-file");
const exportWavBtn = $("export-wav");
const recordBtn = $("record-video");
const nativeShareBtn = $("native-share");
const cancelBtn = $("export-cancel");

if (!isVideoRecordingSupported()) recordBtn.hidden = true;

// --- State ---------------------------------------------------------------------
const store = createState(loadPersisted());

function setStatus(message) {
  statusEl.textContent = message;
}

// --- Audio ---------------------------------------------------------------------
let audioCtx = null;
let player = null;

// One Map for the whole session; we merge new syllables into it so a running
// player picks them up. Studio voices are synthesized by eSpeak NG.
const liveSpeakBank = new Map();
let speakWarmTimer = null;

function voicesById(state) {
  return new Map(
    state.performers.map((p) => [p.voiceId, applyTuning(getVoice(p.voiceId), p.tuning)]),
  );
}

function needsStudio(bankVoices) {
  return [...bankVoices.values()].some((v) => v.engine === "speak");
}

async function warmStudioBank(timeline, { onProgress = null, notice = true } = {}) {
  const state = store.getState();
  const byId = voicesById(state);
  if (!needsStudio(byId)) return true;
  try {
    const bank = state.mode === "speak"
      ? await prepareSpeechBank({ lines: state.lines, voicesById: byId, onProgress })
      : await prepareSpeakBank({
          vocalEvents: timeline.events.filter((e) => e.type === "vocal"),
          voicesById: byId,
          onProgress,
        });
    for (const [key, value] of bank) liveSpeakBank.set(key, value);
    return true;
  } catch (err) {
    if (notice) {
      setStatus(`Studio voice unavailable (${err?.message ?? err}) — using the built-in synth.`);
    }
    return false;
  }
}

async function ensurePlayer() {
  if (!audioCtx) {
    const Ctor = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctor) throw new Error("Sorry — this browser has no Web Audio support.");
    audioCtx = new Ctor();
    player = new Player(audioCtx);
  }
  if (audioCtx.state === "suspended") await audioCtx.resume();
  return player;
}

function applyVolumesToPlayer() {
  const s = store.getState();
  player?.setVolumes({ voiceVol: s.voiceVol, backingVol: s.backingVol, backingOn: s.backingOn });
}

function noteIfPlaying(message) {
  if (player?.playing) setStatus(message);
  scheduleStudioWarm();
}

// Lyrics/voice edits add new syllables; synthesize them in the background so
// the next loop doesn't fall back to the other engine mid-song.
function scheduleStudioWarm() {
  if (!player?.playing) return;
  clearTimeout(speakWarmTimer);
  speakWarmTimer = setTimeout(() => {
    const timeline = compileSong(store.getState());
    void warmStudioBank(timeline, { notice: false });
  }, 700);
}

// --- Lyrics rows ---------------------------------------------------------------
let lineRowRefs = [];
let lastPerformerSignature = "";

function performerSignature(state) {
  return state.performers.map((p) => p.character.name).join("|");
}

function populatePerformerSelect(select, state, value) {
  select.textContent = "";
  state.performers.forEach((performer, i) => {
    const option = document.createElement("option");
    option.value = String(i);
    option.textContent = performer.character.name || `Performer ${i + 1}`;
    select.appendChild(option);
  });
  const allOption = document.createElement("option");
  allOption.value = "all";
  allOption.textContent = "Everyone";
  select.appendChild(allOption);
  select.value = String(value);
}

function updateLine(index, patch) {
  const lines = store.getState().lines.map((line, i) => (i === index ? { ...line, ...patch } : line));
  store.setState({ lines });
}

function buildLineRows(state) {
  lineRowsEl.textContent = "";
  lineRowRefs = state.lines.map((line, i) => {
    const row = document.createElement("div");
    row.className = "line-row";

    const input = document.createElement("input");
    input.type = "text";
    input.value = line.text;
    input.placeholder = "Type a line…";
    input.setAttribute("aria-label", `Lyric line ${i + 1}`);
    input.addEventListener("input", () => updateLine(i, { text: input.value }));
    input.addEventListener("paste", (event) => handleLinePaste(event, i));

    const select = document.createElement("select");
    populatePerformerSelect(select, state, line.performer);
    select.setAttribute("aria-label", `Who sings line ${i + 1}`);
    select.addEventListener("change", () => {
      updateLine(i, { performer: select.value === "all" ? "all" : Number(select.value) });
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "remove-button";
    removeBtn.textContent = "×";
    removeBtn.setAttribute("aria-label", `Remove line ${i + 1}`);
    removeBtn.addEventListener("click", () => {
      const lines = store.getState().lines.filter((_, idx) => idx !== i);
      store.setState({ lines: lines.length ? lines : [{ text: "", performer: 0 }] });
    });

    row.append(input, select, removeBtn);
    lineRowsEl.appendChild(row);
    return { input, select, removeBtn };
  });
  lastPerformerSignature = performerSignature(state);
}

function handleLinePaste(event, index) {
  const text = event.clipboardData?.getData("text") ?? "";
  if (!text.includes("\n")) return;
  event.preventDefault();
  const parts = text.replace(/\r\n/g, "\n").split("\n");
  if (parts.at(-1) === "") parts.pop();
  const current = store.getState().lines;
  const lines = [...current];
  lines[index] = { ...current[index], text: parts[0] };
  const inserts = parts.slice(1).map((t) => ({ text: t, performer: current[index].performer }));
  lines.splice(index + 1, 0, ...inserts);
  store.setState({ lines: lines.slice(0, 8) });
  // Focus the first pasted continuation row.
  const nextInput = lineRowRefs[index + 1]?.input;
  if (nextInput) {
    nextInput.focus();
    nextInput.setSelectionRange?.(nextInput.value.length, nextInput.value.length);
  }
}

function syncLineRows(state) {
  if (lineRowRefs.length !== state.lines.length) buildLineRows(state);
  const signature = performerSignature(state);
  if (signature !== lastPerformerSignature) {
    lineRowRefs.forEach((ref, i) => populatePerformerSelect(ref.select, state, state.lines[i].performer));
    lastPerformerSignature = signature;
  }
  state.lines.forEach((line, i) => {
    const ref = lineRowRefs[i];
    if (ref.input !== document.activeElement && ref.input.value !== line.text) {
      ref.input.value = line.text;
    }
    const wanted = String(line.performer);
    if (ref.select.value !== wanted) ref.select.value = wanted;
    ref.removeBtn.disabled = state.lines.length <= 1;
  });
  const total = state.lines.reduce((n, l) => n + l.text.length, 0);
  lyricsCountEl.textContent = `${total}/200 characters`;
  addLineBtn.disabled = state.lines.length >= 8;
}

addLineBtn.addEventListener("click", () => {
  const lines = [...store.getState().lines, { text: "", performer: 0 }];
  store.setState({ lines });
  lineRowRefs.at(-1)?.input.focus();
});

// --- Performer cards -----------------------------------------------------------
let performerRefs = [];

function patchPerformer(index, mutate) {
  const performers = store.getState().performers.map((performer, i) => {
    if (i !== index) return performer;
    const copy = { ...performer, character: { ...performer.character } };
    mutate(copy);
    return copy;
  });
  store.setState({ performers });
}

function buildOption(select, value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  select.appendChild(option);
  return option;
}

function labeledSelect(labelText, options, value, onChange) {
  const label = document.createElement("label");
  label.appendChild(document.createTextNode(labelText));
  const select = document.createElement("select");
  for (const [value2, text] of options) buildOption(select, value2, text);
  select.value = value;
  select.addEventListener("change", onChange);
  label.appendChild(select);
  return { label, select };
}

function buildPerformerCards(state) {
  performerCardsEl.textContent = "";
  performerRefs = state.performers.map((performer, i) => {
    const card = document.createElement("div");
    card.className = "performer-card";

    const head = document.createElement("div");
    head.className = "card-head";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.value = performer.character.name;
    nameInput.setAttribute("aria-label", `Performer ${i + 1} name`);
    nameInput.addEventListener("input", () => {
      patchPerformer(i, (p) => {
        p.character.name = nameInput.value;
      });
    });
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "remove-button";
    removeBtn.textContent = "×";
    removeBtn.setAttribute("aria-label", `Remove performer ${i + 1}`);
    removeBtn.addEventListener("click", () => removePerformer(i));
    head.append(nameInput, removeBtn);

    const fields = document.createElement("div");
    fields.className = "performer-fields";
    const voiceField = labeledSelect(
      "Voice",
      VOICES.map((v) => [v.id, v.name]),
      performer.voiceId,
      (e) => patchPerformer(i, (p) => { p.voiceId = e.target.value; }),
    );
    const speciesField = labeledSelect(
      "Species",
      SPECIES_OPTIONS,
      performer.character.species,
      (e) => patchPerformer(i, (p) => { p.character.species = e.target.value; }),
    );
    const accessoryField = labeledSelect(
      "Accessory",
      ACCESSORY_OPTIONS,
      performer.character.accessory,
      (e) => patchPerformer(i, (p) => { p.character.accessory = e.target.value; }),
    );
    fields.append(voiceField.label, speciesField.label, accessoryField.label);

    const swatches = document.createElement("div");
    swatches.className = "swatches";
    swatches.setAttribute("role", "group");
    swatches.setAttribute("aria-label", `Body color for performer ${i + 1}`);
    const swatchBtns = BODY_COLORS.map((color, colorIndex) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch";
      btn.style.background = color;
      btn.setAttribute("aria-label", `Body color ${colorIndex + 1}`);
      btn.setAttribute("aria-pressed", String(colorIndex === performer.character.colorIndex));
      btn.addEventListener("click", () => {
        patchPerformer(i, (p) => { p.character.colorIndex = colorIndex; });
      });
      swatches.appendChild(btn);
      return btn;
    });

    // Voice tuning: the reference app's character controls, per performer.
    const tuningPanel = document.createElement("details");
    tuningPanel.className = "tuning";
    const summary = document.createElement("summary");
    summary.textContent = "Voice tuning";
    tuningPanel.appendChild(summary);

    const presetRow = document.createElement("div");
    presetRow.className = "tuning-preset";
    const presetLabel = document.createElement("label");
    presetLabel.textContent = "Preset";
    const presetSelect = document.createElement("select");
    presetSelect.id = `tune-preset-${i}`;
    presetLabel.setAttribute("for", presetSelect.id);
    const blankOption = document.createElement("option");
    blankOption.value = "";
    blankOption.textContent = "Custom";
    presetSelect.appendChild(blankOption);
    for (const preset of VOICE_PRESETS) {
      const option = document.createElement("option");
      option.value = preset.id;
      option.textContent = preset.name;
      presetSelect.appendChild(option);
    }
    presetSelect.addEventListener("change", () => {
      const preset = VOICE_PRESETS.find((pr) => pr.id === presetSelect.value);
      if (!preset) return;
      patchPerformer(i, (p) => {
        p.tuning = { ...preset.tuning };
      });
      noteIfPlaying("Playing — voice changes apply at the next loop.");
    });
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "small-button";
    resetBtn.textContent = "Reset";
    resetBtn.setAttribute("aria-label", `Reset voice tuning for performer ${i + 1}`);
    resetBtn.addEventListener("click", () => {
      patchPerformer(i, (p) => {
        delete p.tuning;
      });
      presetSelect.value = "";
      noteIfPlaying("Playing — voice changes apply at the next loop.");
    });
    presetRow.append(presetLabel, presetSelect, resetBtn);
    tuningPanel.appendChild(presetRow);

    const tuningGrid = document.createElement("div");
    tuningGrid.className = "tuning-grid";
    const tuningSliders = new Map();
    for (const control of TUNING_CONTROLS) {
      const row = document.createElement("div");
      row.className = "tuning-row";
      const label = document.createElement("label");
      label.textContent = control.label;
      const inputId = `tune-${i}-${control.key}`;
      label.setAttribute("for", inputId);
      const input = document.createElement("input");
      input.type = "range";
      input.id = inputId;
      input.min = String(control.min);
      input.max = String(control.max);
      input.step = String(control.step ?? 1);
      const output = document.createElement("output");
      output.setAttribute("for", inputId);
      input.addEventListener("input", () => {
        const value = Number(input.value);
        output.textContent = `${value}${control.unit ?? ""}`;
        patchPerformer(i, (p) => {
          p.tuning = { ...(p.tuning ?? {}), [control.key]: value };
        });
      });
      input.addEventListener("change", () => {
        presetSelect.value = "";
        noteIfPlaying("Playing — voice changes apply at the next loop.");
      });
      row.append(label, input, output);
      tuningGrid.appendChild(row);
      tuningSliders.set(control.key, { input, output, control });
    }
    tuningPanel.appendChild(tuningGrid);

    card.append(head, fields, swatches, tuningPanel);
    performerCardsEl.appendChild(card);
    return {
      nameInput,
      removeBtn,
      voiceSelect: voiceField.select,
      speciesSelect: speciesField.select,
      accessorySelect: accessoryField.select,
      swatchBtns,
      presetSelect,
      tuningSliders,
    };
  });
}

function removePerformer(index) {
  const s = store.getState();
  if (s.performers.length <= 1) return;
  const performers = s.performers.filter((_, i) => i !== index);
  const lines = s.lines.map((line) => {
    if (line.performer === "all") return line;
    if (line.performer === index) return { ...line, performer: 0 };
    if (line.performer > index) return { ...line, performer: line.performer - 1 };
    return line;
  });
  store.setState({ performers, lines });
}

function syncPerformerCards(state) {
  if (performerRefs.length !== state.performers.length) buildPerformerCards(state);
  state.performers.forEach((performer, i) => {
    const ref = performerRefs[i];
    if (ref.nameInput !== document.activeElement && ref.nameInput.value !== performer.character.name) {
      ref.nameInput.value = performer.character.name;
    }
    ref.voiceSelect.value = performer.voiceId;
    ref.speciesSelect.value = performer.character.species;
    ref.accessorySelect.value = performer.character.accessory;
    ref.removeBtn.disabled = state.performers.length <= 1;
    ref.swatchBtns.forEach((btn, colorIndex) => {
      btn.setAttribute("aria-pressed", String(colorIndex === performer.character.colorIndex));
    });

    const voice = VOICES.find((v) => v.id === performer.voiceId) ?? VOICES[0];
    const resolved = resolveTuning(voice, performer.tuning);
    for (const [key, { input, output, control }] of ref.tuningSliders) {
      const value = resolved[key];
      if (input !== document.activeElement && Number(input.value) !== value) {
        input.value = String(value);
      }
      output.textContent = `${Math.round(Number(input.value))}${control.unit ?? ""}`;
    }
    if (ref.presetSelect === document.activeElement) {
      // leave the preset label alone while the user is choosing
    } else if (!performer.tuning) {
      ref.presetSelect.value = "";
    }
  });
  addPerformerBtn.disabled = state.performers.length >= 4;
}

addPerformerBtn.addEventListener("click", () => {
  const s = store.getState();
  if (s.performers.length >= 4) return;
  const voice = VOICES[s.performers.length % VOICES.length];
  const defaults = voice.defaultCharacter ?? {};
  store.setState({
    performers: [
      ...s.performers,
      {
        voiceId: voice.id,
        character: {
          species: defaults.species ?? "cat",
          colorIndex: defaults.colorIndex ?? 0,
          accessory: "none",
          name: `Pal ${s.performers.length + 1}`,
        },
      },
    ],
  });
  const nameInput = performerRefs.at(-1)?.nameInput;
  if (nameInput) {
    nameInput.focus();
    nameInput.select();
  }
  noteIfPlaying("Playing — the new performer joins at the next loop.");
});

// --- Controls --------------------------------------------------------------------
function renderControls(state) {
  const speaking = state.mode === "speak";
  modeSingBtn?.setAttribute("aria-pressed", String(!speaking));
  modeSpeakBtn?.setAttribute("aria-pressed", String(speaking));
  // Granularity only means something when singing.
  modeSyllableBtn.disabled = speaking;
  modeLetterBtn.disabled = speaking;
  modeSyllableBtn.setAttribute("aria-pressed", String(!speaking && state.granularity === "syllable"));
  modeLetterBtn.setAttribute("aria-pressed", String(!speaking && state.granularity === "letter"));
  styleSelect.value = state.style;
  keySelect.value = state.key;
  scaleSelect.value = state.scale;
  tempoRange.value = String(state.tempo);
  tempoValue.textContent = String(state.tempo);
  backingToggle.checked = state.backingOn;
  backingVolEl.value = String(Math.round(state.backingVol * 100));
  voiceVolEl.value = String(Math.round(state.voiceVol * 100));
}

store.subscribe((state) => {
  persist(state);
  renderControls(state);
  syncLineRows(state);
  syncPerformerCards(state);
  if (player?.playing) {
    // Lyrics/performer edits are picked up by the loop-boundary recompile;
    // volume changes apply immediately.
    applyVolumesToPlayer();
  }
});
renderControls(store.getState());
syncLineRows(store.getState());
syncPerformerCards(store.getState());

modeSingBtn?.addEventListener("click", () => {
  const wasSinging = store.getState().mode === "sing";
  store.setState({ mode: "sing" });
  if (!wasSinging) void restartPlayback();
});
modeSpeakBtn?.addEventListener("click", () => {
  const wasSpeaking = store.getState().mode === "speak";
  store.setState({ mode: "speak" });
  if (!wasSpeaking) void restartPlayback();
});
modeSyllableBtn.addEventListener("click", () => {
  store.setState({ granularity: "syllable" });
  noteIfPlaying("Playing — changes apply at the next loop.");
});
modeLetterBtn.addEventListener("click", () => {
  store.setState({ granularity: "letter" });
  noteIfPlaying("Playing — changes apply at the next loop.");
});
styleSelect.addEventListener("change", () => {
  store.setState({ style: styleSelect.value });
  noteIfPlaying("Playing — style changes apply at the next loop.");
});
keySelect.addEventListener("change", () => {
  store.setState({ key: keySelect.value });
  noteIfPlaying("Playing — changes apply at the next loop.");
});
scaleSelect.addEventListener("change", () => {
  store.setState({ scale: scaleSelect.value });
  noteIfPlaying("Playing — changes apply at the next loop.");
});
tempoRange.addEventListener("input", () => {
  store.setState({ tempo: Number(tempoRange.value) });
  noteIfPlaying("Playing — tempo changes apply at the next loop.");
});
backingToggle.addEventListener("change", () => {
  store.setState({ backingOn: backingToggle.checked });
  applyVolumesToPlayer();
});
backingVolEl.addEventListener("input", () => {
  store.setState({ backingVol: Number(backingVolEl.value) / 100 });
  applyVolumesToPlayer();
});
voiceVolEl.addEventListener("input", () => {
  store.setState({ voiceVol: Number(voiceVolEl.value) / 100 });
  applyVolumesToPlayer();
});
remixButton.addEventListener("click", () => {
  store.setState({ seed: Math.floor(Math.random() * 2 ** 31) });
  noteIfPlaying("Playing — new tune starts at the next loop.");
});

// --- Visuals -------------------------------------------------------------------
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const particles = new NoteParticles();
const activeByPerformer = new Map();
const hopStartByPerformer = new Map();
const talkingUntil = new Map(); // performerIndex -> ctx time the line ends
let karaokeSpanEls = [];
let highlightedUnitIndex = -1;
let lastMouths = [];

function punctuationSuffix(unit) {
  if (unit.accent === "!") return "!";
  if (unit.accent === "?") return "?";
  if (unit.restAfter >= 1.5) return "...";
  if (unit.restAfter >= 1) return ".";
  if (unit.restAfter >= 0.5) return ",";
  return "";
}

function buildKaraoke(units) {
  karaokeEl.textContent = "";
  karaokeSpanEls = [];
  highlightedUnitIndex = -1;
  let prevWordIndex = null;
  for (const unit of units) {
    if (prevWordIndex !== null && unit.wordIndex !== prevWordIndex) {
      karaokeEl.appendChild(document.createTextNode(" "));
    }
    prevWordIndex = unit.wordIndex;
    const span = document.createElement("span");
    span.className = "kb-unit";
    span.textContent = unit.text + punctuationSuffix(unit);
    karaokeEl.appendChild(span);
    karaokeSpanEls.push(span);
  }
}

function setHighlightedUnit(unitIndex) {
  if (unitIndex === highlightedUnitIndex) return;
  if (highlightedUnitIndex >= 0) karaokeSpanEls[highlightedUnitIndex]?.classList.remove("kb-active");
  highlightedUnitIndex = unitIndex;
  karaokeSpanEls[unitIndex]?.classList.add("kb-active");
}

function handleCues(cues) {
  for (const { event, time } of cues) {
    if (event.kind === "line-start") {
      // Speak mode has no per-syllable timing, so show the line as written.
      if (store.getState().mode === "speak") {
        karaokeEl.textContent = event.text ?? "";
        karaokeSpanEls = [];
        highlightedUnitIndex = -1;
      } else {
        buildKaraoke(event.units ?? []);
      }
    } else if (event.kind === "speak-start") {
      const secPerBeat = 60 / (player?.timeline?.bpm ?? 100);
      talkingUntil.set(event.performerIndex, time + (event.durBeats ?? 4) * secPerBeat);
      setHighlightedUnit(-1);
    } else if (event.kind === "unit-start") {
      const secPerBeat = 60 / (player?.timeline?.bpm ?? 100);
      activeByPerformer.set(event.performerIndex, {
        unit: event.unit,
        start: time,
        end: time + (event.durBeats ?? 0.5) * secPerBeat,
        velocity: event.velocity ?? 0.9,
        accent: event.accent ?? null,
        lineIndex: event.lineIndex,
        unitIndex: event.unitIndex,
      });
      setHighlightedUnit(event.unitIndex);
      if (!reducedMotion.matches) {
        if (event.unit?.isStress || event.accent === "!") {
          hopStartByPerformer.set(event.performerIndex, time);
        }
        const mouth = lastMouths[event.performerIndex];
        if (mouth) particles.spawn(mouth.mouthX, mouth.mouthY - 6);
      }
    }
  }
}

function clearVisuals() {
  talkingUntil.clear();
  activeByPerformer.clear();
  hopStartByPerformer.clear();
  highlightedUnitIndex = -1;
  for (const span of karaokeSpanEls) span.classList.remove("kb-active");
}

function opennessFor(active, nowSec) {
  if (!active) return 0;
  if (nowSec < active.start || nowSec > active.end) return 0;
  const attack = Math.min(1, (nowSec - active.start) / 0.06);
  const release = Math.min(1, Math.max(0, (active.end - nowSec) / 0.06));
  const scale = Math.min(1, Math.max(0.35, active.velocity));
  return attack * Math.min(1, release + 0.15) * scale;
}

function visualForPerformer(index, nowSec) {
  const talkEnd = talkingUntil.get(index);
  if (talkEnd !== undefined && nowSec < talkEnd) {
    // Speech mode: a chatter envelope standing in for real visemes.
    const t = nowSec;
    const openness = 0.22 + 0.5 * Math.abs(Math.sin(t * 9.3) * Math.sin(t * 3.1 + index));
    return {
      openness: Math.min(1, openness),
      vowel: ["a", "e", "o", "i"][Math.floor(t * 6) % 4],
      accent: null,
      squint: false,
      tilt: 0,
      hopY: 0,
      singing: true,
    };
  }
  const active = activeByPerformer.get(index);
  const hopStart = hopStartByPerformer.get(index);
  let hopY = 0;
  if (!reducedMotion.matches && hopStart !== undefined) {
    const elapsed = nowSec - hopStart;
    if (elapsed >= 0 && elapsed < 0.3) hopY = -10 * Math.sin((Math.PI * elapsed) / 0.3);
  }
  const inNote = Boolean(active && nowSec >= active.start && nowSec <= active.end);
  const held = active && active.end - active.start > 0.35 && nowSec > active.start + 0.05 && nowSec < active.end - 0.05;
  return {
    openness: opennessFor(active, nowSec),
    vowel: active?.unit?.vowel ?? "a",
    accent: inNote ? active.accent : null,
    squint: Boolean(held),
    tilt: inNote && active.accent === "?" ? -0.12 : 0,
    hopY,
    singing: inNote,
  };
}

// --- Stage canvas ---------------------------------------------------------------
function sizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  stageCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

let lastFrameMs = 0;
function drawStageFrame(timeMs) {
  const dtSec = lastFrameMs ? (timeMs - lastFrameMs) / 1000 : 0.016;
  lastFrameMs = timeMs;
  if (player?.playing && audioCtx) handleCues(player.pollCues());
  const nowSec = audioCtx ? audioCtx.currentTime : 0;
  const performers = store.getState().performers;
  const visuals = performers.map((_, i) => visualForPerformer(i, nowSec));
  const rect = canvas.getBoundingClientRect();
  lastMouths = drawStage(stageCtx, rect.width, rect.height, performers, visuals, timeMs / 1000, {
    reducedMotion: reducedMotion.matches,
  });
  if (!reducedMotion.matches) particles.draw(stageCtx, dtSec);
  requestAnimationFrame(drawStageFrame);
}

window.addEventListener("resize", sizeCanvas);
sizeCanvas();
requestAnimationFrame(drawStageFrame);

// --- Play/Stop -------------------------------------------------------------------
function stopPlayback() {
  player?.stop();
  clearVisuals();
  playButton.textContent = "▶ Play";
}

async function startPlayback() {
  const activePlayer = await ensurePlayer();
  const s = store.getState();
  const timeline = compileSong(s);
  if (needsStudio(voicesById(s))) {
    playButton.disabled = true;
    setStatus("Loading studio voice (18 MB, first time only)…");
    await warmStudioBank(timeline, {
      onProgress: (p) => setStatus(`Preparing studio voice… ${Math.round(p * 100)}%`),
    });
    playButton.disabled = false;
  }
  await activePlayer.play(timeline, {
    voiceVol: s.voiceVol,
    backingVol: s.backingVol,
    backingOn: s.backingOn,
    speakBank: liveSpeakBank,
    getNextTimeline: () => compileSong(store.getState()),
  });
  playButton.textContent = "■ Stop";
  setStatus(
    s.mode === "speak"
      ? "Speaking…"
      : s.granularity === "letter"
        ? "Playing letters…"
        : "Playing…",
  );
}

async function togglePlay() {
  try {
    if (player?.playing) {
      stopPlayback();
      setStatus("Stopped.");
      return;
    }
    await startPlayback();
  } catch (err) {
    playButton.textContent = "▶ Play";
    setStatus(`Sorry, that didn't work: ${err?.message ?? err}`);
  }
}

// Switching between singing and speech changes the whole event stream, so
// restart immediately rather than waiting for the next loop boundary.
async function restartPlayback() {
  if (!player?.playing) return;
  stopPlayback();
  try {
    await startPlayback();
  } catch (err) {
    setStatus(`Sorry, that didn't work: ${err?.message ?? err}`);
  }
}

playButton.addEventListener("click", () => {
  void togglePlay();
});

document.addEventListener("visibilitychange", () => {
  if (!audioCtx) return;
  if (document.hidden && player?.playing) {
    void audioCtx.suspend();
  } else if (!document.hidden && player?.playing) {
    void audioCtx.resume();
  }
});

// Never let sound outlive the page: navigating away, closing the tab,
// entering the back/forward cache or being frozen all stop playback and
// suspend the audio clock.
function emergencyStop() {
  try {
    player?.stop();
  } catch {
    // ignore
  }
  if (audioCtx && audioCtx.state !== "closed") {
    void audioCtx.suspend().catch(() => {});
  }
  clearVisuals();
  if (playButton) playButton.textContent = "▶ Play";
}
window.addEventListener("pagehide", emergencyStop);
window.addEventListener("beforeunload", emergencyStop);
document.addEventListener("freeze", emergencyStop);

// --- Share / save / load ----------------------------------------------------------
function downloadBlob(blob, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

let lastExport = null; // { blob, filename }

function setLastExport(blob, filename) {
  lastExport = { blob, filename };
  let canShare = false;
  try {
    canShare = typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [new File([blob], filename, { type: blob.type })] });
  } catch {
    canShare = false;
  }
  nativeShareBtn.hidden = !canShare;
}

nativeShareBtn.addEventListener("click", async () => {
  if (!lastExport) return;
  try {
    await navigator.share({
      files: [new File([lastExport.blob], lastExport.filename, { type: lastExport.blob.type })],
      title: "Sing-Along Pals",
    });
  } catch (err) {
    if (err?.name !== "AbortError") setStatus(`Sharing didn't work: ${err?.message ?? err}`);
  }
});

shareLinkBtn.addEventListener("click", async () => {
  try {
    const token = await encodeShareTokenAsync(store.getState());
    const hash = hashForToken(token);
    window.history.replaceState(null, "", hash);
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setStatus(
        url.length > SHARE_URL_WARN_LENGTH
          ? `Link copied — it's long (${url.length} characters), but it works.`
          : "Link copied — share it anywhere.",
      );
    } catch {
      setStatus(`Copy this link: ${url}`);
    }
  } catch (err) {
    setStatus(`Sorry, that didn't work: ${err?.message ?? err}`);
  }
});

saveSongBtn.addEventListener("click", () => {
  const state = store.getState();
  const blob = new Blob([encodeSongFile(state)], { type: "application/json" });
  downloadBlob(blob, songFileName(state));
  setStatus("Song saved.");
});

function applyLoadedState(decoded, successMessage) {
  store.setState(toPersistable(decoded.state));
  const notices = decoded.notices ?? [];
  setStatus(notices.length ? notices.join(" ") : successMessage);
  noteIfPlaying("Playing — loaded song applies at the next loop.");
}

async function loadSongFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    applyLoadedState(decodeSongFile(text), "Song loaded.");
  } catch (err) {
    setStatus(`Couldn't load that song: ${err?.message ?? err}`);
  }
}

songFileInput.addEventListener("change", () => {
  void loadSongFile(songFileInput.files?.[0]);
  songFileInput.value = "";
});

window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("drop", (event) => {
  event.preventDefault();
  void loadSongFile(event.dataTransfer?.files?.[0]);
});

// --- Export WAV / record video ------------------------------------------------------
let busy = false;
let renderToken = null;
let activeRecording = null;
let recordingTimer = null;

function setBusyUI() {
  const isRecording = Boolean(activeRecording);
  playButton.disabled = busy || isRecording;
  exportWavBtn.disabled = busy || isRecording;
  saveSongBtn.disabled = busy;
  shareLinkBtn.disabled = busy;
  cancelBtn.hidden = !(busy || isRecording);
  recordBtn.disabled = busy;
}

exportWavBtn.addEventListener("click", async () => {
  if (busy || activeRecording) return;
  busy = true;
  renderToken = { cancelled: false };
  setBusyUI();
  setStatus("Rendering audio… 0%");
  try {
    const result = await renderSongWav(store.getState(), {
      token: renderToken,
      onProgress: (p) => {
        if (renderToken && !renderToken.cancelled) setStatus(`Rendering audio… ${Math.round(p * 100)}%`);
      },
    });
    if (!result || renderToken.cancelled) {
      setStatus("Export cancelled.");
      return;
    }
    const filename = songFileName(store.getState()).replace(/\.singalong\.json$/, ".wav");
    downloadBlob(result.blob, filename);
    setLastExport(result.blob, filename);
    setStatus("Audio saved. ♪");
  } catch (err) {
    setStatus(`Export didn't work: ${err?.message ?? err}`);
  } finally {
    busy = false;
    renderToken = null;
    setBusyUI();
  }
});

async function finishRecording(save) {
  const recording = activeRecording;
  if (!recording) return;
  activeRecording = null;
  if (recordingTimer) {
    clearTimeout(recordingTimer);
    recordingTimer = null;
  }
  if (player?.playing) {
    player.stop();
    playButton.textContent = "▶ Play";
  }
  recordBtn.textContent = "Record video";
  setBusyUI();
  setStatus(save ? "Finishing video…" : "Recording cancelled.");
  try {
    const blob = await (save ? recording.stop() : recording.cancel());
    if (!save) return;
    if (!blob || blob.size === 0) {
      setStatus("Sorry — the recording came out empty in this browser.");
      return;
    }
    const filename = songFileName(store.getState()).replace(
      /\.singalong\.json$/,
      `.${videoFileExtension(recording.mimeType)}`,
    );
    downloadBlob(blob, filename);
    setLastExport(blob, filename);
    setStatus("Video saved. ♪");
  } catch (err) {
    setStatus(`Recording didn't work: ${err?.message ?? err}`);
  }
}

recordBtn.addEventListener("click", async () => {
  if (activeRecording) {
    void finishRecording(true);
    return;
  }
  if (busy) return;
  try {
    const mimeType = pickVideoMimeType();
    if (!mimeType) throw new Error("Video recording isn't supported in this browser.");
    const activePlayer = await ensurePlayer();
    const s = store.getState();
    const timeline = compileSong(s);
    activeRecording = startRecording({ ctx: audioCtx, canvas, tapNode: activePlayer.master, mimeType });
    recordBtn.textContent = "■ Stop recording";
    playButton.textContent = "■ Stop";
    setBusyUI();
    if (needsStudio(voicesById(s))) {
      setStatus("Preparing studio voice…");
      await warmStudioBank(timeline);
    }
    await activePlayer.play(timeline, {
      voiceVol: s.voiceVol,
      backingVol: s.backingVol,
      backingOn: s.backingOn,
      speakBank: liveSpeakBank,
      loop: false,
    });
    setStatus("Recording…");
    const songMs = (timeline.totalBeats * (60 / timeline.bpm) + 1) * 1000;
    recordingTimer = setTimeout(() => {
      void finishRecording(true);
    }, songMs);
  } catch (err) {
    activeRecording = null;
    recordBtn.textContent = "Record video";
    setBusyUI();
    setStatus(`Recording didn't work: ${err?.message ?? err}`);
  }
});

cancelBtn.addEventListener("click", () => {
  if (renderToken) renderToken.cancelled = true;
  if (activeRecording) void finishRecording(false);
});

// --- Shared link on load -------------------------------------------------------------
async function initFromHash() {
  const token = shareTokenFromHash(window.location.hash);
  if (!token) return;
  try {
    const decoded = await decodeShareTokenAsync(token);
    applyLoadedState(decoded, "Loaded the shared song.");
  } catch (err) {
    setStatus(`That shared link didn't work (${err?.message ?? err}) — showing your last song instead.`);
  }
}

void initFromHash();
