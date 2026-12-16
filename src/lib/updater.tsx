import { useEffect, useState, useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ApiError, inTauri, request, serverUrl } from './api';
import { useI18n } from './i18n';
import { Button } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Dialog, MessageBox } from '../ui/popups';
import { APP_VERSION } from '../version';

/**
 * App updates. The KEU API says whether a newer version exists
 * (GET /app/update/windows/x86_64/{this version}, public, 204 = none); its
 * answer is Tauri's update format plus a "keu" part with the Kurdish and
 * English notes, the size, the setup's download link and whether the update
 * is required. The files are on Cloudflare R2 (cdn.keu92.org).
 *
 * Signed builds (src-tauri/src/update.rs, update_supported) download the
 * update in the background, then a bar under the ribbon offers Restart now or
 * Later; Later installs it when KEU closes. Unsigned builds (no signing key
 * yet) offer the setup's download link instead.
 */
export type UpdateInfo = {
  version: string;
  /** yyyy-mm-dd */
  date: string;
  /** MB, or null when the server does not know */
  size: number | null;
  notes: { ku: string[]; en: string[] };
  setupUrl: string | null;
  required: boolean;
  /** The release has an update signature: the app can install it by itself. */
  signed: boolean;
};
export type UpdateState =
  | { phase: 'idle' }
  | { phase: 'checking'; manual: boolean }
  | { phase: 'latest' }
  /** Found, and this build cannot install it by itself: offer the download link. */
  | { phase: 'available'; info: UpdateInfo; later?: boolean }
  | { phase: 'downloading'; info: UpdateInfo; done: number; manual: boolean }
  | { phase: 'ready'; info: UpdateInfo; later?: boolean }
  | { phase: 'error'; message: string; manual: boolean };

type Answer = {
  version: string;
  pub_date?: string | null;
  url: string;
  signature?: string;
  keu?: {
    notes?: { ku?: string[]; en?: string[] };
    size?: number | null;
    setup_url?: string | null;
    required?: boolean;
  };
};

/** How often the app asks for a new version while it is open. */
const EVERY = 4 * 60 * 60 * 1000;
/** Notes of the version being installed, shown once after the restart. */
const NOTES_KEY = 'keu.updateNotes';

let state: UpdateState = { phase: 'idle' };
const listeners = new Set<() => void>();
function set(next: UpdateState) { state = next; listeners.forEach((l) => l()); }
export function useUpdate() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}

const UPDATE_PATH = `/app/update/windows/x86_64/${APP_VERSION}`;

/** Asks the server. Null = no newer version. */
export async function fetchUpdate(): Promise<UpdateInfo | null> {
  const a = await request<Answer | undefined>('GET', UPDATE_PATH, { quiet401: true });
  if (!a || !a.version) return null;
  return {
    version: a.version,
    date: (a.pub_date ?? '').slice(0, 10),
    size: a.keu?.size ?? null,
    notes: { ku: a.keu?.notes?.ku ?? [], en: a.keu?.notes?.en ?? [] },
    setupUrl: a.keu?.setup_url ?? null,
    required: a.keu?.required === true,
    signed: !!a.signature,
  };
}

let supported: Promise<boolean> | null = null;
/** Whether this build installs updates by itself (signed updates, Windows). */
export function canSelfUpdate(): Promise<boolean> {
  if (!inTauri) return Promise.resolve(false);
  supported ??= invoke<boolean>('update_supported').catch(() => false);
  return supported;
}

/** Downloads the update (signed builds); `onDone` gets the share downloaded, 0-1. */
export async function downloadUpdate(info: UpdateInfo, onDone: (share: number) => void): Promise<void> {
  const total = (info.size ?? 0) * 1024 * 1024;
  const off = await listen<{ done: number; total: number | null }>('update-progress', (e) => {
    const all = e.payload.total || total;
    if (all > 0) onDone(Math.min(1, e.payload.done / all));
  });
  try {
    await invoke<string | null>('update_download', { url: serverUrl() + UPDATE_PATH });
    localStorage.setItem(NOTES_KEY, JSON.stringify(info));
  } finally {
    off();
  }
}

