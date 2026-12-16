import { useSyncExternalStore, useState } from 'react';
import { useI18n } from './i18n';
import { Button } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Dialog, MessageBox } from '../ui/popups';
import { APP_VERSION } from '../version';

/**
 * App updates (MOCKUP, 2026-12-16): the screens only. The real checks come
 * from tauri-plugin-updater and keu-api GET /app/update/... once Khalat
 * approves the plan. For screenshots the state is read from
 * localStorage "keu.mockUpdate".
 */
export type UpdateInfo = {
  version: string;
  date: string;
  /** MB */
  size: number;
  notes: { ku: string[]; en: string[] };
};
export type UpdateState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'latest' }
  | { phase: 'downloading'; info: UpdateInfo; done: number }
  | { phase: 'ready'; info: UpdateInfo; later?: boolean }
  | { phase: 'error'; message: string };

const SAMPLE: UpdateInfo = {
  version: '0.3.0',
  date: '2026-12-20',
  size: 9.4,
  notes: {
    ku: [
      'بەرنامەکە خۆکارانە نوێ دەبێتەوە؛ پێویست ناکات فایل بۆ کۆمپیوتەرەکان کۆپی بکرێت.',
      'گەڕانی پێشکەوتوو بۆ نووسینگەکان بە ژمارەی ئەندامی و پسپۆڕی.',
      'ڕاپۆرتی پارەدانەکان بە پێی لق و ساڵ.',
      'چاککردنی چەند کێشەیەک لە پەنجەرەی بەڵگەنامەکان.',
    ],
    en: [
      'The app now updates itself; no more copying files to each computer.',
      'Advanced bureau search by member KEU number and field.',
      'Payments report by branch and year.',
      'Several fixes in the Documents window.',
    ],
  },
};

function readMock(): UpdateState {
  try {
    const raw = localStorage.getItem('keu.mockUpdate');
    if (!raw) return { phase: 'idle' };
    const m = JSON.parse(raw) as { phase: UpdateState['phase']; done?: number; later?: boolean };
    if (m.phase === 'ready') return { phase: 'ready', info: SAMPLE, later: m.later };
    if (m.phase === 'downloading') return { phase: 'downloading', info: SAMPLE, done: m.done ?? 0.62 };
    if (m.phase === 'latest' || m.phase === 'checking') return { phase: m.phase };
    return { phase: 'idle' };
  } catch {
    return { phase: 'idle' };
  }
}

let state: UpdateState = readMock();
const listeners = new Set<() => void>();
function set(next: UpdateState) { state = next; listeners.forEach((l) => l()); }
export function useUpdate() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}
export const updateActions = {
  later() { if (state.phase === 'ready') set({ ...state, later: true }); },
  check() { set({ phase: 'checking' }); window.setTimeout(() => set(readMock().phase === 'idle' ? { phase: 'latest' } : readMock()), 900); },
  dismiss() { if (state.phase === 'latest' || state.phase === 'error' || state.phase === 'checking') set({ phase: 'idle' }); },
};

