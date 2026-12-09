// Voice lab (DESIGN §7a, dev-only page): sliders for every voice field, a
// test phrase in syllable/letter mode, live JSON preview, copy-as-JSON.
// Edits a draft clone; nothing touches the shipped registry until a human
// pastes the JSON into js/voices.js.

import { VOICES, getVoice } from "./voices.js?v=20261210a";
import { playBlip } from "./engine-blip.js?v=20261210a";
import { playSing } from "./engine-sing.js?v=20261210a";
import { unitsForLine } from "./lyrics.js?v=20261210a";
import { hashString, melodyForLine, mulberry32 } from "./melody.js?v=20261210a";

const $ = (id) => document.getElementById(id);
const startSelect = $("start-voice");
const phraseInput = $("test-phrase");
const modeSyllableBtn = $("lab-mode-syllable");
const modeLetterBtn = $("lab-mode-letter");
const playBtn = $("lab-play");
const stopBtn = $("lab-stop");
const newBtn = $("lab-new");
const copyBtn = $("lab-copy");
const statusEl = $("lab-status");
const previewEl = $("json-preview");
const fieldsEl = $("lab-fields");

const clone = (obj) => JSON.parse(JSON.stringify(obj));
let draft = clone(getVoice("bloop"));
let granularity = "syllable";

function setStatus(message) {
  statusEl.textContent = message;
}

function getPath(obj, path) {
  return path.split(".").reduce((acc, key) => acc?.[key], obj);
}

function setPath(obj, path, value) {
  const keys = path.split(".");
  let target = obj;
  for (const key of keys.slice(0, -1)) {
    if (!target[key] || typeof target[key] !== "object") target[key] = {};
    target = target[key];
  }
  target[keys.at(-1)] = value;
}

// Slider descriptors: [section, onlyEngine|null, fields]
const SECTIONS = [
  {
    title: "Identity & engine",
    fields: [
      { path: "transpose", label: "Transpose (semitones)", min: -12, max: 24, step: 1 },
      { path: "jitterCents", label: "Pitch jitter (cents)", min: 0, max: 60, step: 1, only: "blip" },
    ],
  },
  {
    title: "Blip engine",
    only: "blip",
    fields: [
      { path: "blipMs.syllable", label: "Blip length, syllable (ms)", min: 20, max: 220, step: 5 },
      { path: "blipMs.letter", label: "Blip length, letter (ms)", min: 15, max: 140, step: 5 },
      { path: "vowelPitch.a", label: "Vowel pitch a (semis)", min: -4, max: 4, step: 1 },
      { path: "vowelPitch.e", label: "Vowel pitch e (semis)", min: -4, max: 4, step: 1 },
      { path: "vowelPitch.i", label: "Vowel pitch i (semis)", min: -4, max: 4, step: 1 },
      { path: "vowelPitch.o", label: "Vowel pitch o (semis)", min: -4, max: 4, step: 1 },
      { path: "vowelPitch.u", label: "Vowel pitch u (semis)", min: -4, max: 4, step: 1 },
    ],
  },
  {
    title: "Sing engine — envelope & vibrato",
    only: "sing",
    fields: [
      { path: "vibrato.rate", label: "Vibrato rate (Hz)", min: 3, max: 8, step: 0.1, fmt: 1 },
      { path: "vibrato.depthCents", label: "Vibrato depth (cents)", min: 0, max: 50, step: 1 },
      { path: "vibrato.delay", label: "Vibrato delay (s)", min: 0, max: 0.5, step: 0.05, fmt: 2 },
      { path: "glide", label: "Pitch scoop / glide (s)", min: 0, max: 0.15, step: 0.01, fmt: 2 },
      { path: "formantScale", label: "Formant scale", min: 0.5, max: 1.6, step: 0.05, fmt: 2 },
    ],
  },
  {
    title: "Sing engine — vowel formants (Hz)",
    only: "sing",
    fields: ["a", "e", "i", "o", "u"].flatMap((v) => [
      { path: `vowels.${v}.0`, label: `Formant 1 (${v})`, min: 200, max: 1200, step: 25 },
      { path: `vowels.${v}.1`, label: `Formant 2 (${v})`, min: 400, max: 3000, step: 25 },
    ]),
  },
  {
    title: "Shared",
    fields: [
      { path: "env.attack", label: "Attack (s)", min: 0, max: 0.12, step: 0.005, fmt: 3 },
      { path: "env.decay", label: "Decay (s)", min: 0, max: 0.3, step: 0.01, fmt: 2 },
      { path: "env.sustain", label: "Sustain (0–1)", min: 0, max: 1, step: 0.05, fmt: 2 },
      { path: "env.release", label: "Release (s)", min: 0, max: 0.3, step: 0.01, fmt: 2 },
      { path: "consonantNoise", label: "Consonant noise (0–1)", min: 0, max: 1, step: 0.05, fmt: 2 },
    ],
  },
  {
    title: "Default character",
    fields: [
      { path: "defaultCharacter.colorIndex", label: "Color index (0–7)", min: 0, max: 7, step: 1 },
    ],
  },
];