/** Installs the downloaded update: KEU closes and opens again when it is done. */
export async function installUpdate(): Promise<void> {
  await invoke('update_install', { restart: true });
}

let running = false;
/** Checks for an update; `manual` = Check for updates in About (shows every outcome). */
export async function checkForUpdate(manual = false): Promise<void> {
  if (state.phase === 'ready' || state.phase === 'available') {
    if (manual) set({ ...state, later: false });
    return;
  }
  if (running) {
    if (manual && state.phase === 'downloading') set({ ...state, manual: true });
    return;
  }
  running = true;
  if (manual) set({ phase: 'checking', manual });
  try {
    const info = await fetchUpdate();
    if (!info) { set(manual ? { phase: 'latest' } : { phase: 'idle' }); return; }
    if (!info.signed || !(await canSelfUpdate())) { set({ phase: 'available', info }); return; }
    set({ phase: 'downloading', info, done: 0, manual });
    await downloadUpdate(info, (done) => { if (state.phase === 'downloading') set({ ...state, done }); });
    set({ phase: 'ready', info });
  } catch (err) {
    const message = err instanceof ApiError ? err.message : String(err);
    set(manual ? { phase: 'error', message, manual } : { phase: 'idle' });
  } finally {
    running = false;
  }
}

export const updateActions = {
  later() { if (state.phase === 'ready' || state.phase === 'available') set({ ...state, later: true }); },
  dismiss() { if (state.phase === 'latest' || state.phase === 'error' || state.phase === 'checking') set({ phase: 'idle' }); },
  hideDownload() { if (state.phase === 'downloading') set({ ...state, manual: false }); },
};

/** Checks soon after sign-in and then every 4 hours (the main window, signed in). */
export function useUpdateChecks() {
  useEffect(() => {
    if (!inTauri) return;
    const first = window.setTimeout(() => void checkForUpdate(), 8000);
    const timer = window.setInterval(() => void checkForUpdate(), EVERY);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, []);
}

/** The notes of the version that was just installed, once (then forgotten). */
export function useJustUpdated(): [UpdateInfo | null, () => void] {
  const [info, setInfo] = useState<UpdateInfo | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(NOTES_KEY) ?? 'null') as UpdateInfo | null;
      return saved && saved.version === APP_VERSION ? saved : null;
    } catch {
      return null;
    }
  });
  return [info, () => { localStorage.removeItem(NOTES_KEY); setInfo(null); }];
}

