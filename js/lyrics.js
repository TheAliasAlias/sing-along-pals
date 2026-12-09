// Lyrics -> units (DESIGN §5). Pure module. A unit is one syllable or one
// letter, carrying everything melody/engines/characters need downstream:
// dominant vowel (mouth shape + formants), stress, onset consonant for
// noise bursts, punctuation accent, and restAfter in beats.

const VOWELS = new Set(["a", "e", "i", "o", "u"]);

export function isVowelChar(ch) {
  return VOWELS.has(ch);
}

function normalize(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics (é -> e)
    .replace(/‍/g, "") // zero-width joiner (U+200D)
    .replace(/\p{Extended_Pictographic}/gu, "") // emoji
    .toLowerCase();
}

// Is position i a vowel nucleus? `y` counts as a vowel when it is not
// adjacent to a real vowel (happy/rhythm yes, play/boy no).
function vowelFlags(word) {
  const flags = [];
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    let v = VOWELS.has(ch);
    if (ch === "y") {
      const prevVowel = i > 0 && VOWELS.has(word[i - 1]);
      const nextVowel = i < word.length - 1 && VOWELS.has(word[i + 1]);
      v = !prevVowel && !nextVowel;
    }
    flags.push(v);
  }
  return flags;
}

/** Split one lowercase a-z word into syllable strings (heuristic, §5). */
export function syllabify(word) {
  if (!word) return [];
  const flags = vowelFlags(word);

  // Vowel groups: maximal runs of vowel flags.
  const groups = [];
  for (let i = 0; i < word.length; i++) {
    if (!flags[i]) continue;
    if (groups.length && groups[groups.length - 1].end === i) {
      groups[groups.length - 1].end = i + 1;
    } else {
      groups.push({ start: i, end: i + 1 });
    }
  }
  if (groups.length === 0) return []; // caller falls back to "la"

  // Silent trailing "e": "make" is one syllable — unless it ends in
  // consonant+"le" ("table"), which keeps its own syllable.
  let usable = groups;
  const last = groups[groups.length - 1];
  if (
    groups.length > 1 &&
    last.end === word.length &&
    word.endsWith("e") &&
    last.end - last.start === 1 &&
    !VOWELS.has(word[word.length - 2]) &&
    word[word.length - 2] !== "y" &&
    !(word.endsWith("le") && !VOWELS.has(word[word.length - 3] ?? ""))
  ) {
    usable = groups.slice(0, -1);
  }

  const parts = [];
  let syllableStart = 0;
  for (let g = 0; g < usable.length - 1; g++) {
    const runStart = usable[g].end; // consonants between group g and g+1
    const runEnd = usable[g + 1].start;
    const runLen = runEnd - runStart;
    // Consonant+"le" ending keeps the consonant with "le" ("table" ->
    // "ta"|"ble"), unlike the general split-after-first rule.
    const nextIsLe =
      g + 1 === usable.length - 1 &&
      word.endsWith("le") &&
      runEnd === word.length - 1 &&
      runLen >= 2;
    // V-CV (single consonant goes to next syllable); otherwise split after
    // the first consonant of the run ("hello" -> "hel"|"lo").
    const split = runLen <= 1 || nextIsLe ? runStart : runStart + 1;
    parts.push(word.slice(syllableStart, split));
    syllableStart = split;
  }
  parts.push(word.slice(syllableStart));
  return parts.filter(Boolean);
}

function dominantVowel(syllable) {
  const flags = vowelFlags(syllable);
  const idx = flags.indexOf(true);
  if (idx === -1) return "a";
  const ch = syllable[idx];
  return ch === "y" ? "i" : ch;
}

function makeUnit(partial) {
  return {
    text: "",
    kind: "syllable",
    vowel: "a",
    isStress: false,
    isVowel: false,
    wordIndex: 0,
    lineIndex: 0,
    restAfter: 0,
    accent: null,
    onset: "",
    letter: undefined,
    ...partial,
  };
}

function fallbackUnit(kind, lineIndex) {
  return makeUnit({
    text: "la",
    kind,
    vowel: "a",
    isStress: true,
    isVowel: true,
    lineIndex,
    onset: "l",
  });
}

