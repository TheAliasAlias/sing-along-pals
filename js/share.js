// Sharing: link tokens and song files (DESIGN §11). Pure functions —
// encode/decode/validate only, no DOM. All imported state is untrusted:
// it is length-capped, JSON-parsed defensively, and run through
// sanitizeState() before anyone touches it. Rendered with textContent
// by callers; nothing here generates HTML.

import { sanitizeState, toPersistable } from "./state.js?v=20261210a";

export const MAX_SONG_FILE_CHARS = 20 * 1024;
export const MAX_SHARE_TOKEN_CHARS = 20000;
export const SHARE_URL_WARN_LENGTH = 2000;
const FILE_VERSION = 1;
const FILE_APP = "sing-along-pals";

function bytesToBase64Url(bytes) {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(token) {
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_SHARE_TOKEN_CHARS) {
    throw new Error("This link looks invalid or too long.");
  }
  if (!/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error("This link looks invalid.");
  }
  const base64 = token.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  let binary;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("This link looks corrupted.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function stateToJson(state) {
  return JSON.stringify(toPersistable(sanitizeState(state).state));
}

function jsonToState(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("This data looks corrupted.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("This data looks invalid.");
  }
  return sanitizeState(parsed);
}

/** Plain (uncompressed) share token. Deterministic, sync — used in tests. */
export function encodeShareToken(state) {
  return bytesToBase64Url(new TextEncoder().encode(stateToJson(state)));
}

/**
 * Share token, deflate-compressed when CompressionStream is available
 * (prefix "z."), plain otherwise. Async because compression is async.
 */
export async function encodeShareTokenAsync(state) {
  const json = stateToJson(state);
  if (typeof CompressionStream !== "undefined") {
    try {
      const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
      return `z.${bytesToBase64Url(compressed)}`;
    } catch {
      // fall through to plain encoding
    }
  }
  return encodeShareToken(state);
}

export function decodeShareToken(token) {
  if (typeof token === "string" && token.startsWith("z.")) {
    throw new Error("This compressed link needs the async decoder.");
  }
  return jsonToState(new TextDecoder().decode(base64UrlToBytes(token)));
}

export async function decodeShareTokenAsync(token) {
  if (typeof token !== "string") throw new Error("This link looks invalid.");
  if (token.startsWith("z.")) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("This browser can't open compressed links.");
    }
    const bytes = base64UrlToBytes(token.slice(2));
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const json = await new Response(stream).text();
      return jsonToState(json);
    } catch (err) {
      if (err instanceof SyntaxError) throw err;
      throw new Error("This link looks corrupted.");
    }
  }
  return decodeShareToken(token);
}

/** Extract the token from a location hash like "#s=...". Returns null if absent. */
export function shareTokenFromHash(hash) {
  if (typeof hash !== "string") return null;
  const match = hash.match(/(?:^|&)s=([^&]+)/) ?? hash.match(/#s=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function hashForToken(token) {
  return `#s=${token}`;
}

// --- Song files ---------------------------------------------------------------

export function encodeSongFile(state) {
  const payload = {
    app: FILE_APP,
    version: FILE_VERSION,
    state: toPersistable(sanitizeState(state).state),
  };
  return JSON.stringify(payload, null, 2);
}

export function decodeSongFile(text) {
  if (typeof text !== "string" || text.length === 0) {
    throw new Error("That file is empty.");
  }
  if (text.length > MAX_SONG_FILE_CHARS) {
    throw new Error("That song file is too large (max 20 KB).");
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a valid song file.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("That file isn't a valid song file.");
  }
  // Wrapped format ({app, version, state}) or a bare state object.
  const rawState = parsed.app === FILE_APP ? parsed.state : parsed;
  if (!rawState || typeof rawState !== "object" || Array.isArray(rawState)) {
    throw new Error("That file isn't a valid song file.");
  }
  return sanitizeState(rawState);
}

export function songFileName(state) {
  const name = state?.performers?.[0]?.character?.name ?? "song";
  const slug = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `${slug || "song"}.singalong.json`;
}
