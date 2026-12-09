#!/usr/bin/env node
// Bump the cache-busting version on every ES module import.
//
// There is no build step, so a deploy is just "these files". Browsers (and
// GitHub Pages' ~10 minute cache) will happily serve stale modules after an
// edit, which can mix old and new code and break things in confusing ways.
// Every relative import therefore carries a `?v=` tag; this script rewrites
// them all in one go.
//
// Usage:  node scripts/bump-version.mjs 20260101a
//         bun  scripts/bump-version.mjs 20260101a
//
// Run it after changing any file in js/ and before publishing.

import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const version = process.argv[2];
if (!version || !/^[0-9A-Za-z.-]+$/.test(version)) {
  console.error("Usage: node scripts/bump-version.mjs <version-tag>");
  console.error("Example: node scripts/bump-version.mjs 20260101a");
  process.exit(1);
}

const root = new URL("..", import.meta.url).pathname;
const jsDir = join(root, "js");

let files = 0;
let rewrites = 0;

const jsFiles = (await readdir(jsDir)).filter((f) => f.endsWith(".js"));
for (const name of jsFiles) {
  const path = join(jsDir, name);
  const before = await readFile(path, "utf8");
  const after = before
    // existing versions -> new version
    .replace(/(from "\.\/[^"?]+)\?v=[0-9A-Za-z.-]+"/g, `$1?v=${version}"`)
    // unversioned -> versioned
    .replace(/(from "\.\/[^"?]+)"/g, `$1?v=${version}"`);
  if (after !== before) {
    const count = (after.match(/\?v=/g) ?? []).length;
    rewrites += count;
    files += 1;
    await writeFile(path, after);
  }
}

for (const html of ["index.html", "voices.html"]) {
  const path = join(root, html);
  const before = await readFile(path, "utf8");
  const after = before.replace(
    /(src="\.\/js\/[^"?]+)(\?v=[0-9A-Za-z.-]+)?"/g,
    `$1?v=${version}"`,
  );
  if (after !== before) {
    files += 1;
    await writeFile(path, after);
  }
}

console.log(`Bumped ${rewrites} imports across ${files} files to v=${version}.`);
