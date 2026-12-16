#!/usr/bin/env node
// Sets the app version everywhere it is written and starts release-notes/<version>.json.
//   node scripts/bump-version.mjs 0.3.0
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2] ?? '';
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('Usage: node scripts/bump-version.mjs 1.2.3');
  process.exit(1);
}

function edit(file, pattern, replacement) {
  const path = join(root, file);
  const text = readFileSync(path, 'utf8');
  if (!pattern.test(text)) throw new Error(`No version found in ${file}`);
  writeFileSync(path, text.replace(pattern, replacement));
  console.log(`${file}: ${version}`);
}

edit('package.json', /("version":\s*")[^"]+(")/, `$1${version}$2`);
edit('package-lock.json', /^(\{\s*"name":\s*"[^"]+",\s*"version":\s*")[^"]+(")/, `$1${version}$2`);
edit('package-lock.json', /("packages":\s*\{\s*"":\s*\{\s*"name":\s*"[^"]+",\s*"version":\s*")[^"]+(")/, `$1${version}$2`);
edit('src-tauri/tauri.conf.json', /("version":\s*")[^"]+(")/, `$1${version}$2`);
edit('src-tauri/Cargo.toml', /^(version\s*=\s*")[^"]+(")/m, `$1${version}$2`);
edit('src-tauri/Cargo.lock', /(name = "keu-desktop"\nversion = ")[^"]+(")/, `$1${version}$2`);
edit('src/version.ts', /(APP_VERSION = ')[^']+(')/, `$1${version}$2`);

const notes = join(root, 'release-notes', `${version}.json`);
if (!existsSync(notes)) {
  writeFileSync(notes, JSON.stringify({ ku: ['...'], en: ['...'] }, null, 2) + '\n');
  console.log(`release-notes/${version}.json: written, fill in the notes`);
}
