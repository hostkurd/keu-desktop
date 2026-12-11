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

Every push builds a portable Windows `.exe` on GitHub Actions ("Build" workflow). Open the run
and download **keu-windows-portable** under *Artifacts*, unzip it and run the `.exe`; nothing is
installed. It needs WebView2, which Windows 11 already has. The installer will be designed at
the end of the project.

The app uses `https://keu.apps.hostkurd.com/api/v1` unless another server is set under
"Server address" on the sign-in screen.

## Development

```bash
npm install
npm run dev          # the screens in a browser at http://127.0.0.1:1420
npm run tauri dev    # the real app window (needs Rust and, on Linux, webkit2gtk)
npm run build        # type check + production build of the screens
npm run tauri build  # the portable Windows .exe (on Windows)
```

In the browser, `/api` is forwarded to a local KEU API at `http://127.0.0.1:8099`
(`KEU_API_PROXY` changes it). Start one from a keu-api checkout with
`php -S 127.0.0.1:8099 -t public tests/Support/router.php`.

## Layout

- `src/lib/api.ts` the API client (token, errors, Tauri or browser fetch)
- `src/lib/auth.tsx` sign-in and permissions (`can('engineers.edit')`)
- `src/lib/i18n.tsx` Kurdish and English texts; Kurdish texts are machine-written, have a native speaker check them
- `src/lib/lookups.ts` the lookup lists (cities, fields, ...) loaded once after sign-in
- `src/pages/` the screens; `src/components/Layout.tsx` the window frame and menu
- `src-tauri/` the Rust side: window, HTTP plugin, allowed API hosts (`capabilities/default.json`), installer settings

Lookups arrive from the API as ids and are shown by name from `GET /lookups`. Money is shown
with its currency (IQD or USD) and never added across currencies.
