#!/usr/bin/env node
// Writes the release manifest that keu-api reads (KEU_UPDATE_MANIFEST_URL).
//   node scripts/release-manifest.mjs <version> <setup.exe> <base url> <out.json>
// The signature is the setup's ".sig" file when the build made one (signing key set), else "".
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [version, setup, baseUrl, out] = process.argv.slice(2);
if (!version || !setup || !baseUrl || !out) {
  console.error('Usage: node scripts/release-manifest.mjs <version> <setup.exe> <base url> <out.json>');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const notesFile = join(root, 'release-notes', `${version}.json`);
if (!existsSync(notesFile)) {
  console.error(`Missing release-notes/${version}.json ({"ku": [...], "en": [...]})`);
  process.exit(1);
}
const notes = JSON.parse(readFileSync(notesFile, 'utf8'));
for (const lang of ['ku', 'en']) {
  if (!Array.isArray(notes[lang]) || notes[lang].length === 0 || notes[lang].some((n) => typeof n !== 'string' || n.trim() === '' || n === '...')) {
    console.error(`release-notes/${version}.json: "${lang}" needs at least one note (no "...")`);
    process.exit(1);
  }
}
const sig = `${setup}.sig`;
const url = `${baseUrl.replace(/\/$/, '')}/releases/${version}/${basename(setup)}`;
const manifest = {
  version,
  pub_date: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  notes: { ku: notes.ku, en: notes.en },
  size: statSync(setup).size,
  setup_url: url,
  platforms: {
    'windows-x86_64': { url, signature: existsSync(sig) ? readFileSync(sig, 'utf8').trim() : '' },
  },
};
writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(manifest, null, 2));
