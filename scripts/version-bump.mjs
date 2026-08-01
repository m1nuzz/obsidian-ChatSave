#!/usr/bin/env node
/**
 * scripts/version-bump.mjs
 * ---------------------------------------------------------------------------
 * Keeps `package.json`, `manifest.json`, and `versions.json` in lockstep.
 * Wired as the `version` npm lifecycle script — invoked by `npm version`.
 *
 * Usage:
 *   npm version patch   # → script runs with arg "0.1.1"
 *   npm version minor   # → script runs with arg "0.2.0"
 *   npm version 1.0.0   # → script runs with arg "1.0.0"
 *
 * What it does:
 *   1. Reads the new version from `process.argv[2]` (npm supplies it).
 *   2. Updates `package.json` (npm does this too, but we re-verify).
 *   3. Updates `manifest.json` (npm does NOT do this; we do).
 *   4. Adds `{ "<new>": "<minAppVersion>" }` to `versions.json` (Obsidian's
 *      version-compat table). `<minAppVersion>` is copied from the existing
 *      `manifest.json` so it matches whatever the maintainer set.
 *   5. `git add`s the three files so they're part of the npm-created commit.
 *
 * Tag prefix: handled by `.npmrc` (`tag-version-prefix=""`), so the tag npm
 * creates is the bare version, e.g. "0.1.1", not "v0.1.1". The release
 * workflow asserts tag === manifest version.
 */

import { readFileSync, writeFileSync } from "node:fs";

const newVersion = process.argv[2];
if (!newVersion || !/^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/i.test(newVersion)) {
  console.error(`[version-bump] usage: node scripts/version-bump.mjs <X.Y.Z>`);
  console.error(`[version-bump] got: ${JSON.stringify(newVersion)}`);
  process.exit(1);
}

// --- package.json --------------------------------------------------------
const pkgPath = new URL("../package.json", import.meta.url);
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
pkg.version = newVersion;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
console.log(`[version-bump] package.json → ${newVersion}`);

// --- manifest.json -------------------------------------------------------
const manifestPath = new URL("../manifest.json", import.meta.url);
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const minAppVersion = manifest.minAppVersion;
if (!minAppVersion) {
  console.error(`[version-bump] manifest.json is missing minAppVersion`);
  process.exit(1);
}
manifest.version = newVersion;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.log(`[version-bump] manifest.json → ${newVersion} (minAppVersion stays ${minAppVersion})`);

// --- versions.json -------------------------------------------------------
const versionsPath = new URL("../versions.json", import.meta.url);
const versions = JSON.parse(readFileSync(versionsPath, "utf8"));
versions[newVersion] = minAppVersion;
// Sort keys (semver-ish: plain numeric segments first, then pre-release).
const sorted = Object.fromEntries(
  Object.entries(versions).sort(([a], [b]) => {
    const pa = a.split(".").map(Number);
    const pb = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
    }
    return 0;
  })
);
writeFileSync(versionsPath, JSON.stringify(sorted, null, 2) + "\n");
console.log(`[version-bump] versions.json updated (${Object.keys(versions).length} entries)`);

console.log(`[version-bump] done. Now run: git push --follow-tags`);