const U = {
  barReady: ['وەشانی نوێی KEU ({v}) ئامادەیە. بۆ دامەزراندنی، بەرنامەکە دووبارە بکەرەوە.', 'KEU {v} is ready. Restart the app to install it; it takes about a minute.'],
  whatsNew: ['چی نوێیە', "What's new"],
  restartNow: ['ئێستا نوێی بکەرەوە', 'Restart now'],
  later: ['دواتر', 'Later'],
  laterHint: ['کاتێک KEU دادەخەیت خۆکارانە دادەمەزرێت.', 'It installs by itself the next time KEU is closed.'],
  statusReady: ['نوێکردنەوە ئامادەیە', 'Update ready'],
  newTitle: ['وەشانی نوێی KEU', 'New version of KEU'],
  newHead: ['وەشانی {v} ئامادەیە', 'Version {v} is ready'],
  afterTitle: ['KEU نوێ کرایەوە', 'KEU was updated'],
  afterHead: ['چی نوێیە لە وەشانی {v}', "What's new in version {v}"],
  youHave: ['وەشانی ئێستا: {cur}', 'You have: {cur}'],
  released: ['بڵاوکرایەوە: {date}', 'Released: {date}'],
  ok: ['باشە', 'OK'],
  closeNote: ['KEU دادەخرێت، نوێکردنەوەکە دادەمەزرێت و خۆکارانە دەکرێتەوە. کارە پاشەکەوتکراوەکانت لە دەست نادەیت.', 'KEU closes, installs the update and opens again by itself. Saved work is not affected.'],
  unsavedHead: ['هەندێک فۆڕم گۆڕانکاریی پاشەکەوتنەکراویان تێدایە', 'Some forms have unsaved changes'],
  unsavedText: ['پێش نوێکردنەوە پاشەکەوتیان بکە، یان نوێکردنەوەکە بۆ دواتر جێبهێڵە.', 'Save them before updating, or update later.'],
  unsavedList: ['فۆڕمە کراوەکان: {list}', 'Open forms: {list}'],
  updateAnyway: ['نوێکردنەوە بەبێ پاشەکەوت', 'Update without saving'],
  backToWork: ['گەڕانەوە بۆ کار', 'Back to work'],
  downloading: ['داگرتنی وەشانی {v}', 'Downloading version {v}'],
  downloadOf: ['{a} لە {b} MB', '{a} of {b} MB'],
  downloadNote: ['دوای تەواوبوونی داگرتن KEU دادەخرێت و نوێکردنەوەکە دادەمەزرێت. کۆمپیوتەرەکە مەکوژێنەرەوە.', 'When the download ends, KEU closes and installs the update. Do not turn off the computer.'],
  cancel: ['هەڵوەشاندنەوە', 'Cancel'],
  checkUpdates: ['پشکنینی نوێکردنەوە', 'Check for updates'],
  checking: ['پشکنین...', 'Checking...'],
  latestTitle: ['نوێکردنەوە', 'Updates'],
  latestHead: ['نوێترین وەشانت هەیە', 'You have the latest version'],
  latestText: ['KEU {v} نوێترین وەشانە. بەرنامەکە هەموو ٤ کاتژمێرێک خۆکارانە دەپشکنێت.', 'KEU {v} is the newest version. The app also checks by itself every 4 hours.'],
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

/** Blue bar under the ribbon once an update has been downloaded. */
export function UpdateBar({ onWhatsNew, onRestart }: { onWhatsNew: () => void; onRestart: () => void }) {
  const u = useUpdate();
  const w = useUpdateText();
  if (u.phase !== 'ready' || u.later) return null;
  return (
    <div role="status" className="row small" style={{ gap: 8, padding: '5px 14px', background: '#e8f1fb', color: '#0b4a8b', borderBottom: '1px solid #c7dcf3' }}>
      <Icon name="download" size={15} />
      <span className="grow">{w('barReady', { v: u.info.version })}</span>
      <Button size="sm" onClick={onWhatsNew}>{w('whatsNew')}</Button>
      <Button size="sm" variant="primary" onClick={onRestart}>{w('restartNow')}</Button>
      <Button size="sm" onClick={() => updateActions.later()} title={w('laterHint')}>{w('later')}</Button>
    </div>
  );
}

/** Status bar: a small green "Update ready" that opens What's new. */
export function UpdateStatus({ onClick }: { onClick: () => void }) {
  const u = useUpdate();
  const w = useUpdateText();
  if (u.phase !== 'ready') return null;
  return (
    <button type="button" className="row small" onClick={onClick} style={{ gap: 4, border: 'none', background: 'none', cursor: 'pointer', color: '#1f7a3a', fontWeight: 600 }}>
      <Icon name="download" size={13} />{w('statusReady')}
    </button>
  );
}

function Notes({ info }: { info: UpdateInfo }) {
  const { lang } = useI18n();
  return (
    <ul style={{ margin: '4px 0 0', paddingInlineStart: 20, display: 'grid', gap: 6, lineHeight: 1.55 }}>
      {info.notes[lang === 'ku' ? 'ku' : 'en'].map((n) => <li key={n}>{n}</li>)}
    </ul>
  );
}

/** What's new: before installing (Restart now / Later) or once after the update (OK). */
export function WhatsNewDialog({ info, after, onRestart, onClose }: { info: UpdateInfo; after?: boolean; onRestart?: () => void; onClose: () => void }) {
  const w = useUpdateText();
  return (
    <Dialog title={after ? w('afterTitle') : w('newTitle')} icon={after ? 'check' : 'download'} iconTone={after ? 'green' : 'blue'} width={500} onClose={onClose}
      footer={after
        ? <Button variant="primary" onClick={onClose} data-autofocus="">{w('ok')}</Button>
        : <><Button onClick={() => { updateActions.later(); onClose(); }}>{w('later')}</Button><Button variant="primary" onClick={onRestart}>{w('restartNow')}</Button></>}>
      <div className="col" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 12 }}>
          <span style={{ width: 44, height: 44, borderRadius: 11, background: after ? '#e7f4ec' : '#e8f1fb', color: after ? '#1f7a3a' : '#0b5cad', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Icon name={after ? 'check' : 'download'} size={22} />
          </span>
          <div className="col" style={{ gap: 2 }}>
            <b style={{ fontSize: 15 }}>{after ? w('afterHead', { v: info.version }) : w('newHead', { v: info.version })}</b>
            <span className="muted small">
              {w('released', { date: info.date })}{!after && <> · {w('youHave', { cur: APP_VERSION })} · <bdi className="ltr">{info.size} MB</bdi></>}
            </span>
          </div>
        </div>
        <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px', background: 'var(--bg-2, #fafbfc)' }}>
          <div className="small" style={{ fontWeight: 600, marginBottom: 2 }}>{w('whatsNew')}</div>
          <Notes info={info} />
        </div>
        {!after && <div className="row muted small" style={{ gap: 6, alignItems: 'flex-start' }}><Icon name="info" size={14} />{w('closeNote')}</div>}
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
      <div style={{ width: `${Math.round(done * 100)}%`, height: '100%', background: '#0b5cad', borderRadius: 4 }} />
    </div>
  );
}

/** Downloading (Check for updates / required update): progress, then KEU closes and installs. */
export function DownloadDialog({ onClose }: { onClose: () => void }) {
  const u = useUpdate();
  const w = useUpdateText();
  const { number } = useI18n();
  if (u.phase !== 'downloading') return null;
  const got = Math.round(u.info.size * u.done * 10) / 10;
  return (
    <Dialog title={w('newTitle')} icon="download" width={440} onClose={onClose} closeOnOverlay={false}
      footer={<Button onClick={onClose}>{w('cancel')}</Button>}>
      <div className="col" style={{ gap: 10 }}>
        <b>{w('downloading', { v: u.info.version })}</b>
        <Progress done={u.done} />
        <div className="row small muted"><span className="grow">{number(Math.round(u.done * 100))}%</span><bdi>{w('downloadOf', { a: number(got), b: number(u.info.size) })}</bdi></div>
        <div className="row muted small" style={{ gap: 6, alignItems: 'flex-start' }}><Icon name="info" size={14} />{w('downloadNote')}</div>
      </div>
    </Dialog>
  );
}

/** About window: the version and Check for updates. */
export function AboutUpdate() {
  const u = useUpdate();
  const w = useUpdateText();
  return (
    <>
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <span className="grow">{w('version')}: <b className="ltr">{APP_VERSION}</b></span>
        <Button size="sm" icon="refresh" busy={u.phase === 'checking'} onClick={() => updateActions.check()}>{u.phase === 'checking' ? w('checking') : w('checkUpdates')}</Button>
      </div>
      {u.phase === 'latest' && (
        <MessageBox kind="info" title={w('latestTitle')} heading={w('latestHead')} onClose={() => updateActions.dismiss()}
          buttons={[{ label: w('ok'), onClick: () => updateActions.dismiss(), primary: true, focus: true }]}>
          {w('latestText', { v: APP_VERSION })}
        </MessageBox>
      )}
    </>
  );
}

/** Sign-in window when the server needs a newer app (KEU_APP_MIN_VERSION). */
export function UpdateRequired({ info = SAMPLE }: { info?: UpdateInfo }) {
  const w = useUpdateText();
  const { number } = useI18n();
  const [busy, setBusy] = useState(() => readMock().phase === 'downloading');
  const done = 0.38;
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
      {busy ? (
        <div className="col" style={{ gap: 6 }}>
          <span className="small"><b>{w('downloading', { v: info.version })}</b></span>
          <Progress done={done} />
          <div className="row small muted"><span className="grow">{number(Math.round(done * 100))}%</span><bdi>{w('downloadOf', { a: number(Math.round(info.size * done * 10) / 10), b: number(info.size) })}</bdi></div>
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>{w('reqNothing')}</p>
      )}
      <Button variant="primary" size="lg" busy={busy} onClick={() => setBusy(true)}>{w('updateNow')}</Button>
    </div>
  );
}

/** For screenshots: whether the sign-in window shows the required update. */
export function mockRequired(): boolean {
  try { return JSON.parse(localStorage.getItem('keu.mockUpdate') ?? '{}').required === true; } catch { return false; }
}
export function mockAfter(): boolean {
  try { return JSON.parse(localStorage.getItem('keu.mockUpdate') ?? '{}').after === true; } catch { return false; }
}
export function mockUnsaved(): boolean {
  try { return JSON.parse(localStorage.getItem('keu.mockUpdate') ?? '{}').unsaved === true; } catch { return false; }
}
export function mockWhatsNew(): boolean {
  try { return JSON.parse(localStorage.getItem('keu.mockUpdate') ?? '{}').whatsnew === true; } catch { return false; }
}
export function mockAbout(): boolean {
  try { return JSON.parse(localStorage.getItem('keu.mockUpdate') ?? '{}').about === true; } catch { return false; }
}
export { SAMPLE as SAMPLE_UPDATE };
