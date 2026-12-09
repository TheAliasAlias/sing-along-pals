import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decodeShareToken,
  decodeShareTokenAsync,
  decodeSongFile,
  encodeShareToken,
  encodeShareTokenAsync,
  encodeSongFile,
  hashForToken,
  shareTokenFromHash,
  songFileName,
} from "../js/share.js";
import { defaultState } from "../js/state.js";
import { DEFAULT_VOICE_ID } from "../js/voices.js";

function customState() {
  const state = defaultState();
  state.lines = [
    { text: "totally custom <b>lyrics</b> & stuff!", performer: "all" },
    { text: "second line goes here", performer: 0 },
  ];
  state.performers = [
    {
      voiceId: "momo",
      character: { species: "bunny", colorIndex: 5, accessory: "bow", name: "Momo<L>" },
    },
  ];
  state.tempo = 132;
  state.key = "G";
  state.seed = 98765;
  state.granularity = "letter";
  return state;
}

describe("share tokens (plain)", () => {
  it("round-trips a full song exactly", () => {
    const state = customState();
    const { state: decoded, notices } = decodeShareToken(encodeShareToken(state));
    assert.deepEqual(notices, []);
    assert.equal(decoded.lines[0].text, state.lines[0].text);
    assert.equal(decoded.lines[0].performer, "all");
    assert.equal(decoded.performers[0].voiceId, "momo");
    assert.equal(decoded.performers[0].character.species, "bunny");
    assert.equal(decoded.performers[0].character.name, "Momo<L>");
    assert.equal(decoded.tempo, 132);
    assert.equal(decoded.key, "G");
    assert.equal(decoded.seed, 98765);
    assert.equal(decoded.granularity, "letter");
  });

  it("token is URL-safe base64url", () => {
    const token = encodeShareToken(customState());
    assert.match(token, /^[A-Za-z0-9_-]+$/);
    assert.equal(shareTokenFromHash(hashForToken(token)), token);
  });

  it("rejects garbage tokens with a clear error", () => {
    assert.throws(() => decodeShareToken("!!!not-base64!!!"), /invalid|corrupted/);
    assert.throws(() => decodeShareToken(""), /invalid/);
    assert.throws(() => decodeShareToken("aGVsbG8"), /invalid|corrupted/); // "hello" is not JSON state
  });
});

describe("share tokens (compressed path)", () => {
  it("async encode/decode round-trips (compressed or plain fallback)", async () => {
    const state = customState();
    const token = await encodeShareTokenAsync(state);
    const { state: decoded } = await decodeShareTokenAsync(token);
    assert.equal(decoded.lines[1].text, state.lines[1].text);
    assert.equal(decoded.seed, 98765);
  });

  it("plain tokens decode through the async path too", async () => {
    const state = customState();
    const { state: decoded } = await decodeShareTokenAsync(encodeShareToken(state));
    assert.equal(decoded.tempo, 132);
  });
});

describe("shareTokenFromHash", () => {
  it("extracts s= from hashes and ignores others", () => {
    assert.equal(shareTokenFromHash("#s=abc-DEF_123"), "abc-DEF_123");
    assert.equal(shareTokenFromHash("#other=1"), null);
    assert.equal(shareTokenFromHash(""), null);
    assert.equal(shareTokenFromHash("#"), null);
  });
});

describe("song files", () => {
  it("round-trips through encode/decode", () => {
    const state = customState();
    const text = encodeSongFile(state);
    assert.ok(text.length < 20 * 1024);
    const { state: decoded } = decodeSongFile(text);
    assert.deepEqual(decoded.lines, state.lines);
    assert.equal(decoded.performers[0].voiceId, "momo");
  });

  it("accepts a bare state object too", () => {
    const { state: decoded } = decodeSongFile(JSON.stringify(customState()));
    assert.equal(decoded.seed, 98765);
  });

  it("rejects oversized and malformed files", () => {
    assert.throws(() => decodeSongFile("x".repeat(21 * 1024)), /too large/);
    assert.throws(() => decodeSongFile("{not json"), /valid song file/);
    assert.throws(() => decodeSongFile("[1,2,3]"), /valid song file/);
    assert.throws(() => decodeSongFile(""), /empty/);
  });

  it("sanitizes hostile state inside an otherwise valid file", () => {
    const hostile = {
      app: "sing-along-pals",
      version: 1,
      state: {
        tempo: 10000,
        style: "evil",
        performers: [{ voiceId: "ghost", character: { species: "dragon", colorIndex: 99 } }],
        lines: [{ text: "x".repeat(5000), performer: 99 }],
      },
    };
    const { state: decoded, notices } = decodeSongFile(JSON.stringify(hostile));
    assert.equal(decoded.tempo, 140);
    assert.equal(decoded.style, "sunny");
    assert.equal(decoded.performers[0].voiceId, DEFAULT_VOICE_ID);
    assert.equal(decoded.performers[0].character.species, "cat");
    assert.ok(decoded.lines[0].text.length <= 200);
    assert.ok(notices.length >= 1);
  });

  it("derives a safe download filename from the first performer", () => {
    assert.equal(songFileName(customState()), "momo-l.singalong.json");
    const anon = defaultState();
    anon.performers[0].character.name = "!!!";
    assert.equal(songFileName(anon), "song.singalong.json");
  });
});
