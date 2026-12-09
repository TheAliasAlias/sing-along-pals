// Units -> notes (DESIGN §6). Pure and seeded: same units + seed rand =>
// same notes. The caller owns the PRNG sequence across lines (compile.js
// seeds one mulberry32 per song from a hash of the lyrics + state.seed).

export const SCALES = {
  majorPent: [0, 2, 4, 7, 9],
  minorPent: [0, 3, 5, 7, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
};

export const KEY_ROOT_MIDI = { C: 60, D: 62, F: 65, G: 67, A: 69 };
export const KEY_PC = { C: 0, D: 2, F: 5, G: 7, A: 9 };

/** FNV-1a hash of a string into a 32-bit int. */
export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 PRNG: seed int -> () => [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function scaleSemis(scaleName, degree) {
  const scale = SCALES[scaleName] ?? SCALES.majorPent;
  const len = scale.length;
  const oct = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  return oct * 12 + scale[idx];
}

export function degreeToMidi(rootMidi, scaleName, degree) {
  return rootMidi + scaleSemis(scaleName, degree);
}

// Letter mode (Animalese): each letter gets a fixed pitch offset in scale
// steps — a..z mapped across about five steps, repeating (§5/§6). Same
// letter always adds the same offset on top of the seeded contour.
export function letterOffsetSteps(letter) {
  const code = String(letter ?? "").toLowerCase().charCodeAt(0) - 97;
  if (code < 0 || code > 25) return 0;
  return (code % 5) - 2; // -2..+2
}

function maxDegree(scaleName) {
  let d = 0;
  // One octave: a singable range that keeps f0 low enough for formants to
  // be heard as vowels (an octave+fifth pushed the default voice into
  // whistle territory where formant structure collapses).
  while (scaleSemis(scaleName, d + 1) <= 12) d += 1;
  return d;
}

export { maxDegree as maxScaleDegree };

function reflect(degree, maxDeg) {
  let d = degree;
  while (d < 0 || d > maxDeg) {
    if (d < 0) d = -d;
    if (d > maxDeg) d = 2 * maxDeg - d;
  }
  return d;
}

// Nearest degree (searching outward) whose pitch class is a chord tone.
function snapToChord(degree, scaleName, rootMidi, chordPcs) {
  if (!chordPcs || chordPcs.length === 0) return degree;
  const maxDeg = maxDegree(scaleName);
  for (let radius = 0; radius <= maxDeg; radius++) {
    for (const cand of radius === 0 ? [degree] : [degree - radius, degree + radius]) {
      if (cand < 0 || cand > maxDeg) continue;
      const pc = ((degreeToMidi(rootMidi, scaleName, cand) % 12) + 12) % 12;
      if (chordPcs.includes(pc)) return cand;
    }
  }
  return degree;
}

/**
 * One lyric line -> one phrase.
 * opts: { rand, scale, rootMidi, startBar, chordPcsAtBar(absBar)->pcs|null }
 * Returns { notes: [{beat (line-relative), midi, durBeats, velocity, unit}],
 *           phraseBeats }
 */
export function melodyForLine(units, opts) {
  const {
    rand = mulberry32(1),
    scale = "majorPent",
    rootMidi = 60,
    startBar = 0,
    chordPcsAtBar = () => null,
  } = opts ?? {};
  const scaleName = SCALES[scale] ? scale : "majorPent";
  const maxDeg = maxDegree(scaleName);
  const isLetter = units.some((u) => u.kind === "letter");
  const slotBeats = isLetter ? 0.25 : 0.5; // 16ths / 8ths (§6)

  // Lay units out left-to-right on the grid; punctuation rests follow each
  // unit (plan §1.4). Later units never shift when a note is lengthened.
  const laid = [];
  let cursor = 0;
  units.forEach((unit, i) => {
    const gapToNext =
      slotBeats + (i < units.length - 1 ? (unit.restAfter ?? 0) : (unit.restAfter ?? 0));
    laid.push({ unit, beat: cursor, gap: gapToNext, index: i });
    cursor += slotBeats + (unit.restAfter ?? 0);
  });
  const contentBeats = Math.max(slotBeats, cursor);
  const bars = Math.max(2, Math.ceil(contentBeats / 4));
  const phraseBeats = bars * 4;

  const middle = Math.floor(maxDeg / 2);
  let degree = Math.min(maxDeg, 1 + Math.floor(rand() * 3)); // start low-mid

  const notes = laid.map((entry, i) => {
    const { unit } = entry;
    if (i > 0) {
      const r = rand();
      let step;
      if (r < 0.55) step = rand() < 0.5 ? -1 : 1;
      else if (r < 0.8) step = rand() < 0.5 ? -2 : 2;
      else if (r < 0.92) step = rand() < 0.5 ? -3 : 3;
      else step = 0;
      // Gentle pull toward the middle of the range keeps phrases singable.
      if (degree > middle && step > 0 && rand() < 0.6) step = -step;
      if (degree < middle - 1 && step < 0 && rand() < 0.6) step = -step;
      degree = reflect(degree + step, maxDeg);
    }

    let noteDegree = degree;
    const isLast = i === laid.length - 1;

    // Downbeats snap to a chord tone of the current bar (§6).
    const beatInLine = entry.beat;
    if (Math.abs(beatInLine % 4) < 1e-9) {
      const absBar = startBar + Math.floor(beatInLine / 4);
      noteDegree = snapToChord(noteDegree, scaleName, rootMidi, chordPcsAtBar(absBar));
    }

    // Letter offsets ride on top of the contour, snapped by degree (§6).
    if (isLetter && unit.letter) {
      noteDegree = reflect(noteDegree + letterOffsetSteps(unit.letter), maxDeg);
    }

    // Phrase endings resolve to tonic or fifth; "?" rises to second/fifth.
    // (By semitone target, so it works in minor scales too, where the
    // fifth is scale degree 3 rather than 4.)
    if (isLast) {
      const degreeForSemis = (semis) => {
        for (let d = 0; d <= maxDeg; d++) if (scaleSemis(scaleName, d) === semis) return d;
        return null;
      };
      const targets = unit.accent === "?" ? [2, 7] : [0, 7];
      const candidates = targets
        .map(degreeForSemis)
        .filter((d) => d !== null);
      let best = candidates[0];
      let bestScore = Infinity;
      for (const cand of candidates) {
        if (cand > maxDeg) continue;
        const rose = unit.accent === "?" && cand >= noteDegree;
        const score = Math.abs(cand - noteDegree) - (rose ? 2 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      noteDegree = best;
    } else if (unit.accent === "?") {
      noteDegree = reflect(noteDegree + 1, maxDeg);
    }

    // "!" gets a pitch accent (and louder velocity below).
    if (unit.accent === "!") {
      noteDegree = reflect(noteDegree + 1, maxDeg);
    }

    let durBeats = slotBeats;
    const stressedOrLast = unit.isStress || isLast;
    if (stressedOrLast) durBeats = slotBeats * 1.5;
    if (isLetter && unit.isVowel) durBeats *= 1.25;
    // Never overlap the next onset; the last note may ring to phrase end.
    const limit = isLast ? phraseBeats - beatInLine : entry.gap;
    durBeats = Math.min(durBeats, Math.max(slotBeats * 0.5, limit));

    let velocity = 0.85;
    if (unit.isStress) velocity = 0.95;
    if (isLast) velocity = Math.max(velocity, 0.9);
    if (isLetter && unit.isVowel) velocity = 1.0;
    if (isLetter && !unit.isVowel) velocity = 0.75;
    if (unit.accent === "!") velocity = 1.15;

    degree = noteDegree; // walk continues from the snapped/forced note
    return {
      beat: beatInLine,
      midi: degreeToMidi(rootMidi, scaleName, noteDegree),
      degree: noteDegree,
      durBeats,
      velocity,
      unit,
    };
  });

  return { notes, phraseBeats };
}