const U = {
  barReady: ['وەشانی نوێی KEU ({v}) ئامادەیە. بۆ دامەزراندنی، بەرنامەکە دووبارە بکەرەوە.', 'KEU {v} is ready. Restart the app to install it; it takes about a minute.'],
  barAvailable: ['وەشانی نوێی KEU ({v}) هەیە. فایلی دامەزراندنەکە دابگرە و بیکەرەوە.', 'KEU {v} is available. Download the setup and run it.'],
  whatsNew: ['چی نوێیە', "What's new"],
  restartNow: ['ئێستا نوێی بکەرەوە', 'Restart now'],
  download: ['داگرتن', 'Download'],
  later: ['دواتر', 'Later'],
  laterHint: ['کاتێک KEU دادەخەیت خۆکارانە دادەمەزرێت.', 'It installs by itself the next time KEU is closed.'],
  statusReady: ['نوێکردنەوە ئامادەیە', 'Update ready'],
  statusAvailable: ['وەشانی نوێ هەیە', 'New version'],
  newTitle: ['وەشانی نوێی KEU', 'New version of KEU'],
  newHead: ['وەشانی {v} ئامادەیە', 'Version {v} is ready'],
  availHead: ['وەشانی {v} هەیە', 'Version {v} is available'],
  afterTitle: ['KEU نوێ کرایەوە', 'KEU was updated'],
  afterHead: ['چی نوێیە لە وەشانی {v}', "What's new in version {v}"],
  youHave: ['وەشانی ئێستا: {cur}', 'You have: {cur}'],
  released: ['بڵاوکرایەوە: {date}', 'Released: {date}'],
  noNotes: ['چاککردن و باشترکردنی بەرنامەکە.', 'Fixes and improvements.'],
  ok: ['باشە', 'OK'],
  closeNote: ['KEU دادەخرێت، نوێکردنەوەکە دادەمەزرێت و خۆکارانە دەکرێتەوە. کارە پاشەکەوتکراوەکانت لە دەست نادەیت.', 'KEU closes, installs the update and opens again by itself. Saved work is not affected.'],
  availNote: ['فایلی دامەزراندنەکە دابگرە و بیکەرەوە؛ پێش دامەزراندن KEU دابخە. زانیاری و ڕێکخستنەکانت وەک خۆیان دەمێننەوە.', 'Download the setup and run it; close KEU before installing. Your data and settings stay as they are.'],
  unsavedHead: ['هەندێک فۆڕم گۆڕانکاریی پاشەکەوتنەکراویان تێدایە', 'Some forms have unsaved changes'],
  unsavedText: ['پێش نوێکردنەوە پاشەکەوتیان بکە، یان نوێکردنەوەکە بۆ دواتر جێبهێڵە.', 'Save them before updating, or update later.'],
  unsavedList: ['فۆڕمە کراوەکان: {list}', 'Open forms: {list}'],
  updateAnyway: ['نوێکردنەوە بەبێ پاشەکەوت', 'Update without saving'],
  backToWork: ['گەڕانەوە بۆ کار', 'Back to work'],
  downloading: ['داگرتنی وەشانی {v}', 'Downloading version {v}'],
  downloadOf: ['{a} لە {b} MB', '{a} of {b} MB'],
  downloadNote: ['دوای تەواوبوونی داگرتن، بۆ دامەزراندنی KEU دووبارە بکەرەوە. دەتوانیت ئەم پەنجەرەیە دابخەیت؛ داگرتن بەردەوام دەبێت.', 'When the download ends, restart KEU to install it. You can close this window; the download goes on.'],
  hide: ['شاردنەوە', 'Hide'],
  checkUpdates: ['پشکنینی نوێکردنەوە', 'Check for updates'],
  checking: ['پشکنین...', 'Checking...'],
  latestTitle: ['نوێکردنەوە', 'Updates'],
  latestHead: ['نوێترین وەشانت هەیە', 'You have the latest version'],
  latestText: ['KEU {v} نوێترین وەشانە. بەرنامەکە هەموو ٤ کاتژمێرێک خۆکارانە دەپشکنێت.', 'KEU {v} is the newest version. The app also checks by itself every 4 hours.'],
  errorHead: ['نەتوانرا نوێکردنەوە بپشکنرێت', "Couldn't check for updates"],
  errorText: ['دواتر هەوڵ بدەرەوە. هۆکار: {m}', 'Try again later. Reason: {m}'],
  failedText: ['نەتوانرا نوێکردنەوەکە دابمەزرێت. فایلی دامەزراندنەکە دابگرە و بیکەرەوە.', "The update couldn't be installed. Download the setup and run it."],
  version: ['وەشان', 'Version'],
  reqTitle: ['پێویستە KEU نوێ بکرێتەوە', 'KEU needs to be updated'],
  reqText: ['ئەم وەشانەی KEU ({cur}) کۆنە و ڕاژەکار چیتر وەریناگرێت. پێش چوونەژوورەوە وەشانی {v} دابمەزرێنە.', 'This version of KEU ({cur}) is too old for the server. Install version {v} before signing in.'],
  reqNothing: ['هیچ زانیارییەک ناسڕێتەوە و ڕێکخستنەکانت وەک خۆیان دەمێننەوە.', 'No data is lost and your settings stay as they are.'],
  updateNow: ['ئێستا نوێی بکەرەوە', 'Update now'],
} as const;
type UKey = keyof typeof U;