// Punctuation token -> effect on the previous unit. Returns rest beats.
function applyPunctuation(units, token) {
  const rest =
    token === "," ? 0.5 : token === "." ? 1 : token === "..." ? 1.5 : 0;
  const prev = units[units.length - 1];
  if (!prev) return { rest, accent: null, orphan: true };
  prev.restAfter += rest;
  if (token === "!") prev.accent = "!";
  if (token === "?") prev.accent = "?";
  return { rest, accent: null, orphan: false };
}

function syllableUnits(text, lineIndex) {
  const units = [];
  let pendingRest = 0;
  let pendingAccent = null;
  let wordIndex = -1;
  const tokenRe = /[a-z]+|\.\.\.|[,.!?]/g;
  for (const match of text.matchAll(tokenRe)) {
    const token = match[0];
    if (/^[a-z]+$/.test(token)) {
      wordIndex += 1;
      const syllables = syllabify(token);
      if (syllables.length === 0) {
        const u = fallbackUnit("syllable", lineIndex);
        u.wordIndex = wordIndex;
        units.push(u);
      } else {
        syllables.forEach((syl, i) => {
          units.push(
            makeUnit({
              text: syl,
              kind: "syllable",
              vowel: dominantVowel(syl),
              isStress: i === 0,
              isVowel: VOWELS.has(syl[0]) && !syl.startsWith("y"),
              wordIndex,
              lineIndex,
              onset: syl[0],
            }),
          );
        });
      }
    } else {
      const { rest, accent, orphan } = applyPunctuation(units, token);
      if (orphan) {
        pendingRest += rest;
        pendingAccent = token === "!" || token === "?" ? token : pendingAccent;
      }
      void accent;
    }
  }
  if (units.length === 0) units.push(fallbackUnit("syllable", lineIndex));
  if (pendingRest > 0) units[0].restAfter += pendingRest;
  if (pendingAccent && units[0].accent === null) units[0].accent = pendingAccent;
  return units;
}

function letterUnits(text, lineIndex) {
  const units = [];
  let pendingRest = 0;
  let pendingAccent = null;
  let wordIndex = 0;
  let pendingSpace = false;

  const pushLetter = (ch) => {
    if (pendingSpace && units.length > 0) {
      units[units.length - 1].restAfter += 0.25;
    }
    pendingSpace = false;
    const vowel = VOWELS.has(ch) ? ch : null;
    units.push(
      makeUnit({
        text: ch,
        kind: "letter",
        vowel: vowel ?? "a",
        isStress: false,
        isVowel: vowel !== null,
        wordIndex,
        lineIndex,
        onset: ch,
        letter: ch,
      }),
    );
    if (pendingRest > 0 && units.length === 1) {
      units[0].restAfter += pendingRest;
      pendingRest = 0;
    }
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch >= "a" && ch <= "z") {
      pushLetter(ch);
    } else if (ch === " " || ch === "\t") {
      pendingSpace = true;
      wordIndex += 1;
    } else if (text.startsWith("...", i)) {
      applyPunctuation(units, "...");
      i += 2;
    } else if (ch === "," || ch === "." || ch === "!" || ch === "?") {
      const { rest, orphan } = applyPunctuation(units, ch);
      if (orphan) {
        pendingRest += rest;
        if (ch === "!" || ch === "?") pendingAccent = ch;
      }
    }
    // digits and other symbols are skipped (§5)
  }

  if (units.length === 0) units.push(fallbackUnit("letter", lineIndex));
  if (pendingAccent && units[0].accent === null) units[0].accent = pendingAccent;
  return units;
}

/** Units for one lyric line. Empty/unknown input falls back to "la" (§5). */
export function unitsForLine(text, granularity = "syllable", lineIndex = 0) {
  const normalized = normalize(text).replace(/\s+/g, " ").trim();
  return granularity === "letter"
    ? letterUnits(normalized, lineIndex)
    : syllableUnits(normalized, lineIndex);
}

/** Units for all lines: [{ text, performer, units }] in line order. */
export function textToLineUnits(lines, granularity = "syllable") {
  return (lines ?? []).map((line, i) => ({
    text: line.text,
    performer: line.performer,
    units: unitsForLine(line.text, granularity, i),
  }));
}
