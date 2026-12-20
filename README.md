# KEU desktop

The staff app of the Kurdistan Engineers Union (KEU): engineers, bureaus, supervision
projects, payments and documents. A [Tauri 2](https://tauri.app) Windows app with React and
TypeScript screens in Kurdish (Sorani, right to left) and English.

The app talks only to the KEU API ([hostkurd/keu-api](https://github.com/hostkurd/keu-api),
`/api/v1`). It holds no database or S3 keys: staff sign in with their email (or user name) and
password, and the API checks every permission. Requests go through the Rust side
(`tauri-plugin-http`), so the API needs no CORS settings.

Runs on Windows 10 and 11 (it uses Microsoft WebView2, which they already have).

## Getting the app

Staff install the app with the setup: **https://cdn.keu92.org/KEU-Setup.exe** (Kurdish or
English, installs for the Windows user without asking for admin rights). After that the app
checks for updates when it starts and every 4 hours.

**Silent install (for IT).** Run the setup *as the staff member's own Windows user* (it installs
for that user, so an admin account would install it for the admin only):

```
KEU-Setup.exe /S /SERVER=https://keu.apps.hostkurd.com/api/v1 /APPLANG=ku
```

- `/S` installs without any window (Start menu and desktop shortcuts are made).
- `/SERVER=` sets the server address the app uses (optional; read once on the first start,
  Super Admin can change it later under File > Server).
- `/APPLANG=ku` or `en` sets the app's language for the first start (optional).
- `/R` opens KEU when the install is done. `/NS` makes no shortcuts.
- Remove silently: `"%LOCALAPPDATA%\KEU\uninstall.exe" /S` (add `/DELETEAPPDATA` to also remove
  this computer's KEU settings, sign-in and cache).

Every push also builds a test setup and the portable `.exe` on GitHub Actions ("Build"
workflow): open the run and download **keu-windows-setup** or **keu-windows-portable** under
*Artifacts*.

## Releasing a new version

1. `node scripts/bump-version.mjs 0.3.0` sets the version in package.json, package-lock.json,
   tauri.conf.json, Cargo.toml, Cargo.lock and src/version.ts, and starts
   `release-notes/0.3.0.json`. Write the notes there in Kurdish (`ku`) and English (`en`): staff
   see them in "What's new". Commit and merge.
2. Tag it: `git tag v0.3.0 && git push origin v0.3.0`. The **Release** workflow builds the setup
   and uploads it to Cloudflare R2 (`keu-cdn` bucket) under `releases/0.3.0/`
   (`KEU-Setup-0.3.0.exe`, its `.sig` when signed, `manifest.json`). Staff don't see it yet:
   install it from the link in the run summary and test it.
3. Run **Publish release** (Actions, Run workflow) with `0.3.0`. It copies the manifest to
   `stable/latest.json` and the setup to `KEU-Setup.exe`. keu-api reads the manifest
   (`KEU_UPDATE_MANIFEST_URL=https://cdn.keu92.org/stable/latest.json`, kept 10 minutes), so
   every computer is offered the update within about 10 minutes. Run it with an older version to
   roll back the download link and stop new offers.

To force everyone onto a version (for example after a database change), set
`KEU_APP_MIN_VERSION=0.3.0` in keu-api's `.env`: older apps then show "Update required" instead
of the sign-in form.

Secrets (repository settings, Actions): `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY` (an R2 token with Object Read & Write on `keu-cdn`). Optional:
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (from
`npx tauri signer generate`), with the public key in `src-tauri/tauri.conf.json` under
`plugins.updater.pubkey`. Without the key the app can't install updates itself: it shows the
update and a "Download" button that opens the setup.

The setup is a custom NSIS template (`src-tauri/nsis/`): `installer.nsi` (Tauri's template
with KEU changes), `keu-ui.nsh` (the larger window and the blue side panel with the steps),
`keu-pages.nsh` (welcome, already installed / update, location, finish and the uninstaller's
pages), `keu-strings.nsh` (Kurdish and English texts), `Sorani.nlf`/`Sorani.nsh` (Kurdish,
right to left) and `img/` (side panel and icons for 100-200% display scale). On pull requests
the Build workflow runs the setup on Windows and saves a picture of every page
(`scripts/setup-shots.ps1`, artifact **keu-setup-screenshots**).

The app uses `https://keu.apps.hostkurd.com/api/v1` unless another server is set under
"Server address" on the sign-in screen.

## Development

```bash
npm install
npm run dev          # the screens in a browser at http://127.0.0.1:1420
npm run tauri dev    # the real app window (needs Rust and, on Linux, webkit2gtk)
npm run build        # type check + production build of the screens
npm run tauri build  # the setup and the app's .exe (on Windows)
```

In the browser, `/api` is forwarded to a local KEU API at `http://127.0.0.1:8099`
(`KEU_API_PROXY` changes it). Start one from a keu-api checkout with
`php -S 127.0.0.1:8099 -t public tests/Support/router.php`.

## Layout

- `src/lib/api.ts` the API client (token, errors, Tauri or browser fetch)
- `src/lib/auth.tsx` sign-in and permissions (`can('engineers.edit')`)
- `src/lib/i18n.tsx` Kurdish and English texts; Kurdish texts are machine-written, have a native speaker check them
- `src/lib/updater.tsx` update checks, the update bar, What's new and "Update required"
- `src/lib/lookups.ts` the lookup lists (cities, fields, ...) loaded once after sign-in
- `src/pages/` the screens; `src/components/Layout.tsx` the window frame and menu
- `src-tauri/` the Rust side: window, HTTP plugin, allowed API hosts (`capabilities/default.json`), the setup (`nsis/`), updates (`src/update.rs`)

Lookups arrive from the API as ids and are shown by name from `GET /lookups`. Money is shown
with its currency (IQD or USD) and never added across currencies.