// Build all sections. Engine-only sections toggle visibility by engine.
const sliderRefs = []; // {path, input, output, fmt}
const sectionEls = []; // {el, only}

function formatValue(field, value) {
  if (field.fmt !== undefined) return Number(value).toFixed(field.fmt);
  return String(Math.round(Number(value) * 100) / 100);
}

function buildTextRow(labelText, initial, onInput) {
  const row = document.createElement("div");
  row.className = "lab-row";
  const label = document.createElement("label");
  label.textContent = labelText;
  const input = document.createElement("input");
  input.type = "text";
  input.value = initial;
  input.addEventListener("input", onInput);
  row.append(label, input);
  return { row, input };
}

function buildSelectRow(labelText, options, initial, onChange) {
  const row = document.createElement("div");
  row.className = "lab-row";
  const label = document.createElement("label");
  label.textContent = labelText;
  const select = document.createElement("select");
  for (const [value, text] of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  }
  select.value = initial;
  select.addEventListener("change", onChange);
  row.append(label, select);
  return { row, select };
}

const identityRefs = {};
{
  const nameRow = buildTextRow("Name", draft.name, (e) => {
    draft.name = e.target.value;
    refreshPreview();
  });
  const idRow = buildTextRow("ID (permanent!)", draft.id, (e) => {
    draft.id = e.target.value.trim() || draft.id;
    refreshPreview();
  });
  const engineRow = buildSelectRow(
    "Engine",
    [["blip", "Blip (animalese)"], ["sing", "Sing (sustained vowel)"]],
    draft.engine,
    (e) => {
      draft.engine = e.target.value;
      renderDraft();
    },
  );
  const waveRow = buildSelectRow(
    "Waveform",
    [["sine", "Sine"], ["triangle", "Triangle"], ["square", "Square"], ["sawtooth", "Sawtooth"]],
    draft.waveform,
    (e) => {
      draft.waveform = e.target.value;
      refreshPreview();
    },
  );
  const speciesRow = buildSelectRow(
    "Default species",
    [["cat", "Cat"], ["bear", "Bear"], ["bunny", "Bunny"], ["bird", "Bird"]],
    draft.defaultCharacter?.species ?? "cat",
    (e) => {
      draft.defaultCharacter = { ...(draft.defaultCharacter ?? {}), species: e.target.value, colorIndex: draft.defaultCharacter?.colorIndex ?? 0 };
      refreshPreview();
    },
  );
  identityRefs.name = nameRow.input;
  identityRefs.id = idRow.input;
  identityRefs.engine = engineRow.select;
  identityRefs.waveform = waveRow.select;
  identityRefs.species = speciesRow.select;

  const identitySection = document.createElement("section");
  identitySection.className = "lab-section";
  const heading = document.createElement("h2");
  heading.textContent = "Identity & engine";
  identitySection.append(heading, nameRow.row, idRow.row, engineRow.row, waveRow.row, speciesRow.row);
  fieldsEl.appendChild(identitySection);
}

for (const section of SECTIONS) {
  if (section.title === "Identity & engine") {
    // Sliders for this section live in the identity section built above.
    const target = fieldsEl.firstElementChild;
    for (const field of section.fields) target.appendChild(buildSliderRow(field));
    continue;
  }
  const el = document.createElement("section");
  el.className = "lab-section";
  const heading = document.createElement("h2");
  heading.textContent = section.title;
  el.appendChild(heading);
  for (const field of section.fields) el.appendChild(buildSliderRow(field));
  fieldsEl.appendChild(el);
  sectionEls.push({ el, only: section.only ?? null });
}

function buildSliderRow(field) {
  const row = document.createElement("div");
  row.className = "lab-row";
  const label = document.createElement("label");
  label.textContent = field.label;
  const input = document.createElement("input");
  input.type = "range";
  input.min = String(field.min);
  input.max = String(field.max);
  input.step = String(field.step);
  input.value = String(getPath(draft, field.path) ?? field.min);
  input.setAttribute("aria-label", field.label);
  const output = document.createElement("output");
  output.textContent = formatValue(field, input.value);
  input.addEventListener("input", () => {
    setPath(draft, field.path, Number(input.value));
    output.textContent = formatValue(field, input.value);
    refreshPreview();
  });
  row.append(label, input, output);
  sliderRefs.push({ path: field.path, input, output, fmt: field.fmt });
  return row;
}