export function useUpdateText() {
  const { lang, number } = useI18n();
  return (key: UKey, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce<string>((s, [k, v]) => s.replace(`{${k}}`, typeof v === 'number' ? number(v) : String(v)), U[key][lang === 'ku' ? 0 : 1]);
}

function openSetup(info: UpdateInfo) {
  if (!info.setupUrl) return;
  if (inTauri) void invoke('open_url', { url: info.setupUrl });
  else window.open(info.setupUrl, '_blank');
}

/** Bar under the ribbon: an update is ready (Restart now / Later) or can be downloaded. */
export function UpdateBar({ onWhatsNew, onRestart }: { onWhatsNew: () => void; onRestart: () => void }) {
  const u = useUpdate();
  const w = useUpdateText();
  if ((u.phase !== 'ready' && u.phase !== 'available') || u.later) return null;
  return (
    <div role="status" className="row small" style={{ gap: 8, padding: '5px 14px', background: '#e8f1fb', color: '#0b4a8b', borderBottom: '1px solid #c7dcf3' }}>
      <Icon name="download" size={15} />
      <span className="grow">{w(u.phase === 'ready' ? 'barReady' : 'barAvailable', { v: u.info.version })}</span>
      <Button size="sm" onClick={onWhatsNew}>{w('whatsNew')}</Button>
      {u.phase === 'ready'
        ? <Button size="sm" variant="primary" onClick={onRestart}>{w('restartNow')}</Button>
        : <Button size="sm" variant="primary" onClick={() => openSetup(u.info)}>{w('download')}</Button>}
      {!u.info.required && <Button size="sm" onClick={() => updateActions.later()} title={u.phase === 'ready' ? w('laterHint') : undefined}>{w('later')}</Button>}
    </div>
  );
}

/** Status bar: a small green "Update ready" that opens What's new. */
export function UpdateStatus({ onClick }: { onClick: () => void }) {
  const u = useUpdate();
  const w = useUpdateText();
  if (u.phase !== 'ready' && u.phase !== 'available') return null;
  return (
    <button type="button" className="row small" onClick={onClick} style={{ gap: 4, border: 'none', background: 'none', cursor: 'pointer', color: '#1f7a3a', fontWeight: 600 }}>
      <Icon name="download" size={13} />{w(u.phase === 'ready' ? 'statusReady' : 'statusAvailable')}
    </button>
  );
}

function Notes({ info }: { info: UpdateInfo }) {
  const { lang } = useI18n();
  const w = useUpdateText();
  const list = info.notes[lang === 'ku' ? 'ku' : 'en'];
  const shown = list.length ? list : (lang === 'ku' ? info.notes.en : info.notes.ku);
  return (
    <ul style={{ margin: '4px 0 0', paddingInlineStart: 20, display: 'grid', gap: 6, lineHeight: 1.55 }}>
      {(shown.length ? shown : [w('noNotes')]).map((n) => <li key={n}>{n}</li>)}
    </ul>
  );
}

/** What's new: before installing (Restart now / Later, or Download) or once after the update (OK). */
export function WhatsNewDialog({ info, after, onRestart, onClose }: { info: UpdateInfo; after?: boolean; onRestart?: () => void; onClose: () => void }) {
  const w = useUpdateText();
  const u = useUpdate();
  const manualOnly = !after && u.phase === 'available';
  return (
    <Dialog title={after ? w('afterTitle') : w('newTitle')} icon={after ? 'check' : 'download'} iconTone={after ? 'green' : 'blue'} width={500} onClose={onClose}
      footer={after
        ? <Button variant="primary" onClick={onClose} data-autofocus="">{w('ok')}</Button>
        : <>
            {!info.required && <Button onClick={() => { updateActions.later(); onClose(); }}>{w('later')}</Button>}
            {manualOnly
              ? <Button variant="primary" onClick={() => { openSetup(info); onClose(); }}>{w('download')}</Button>
              : <Button variant="primary" onClick={onRestart}>{w('restartNow')}</Button>}
          </>}>
      <div className="col" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 12 }}>
          <span style={{ width: 44, height: 44, borderRadius: 11, background: after ? '#e7f4ec' : '#e8f1fb', color: after ? '#1f7a3a' : '#0b5cad', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Icon name={after ? 'check' : 'download'} size={22} />
          </span>
          <div className="col" style={{ gap: 2 }}>
            <b style={{ fontSize: 15 }}>{w(after ? 'afterHead' : manualOnly ? 'availHead' : 'newHead', { v: info.version })}</b>
            <span className="muted small">
              {info.date && w('released', { date: info.date })}
              {!after && <>{info.date && ' · '}{w('youHave', { cur: APP_VERSION })}{info.size ? <> · <bdi className="ltr">{info.size} MB</bdi></> : null}</>}
            </span>
          </div>
        </div>
        <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px', background: 'var(--bg-2, #fafbfc)' }}>
          <div className="small" style={{ fontWeight: 600, marginBottom: 2 }}>{w('whatsNew')}</div>
          <Notes info={info} />
        </div>
        {!after && <div className="row muted small" style={{ gap: 6, alignItems: 'flex-start' }}><Icon name="info" size={14} />{w(manualOnly ? 'availNote' : 'closeNote')}</div>}
      </div>
    </Dialog>
  );
}

/** Restart now while a form has unsaved changes. */
export function UnsavedUpdateBox({ forms, onUpdate, onClose }: { forms: string[]; onUpdate: () => void; onClose: () => void }) {
  const w = useUpdateText();
  const { lang } = useI18n();
  return (
    <MessageBox kind="warning" title={w('newTitle')} heading={w('unsavedHead')} onClose={onClose}
      buttons={[{ label: w('updateAnyway'), onClick: onUpdate }, { label: w('backToWork'), onClick: onClose, primary: true, focus: true }]}>
      <p style={{ margin: 0 }}>{w('unsavedText')}</p>
      <p style={{ margin: '6px 0 0' }} className="muted">{w('unsavedList', { list: forms.join(lang === 'ku' ? '، ' : ', ') })}</p>
    </MessageBox>
  );
}

function Progress({ done }: { done: number }) {
  return (
    <div style={{ height: 8, borderRadius: 4, background: '#e4e7ec', overflow: 'hidden' }}>
      <div style={{ width: `${Math.round(done * 100)}%`, height: '100%', background: '#0b5cad', borderRadius: 4, transition: 'width .3s' }} />
    </div>
  );
}

function DownloadFacts({ info, done }: { info: UpdateInfo; done: number }) {
  const w = useUpdateText();
  const { number } = useI18n();
  return (
    <div className="row small muted">
      <span className="grow">{number(Math.round(done * 100))}%</span>
      {info.size ? <bdi>{w('downloadOf', { a: number(Math.round(info.size * done * 10) / 10), b: number(info.size) })}</bdi> : null}
    </div>
  );
}

/** Download progress after Check for updates; hiding it lets the download go on. */
export function DownloadDialog() {
  const u = useUpdate();
  const w = useUpdateText();
  if (u.phase !== 'downloading' || !u.manual) return null;
  return (
    <Dialog title={w('newTitle')} icon="download" width={440} onClose={() => updateActions.hideDownload()} closeOnOverlay={false}
      footer={<Button onClick={() => updateActions.hideDownload()}>{w('hide')}</Button>}>
      <div className="col" style={{ gap: 10 }}>
        <b>{w('downloading', { v: u.info.version })}</b>
        <Progress done={u.done} />
        <DownloadFacts info={u.info} done={u.done} />
        <div className="row muted small" style={{ gap: 6, alignItems: 'flex-start' }}><Icon name="info" size={14} />{w('downloadNote')}</div>
      </div>
    </Dialog>
  );
}

/** About window: the version and Check for updates, with its answer. */
export function AboutUpdate() {
  const u = useUpdate();
  const w = useUpdateText();
  const checking = u.phase === 'checking';
  return (
    <>
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <span className="grow">{w('version')}: <b className="ltr">{APP_VERSION}</b></span>
        <Button size="sm" icon="refresh" busy={checking} onClick={() => void checkForUpdate(true)}>{checking ? w('checking') : w('checkUpdates')}</Button>
      </div>
      {u.phase === 'latest' && (
        <MessageBox kind="info" title={w('latestTitle')} heading={w('latestHead')} onClose={() => updateActions.dismiss()}
          buttons={[{ label: w('ok'), onClick: () => updateActions.dismiss(), primary: true, focus: true }]}>
          {w('latestText', { v: APP_VERSION })}
        </MessageBox>
      )}
      {u.phase === 'error' && u.manual && (
        <MessageBox kind="error" title={w('latestTitle')} heading={w('errorHead')} onClose={() => updateActions.dismiss()}
          buttons={[{ label: w('ok'), onClick: () => updateActions.dismiss(), primary: true, focus: true }]}>
          {w('errorText', { m: u.message })}
        </MessageBox>
      )}
    </>
  );
}

/** Sign-in window when the server needs a newer app (KEU_APP_MIN_VERSION on the server). */
export function UpdateRequired({ info }: { info: UpdateInfo }) {
  const w = useUpdateText();
  const [done, setDone] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const start = async () => {
    setFailed(false);
    if (!info.signed || !(await canSelfUpdate())) { openSetup(info); return; }
    setDone(0);
    try {
      await downloadUpdate(info, setDone);
      await installUpdate();
    } catch {
      setDone(null);
      setFailed(true);
    }
  };
  return (
    <div className="login-form" style={{ width: 380, gap: 12 }}>
      <div className="row" style={{ gap: 12 }}>
        <span style={{ width: 46, height: 46, borderRadius: 12, background: '#e8f1fb', color: '#0b5cad', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <Icon name="download" size={24} />
        </span>
        <div>
          <h1 style={{ fontSize: 20 }}>{w('reqTitle')}</h1>
        </div>
      </div>
      <p style={{ margin: 0 }}>{w('reqText', { cur: APP_VERSION, v: info.version })}</p>
      <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px' }}>
        <div className="small" style={{ fontWeight: 600, marginBottom: 2 }}>{w('afterHead', { v: info.version })}</div>
        <Notes info={info} />
      </div>
      {done !== null ? (
        <div className="col" style={{ gap: 6 }}>
          <span className="small"><b>{w('downloading', { v: info.version })}</b></span>
          <Progress done={done} />
          <DownloadFacts info={info} done={done} />
        </div>
      ) : failed ? (
        <div role="alert" className="login-alert"><Icon name="alert" size={16} /><span>{w('failedText')}</span></div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>{w('reqNothing')}</p>
      )}
      {failed
        ? <Button variant="primary" size="lg" onClick={() => openSetup(info)}>{w('download')}</Button>
        : <Button variant="primary" size="lg" busy={done !== null} onClick={() => void start()}>{w('updateNow')}</Button>}
    </div>
  );
}

/** The sign-in window asks once whether this version is still accepted. */
export function useRequiredUpdate(): UpdateInfo | null {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  useEffect(() => {
    let live = true;
    fetchUpdate().then((i) => { if (live && i?.required) setInfo(i); }).catch(() => { /* offline: the sign-in itself says so */ });
    return () => { live = false; };
  }, []);
  return info;
}
