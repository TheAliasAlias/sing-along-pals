import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { syllabify, unitsForLine } from "../js/lyrics.js";

const texts = (units) => units.map((u) => u.text);
const vowels = (units) => units.map((u) => u.vowel);

describe("syllabify heuristic", () => {
  it("splits common words sensibly", () => {
    assert.deepEqual(syllabify("hello"), ["hel", "lo"]);
    assert.deepEqual(syllabify("banana"), ["ba", "na", "na"]);
    assert.deepEqual(syllabify("sing"), ["sing"]);
    assert.deepEqual(syllabify("happy"), ["hap", "py"]);
    assert.deepEqual(syllabify("queue"), ["queue"]);
  });

  it("handles silent trailing e, except consonant+le", () => {
    assert.deepEqual(syllabify("make"), ["make"]);
    assert.deepEqual(syllabify("table"), ["ta", "ble"]);
  });

  it("treats y as a vowel when not next to a vowel", () => {
    assert.deepEqual(syllabify("rhythm"), ["rhythm"]);
    assert.equal(syllabify("happy").length, 2);
  });

  it("returns [] for vowel-less words (la fallback upstream)", () => {
    assert.deepEqual(syllabify("bcdfg"), []);
  });
});

describe("unitsForLine syllable mode", () => {
  it("extracts a dominant vowel per syllable (y counts as i)", () => {
    const units = unitsForLine("hello happy", "syllable");
    assert.deepEqual(texts(units), ["hel", "lo", "hap", "py"]);
    assert.deepEqual(vowels(units), ["e", "o", "a", "i"]);
    assert.deepEqual(units.map((u) => u.wordIndex), [0, 0, 1, 1]);
  });

  it("normalizes case and strips emoji", () => {
    const units = unitsForLine("HELLO 👋 WORLD", "syllable");
    assert.deepEqual(texts(units), ["hel", "lo", "world"]);
  });

  it("marks the first syllable of each word stressed", () => {
    const units = unitsForLine("banana sing", "syllable");
    assert.deepEqual(units.map((u) => u.isStress), [true, false, false, true]);
  });

  it("applies punctuation rests and accents", () => {
    const units = unitsForLine("hi, there.", "syllable");
    assert.equal(units[0].restAfter, 0.5); // comma
    assert.equal(units.at(-1).restAfter, 1); // period

    const excited = unitsForLine("wow!", "syllable");
    assert.equal(excited.at(-1).accent, "!");

    const questioning = unitsForLine("really?", "syllable");
    assert.equal(questioning.at(-1).accent, "?");

    const trailing = unitsForLine("wait...", "syllable");
    assert.equal(trailing.at(-1).restAfter, 1.5);
  });

  it("falls back to la for empty or vowel-less input", () => {
    assert.deepEqual(texts(unitsForLine("", "syllable")), ["la"]);
    assert.deepEqual(texts(unitsForLine("bcdfg", "syllable")), ["la"]);
    assert.deepEqual(texts(unitsForLine("123 !!!", "syllable")), ["la"]);
  });
});

describe("unitsForLine letter mode", () => {
  it("makes one unit per letter; spaces become a short rest", () => {
    const units = unitsForLine("hi there", "letter");
    assert.deepEqual(texts(units), ["h", "i", "t", "h", "e", "r", "e"]);
    assert.equal(units[1].restAfter, 0.25); // the space after "hi"
    assert.equal(units[1].isVowel, true);
    assert.equal(units[0].isVowel, false);
  });

  it("skips digits/symbols and keeps punctuation effects", () => {
    const units = unitsForLine("a1b!", "letter");
    assert.deepEqual(texts(units), ["a", "b"]);
    assert.equal(units.at(-1).accent, "!");
  });

  it("carries the letter itself for pitch offsets", () => {
    const units = unitsForLine("z", "letter");
    assert.equal(units[0].letter, "z");
    assert.equal(units[0].onset, "z");
  });
});