function refreshPreview() {
  previewEl.textContent = JSON.stringify(draft, null, 2);
}

function renderDraft() {
  identityRefs.name.value = draft.name ?? "";
  identityRefs.id.value = draft.id ?? "";
  identityRefs.engine.value = draft.engine ?? "blip";
  identityRefs.waveform.value = draft.waveform ?? "triangle";
  identityRefs.species.value = draft.defaultCharacter?.species ?? "cat";
  for (const ref of sliderRefs) {
    const value = getPath(draft, ref.path);
    if (value !== undefined) {
      ref.input.value = String(value);
      ref.output.textContent = formatValue(ref, ref.input.value);
    }
  }
  for (const { el, only } of sectionEls) {
    if (only) el.style.display = only === draft.engine ? "" : "none";
  }
  modeSyllableBtn.setAttribute("aria-pressed", String(granularity === "syllable"));
  modeLetterBtn.setAttribute("aria-pressed", String(granularity === "letter"));
  refreshPreview();
}

// Start-from-voice picker.
for (const voice of VOICES) {
  const option = document.createElement("option");
  option.value = voice.id;
  option.textContent = voice.name;
  startSelect.appendChild(option);
}
startSelect.addEventListener("change", () => {
  draft = clone(getVoice(startSelect.value));
  renderDraft();
  setStatus(`Loaded ${draft.name} as the starting point.`);
});

newBtn.addEventListener("click", () => {
  draft = clone(getVoice("bloop"));
  draft.id = "myvoice";
  draft.name = "My Voice";
  renderDraft();
  setStatus("Fresh blip voice — rename the ID before copying.");
});

modeSyllableBtn.addEventListener("click", () => {
  granularity = "syllable";
  renderDraft();
});
modeLetterBtn.addEventListener("click", () => {
  granularity = "letter";
  renderDraft();
});

copyBtn.addEventListener("click", async () => {
  const json = JSON.stringify(draft, null, 2);
  try {
    await navigator.clipboard.writeText(json);
    setStatus("Copied — paste it into VOICES in js/voices.js.");
  } catch {
    setStatus("Clipboard unavailable — copy the JSON from the box below.");
  }
});

// --- Playback ---------------------------------------------------------------------
let labCtx = null;
let labMaster = null;
let labSession = null;

function stopTest() {
  if (labSession) {
    try {
      labSession.disconnect();
    } catch {
      // already disconnected
    }
    labSession = null;
  }
}

async function playTest() {
  try {
    stopTest();
    if (!labCtx) {
      const Ctor = window.AudioContext ?? window.webkitAudioContext;
      if (!Ctor) throw new Error("Sorry — this browser has no Web Audio support.");
      labCtx = new Ctor();
      labMaster = labCtx.createGain();
      const compressor = labCtx.createDynamicsCompressor();
      labMaster.connect(compressor);
      compressor.connect(labCtx.destination);
    }
    if (labCtx.state === "suspended") await labCtx.resume();
    labSession = labCtx.createGain();
    labSession.gain.value = 0.9;
    labSession.connect(labMaster);

    const phrase = phraseInput.value.trim() || "la la la";
    const units = unitsForLine(phrase, granularity);
    const rand = mulberry32((hashString(phrase) ^ 0x5eed) >>> 0);
    const { notes } = melodyForLine(units, {
      rand,
      scale: "majorPent",
      rootMidi: 60,
      chordPcsAtBar: () => null,
    });
    const secPerBeat = 60 / 100;
    const startSec = labCtx.currentTime + 0.06;
    notes.forEach((note, i) => {
      const event = {
        type: "vocal",
        midi: note.midi,
        velocity: note.velocity,
        unit: note.unit,
        prevVowel: i > 0 ? (notes[i - 1].unit.vowel ?? null) : null,
      };
      const atSec = startSec + note.beat * secPerBeat;
      const durSec = note.durBeats * secPerBeat;
      if (draft.engine === "sing") playSing(labCtx, labSession, atSec, durSec, event, draft);
      else playBlip(labCtx, labSession, atSec, durSec, event, draft);
    });
    setStatus(`Playing “${phrase}” (${granularity} mode)…`);
  } catch (err) {
    setStatus(`Sorry, that didn't work: ${err?.message ?? err}`);
  }
}

playBtn.addEventListener("click", () => {
  void playTest();
});
stopBtn.addEventListener("click", () => {
  stopTest();
  setStatus("Stopped.");
});

renderDraft();
