import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api, type Single } from './api';
import { setDeviceToken, useDeviceInfo } from './device';
import { useAuth } from './auth';
import { useNavigate } from 'react-router';
import { useI18n } from './i18n';
import { Button, Spinner } from '../ui/controls';
import { Icon } from '../ui/Icon';

/**
 * The union's software license, checked by the KEU API against HostKurd's
 * WHMCS (never by this app). GET /license needs no sign-in, so the sign-in
 * window can say why the app is stopped. Any other request answers 402 while
 * the license is not active.
 */
export type LicenseStatus = 'active' | 'expired' | 'suspended' | 'invalid' | 'unchecked' | 'missing';
export type License = {
  /** False when licensing is not set up on this server (development, tests): the app simply works. */
  enabled: boolean;
  status: LicenseStatus;
  /** False once the license stopped the app: expired, suspended, invalid, or not checked for longer than the grace days. */
  usable: boolean;
  registered_to: string | null;
  product: string | null;
  /** Last 4 characters only, e.g. "KEU-••••-8F2A". */
  key: string;
  next_due_date: string | null;
  days_left: number | null;
  /** The address the license is bound to. */
  domain: string;
  last_checked_at: string | null;
  /** True when WHMCS could not be reached and the last good answer is used. */
  offline: boolean;
  /** Until when the last good answer is trusted (offline only). */
  grace_until: string | null;
  /** WHMCS's own words for the last refusal, if any. */
  message?: string | null;
  support: { name: string; phone: string | null; email: string | null; url: string | null };
  /** Activated computers, and the most the license allows (null = no limit). */
  computers?: { used: number; max: number | null; /** Computers that asked an admin to activate them. */ pending?: number };
  /** This computer: active = activated; missing = not activated (never, or removed or refused); pending = asked a Super Admin; blocked = a Super Admin blocked it. */
  device?: { status: 'active' | 'missing' | 'pending' | 'blocked'; name: string | null; blocked_reason?: string | null; requested_at?: string | null };
};

/** Days before the due date when everybody sees a warning bar. */
export const WARN_DAYS = 14;

export function useLicense(enabled = true) {
  return useQuery({
    queryKey: ['license'],
    queryFn: () => api.get<Single<License>>('/license').then((r) => r.data),
    staleTime: 60 * 60 * 1000,
    refetchInterval: 60 * 60 * 1000,
    enabled,
  });
}

const W = {
  stoppedTitle: ['بەرنامەکە ڕاگیراوە', 'The app is stopped'],
  expired: ['مۆڵەتی بەکارهێنانی بەرنامەکە بەسەرچووە.', 'The software license has expired.'],
  suspended: ['مۆڵەتی بەرنامەکە ڕاگیراوە.', 'The software license is suspended.'],
  invalid: ['مۆڵەتی بەرنامەکە دروست نییە یان بۆ ئەم ڕاژەکارە نییە.', 'The software license is not valid for this server.'],
  unchecked: ['ماوەیەکی زۆرە مۆڵەتەکە نەپشکنراوە، چونکە ڕاژەکار ناگاتە HostKurd.', 'The license could not be checked for too long: the server cannot reach HostKurd.'],
  nothingLost: ['هیچ زانیارییەک نەسڕاوەتەوە. دوای نوێکردنەوەی مۆڵەت هەموو شتێک وەک خۆی دەگەڕێتەوە.', 'No data is lost. Everything comes back as it was once the license is renewed.'],
  renew: ['بۆ نوێکردنەوە پەیوەندی بکە بە:', 'To renew, contact:'],
  checkAgain: ['دووبارە پشکنین', 'Check again'],
  registeredTo: ['بۆ', 'Licensed to'],
  key: ['کلیلی مۆڵەت', 'License key'],
  dueDate: ['بەرواری نوێکردنەوە', 'Renewal date'],
  server: ['ڕاژەکار', 'Server'],
  lastChecked: ['دوایین پشکنین', 'Last checked'],
  missing: ['هێشتا مۆڵەتی بەرنامە نەنووسراوە.', 'No license key has been entered yet.'],
  activateTitle: ['چالاککردنی سیستەمی KEU', 'Activate KEU System'],
  activateHint: ['کلیلی مۆڵەتەکە بنووسە کە لە HostKurd وەرتگرتووە. لەسەر ڕاژەکار پاشەکەوت دەکرێت.', 'Type the license key you received from HostKurd. It is kept on the server.'],
  pcTitle: ['چالاککردنی ئەم کۆمپیوتەرە', 'Activate this computer'],
  pcHint: ['هەر کۆمپیوتەرێک یەکجار چالاک دەکرێت. ئەو کۆدە یەکجارییە بنووسە کە بەڕێوەبەری باڵا پێی داویت، یان داوا لە بەڕێوەبەر بکە ڕەزامەندی بدات.', 'Each computer is activated once. Type the one-time code a Super Admin gave you, or ask a Super Admin to approve this computer.'],
  pcFirst: ['ئەمە یەکەم کۆمپیوتەرە. کلیلی مۆڵەتەکە بنووسە کە لە HostKurd وەرتگرتووە؛ لەسەر ڕاژەکار پاشەکەوت دەکرێت. کۆمپیوتەرەکانی تر بە کۆدی یەکجاری چالاک دەکرێن.', 'This is the first computer. Type the license key you received from HostKurd; it is kept on the server. Other computers are activated with one-time codes.'],
  pcCode: ['کۆدی یەکجاری', 'One-time code'],
  pcCodeBad: ['ئەم کۆدە هەڵەیە، بەکارهاتووە یان بەسەرچووە. کۆدێکی نوێ لە بەڕێوەبەری باڵا وەربگرە.', 'This code is wrong, already used or expired. Ask a Super Admin for a new one.'],
  pcThis: ['ئەم کۆمپیوتەرە', 'This computer'],
  pcName: ['ناوی کۆمپیوتەر', 'Computer name'],
  pcUser: ['بەکارهێنەری ویندۆز', 'Windows user'],
  pcOs: ['ویندۆز', 'Windows'],
  pcApp: ['وەشانی بەرنامە', 'App version'],
  pcRecorded: ['ئەم زانیارییانە و ناونیشانی IP لە بەشی بەڕێوەبردن > کۆمپیوتەرەکان تۆمار دەکرێن.', 'These details and the IP address are recorded in Admin > Computers.'],
  pcUsed: ['{used} لە {max} کۆمپیوتەر بەکاردێن', '{used} of {max} computers in use'],
  pcUsedNoMax: ['{used} کۆمپیوتەر بەکاردێن', '{used} computers in use'],
  pcLimit: ['هەموو {max} کۆمپیوتەری مۆڵەتەکە بەکاردێن. بەڕێوەبەری باڵا دەتوانێت کۆمپیوتەرێکی کۆن لە بەڕێوەبردن > کۆمپیوتەرەکان لاببات، یان ژمارەکە لە HostKurd زیاد بکرێت.', 'All {max} computers of the license are in use. A Super Admin can remove an old computer in Admin > Computers, or HostKurd can raise the number.'],
  pcActivated: ['ئەم کۆمپیوتەرە چالاک کرا', 'This computer is activated'],
  pcBlockedTitle: ['ئەم کۆمپیوتەرە ڕاگیراوە', 'This computer is blocked'],
  pcBlockedText: ['بەڕێوەبەری باڵا ئەم کۆمپیوتەرەی لە بەکارهێنانی بەرنامەکە ڕاگرتووە. بۆ زانیاری پەیوەندی بە بەڕێوەبەری سیستەمەوە بکە.', 'A Super Admin has blocked this computer from using the app. Ask your system administrator.'],
  pcReason: ['هۆکار', 'Reason'],
  pcAsk: ['داواکردن لە بەڕێوەبەر', 'Ask an admin to activate'],
  pcWaitingBar: ['{n} کۆمپیوتەر چاوەڕێی ڕەزامەندین بۆ بەکارهێنانی بەرنامەکە.', 'Computers waiting for approval to use the app: {n}'],
  pcOpen: ['کردنەوە', 'Open'],
  pcOr: ['یان', 'or'],
  pcPendingTitle: ['چاوەڕێی ڕەزامەندی', 'Waiting for approval'],
  pcPendingText: ['داواکارییەکە نێردرا. بەڕێوەبەری باڵا دەتوانێت لە بەڕێوەبردن > کۆمپیوتەرەکان ڕەزامەندی بدات. دوای ڕەزامەندی، پەنجەرەی چوونەژوورەوە خۆکارانە دەکرێتەوە.', 'The request was sent. A Super Admin can approve it in Admin > Computers. Once approved, the sign-in window opens by itself.'],
  pcSentAt: ['نێردرا لە', 'Sent at'],
  pcCancel: ['هەڵوەشاندنەوەی داواکاری', 'Cancel request'],
  pcRejectedTitle: ['داواکارییەکە ڕەتکرایەوە', 'The request was refused'],
  pcRejectedText: ['بەڕێوەبەری باڵا داواکاریی ئەم کۆمپیوتەرەی ڕەتکردەوە. دەتوانیت کۆدێکی یەکجاری بنووسیت یان داواکارییەکی نوێ بنێریت.', 'A Super Admin refused the request for this computer. You can type a one-time code or send a new request.'],
  activate: ['چالاککردن', 'Activate'],
  aboutTitle: ['مۆڵەتی بەرنامە', 'Software license'],
  product: ['بەرهەم', 'Product'],
  state: ['دۆخ', 'Status'],
  daysLeft: ['{days} ڕۆژی ماوە', '{days} days left'],
  computers: ['کۆمپیوتەرەکان', 'Computers'],
  st_active: ['چالاک', 'Active'],
  st_offline: ['چالاک (پشکنین نەکراوە تا {date})', 'Active (not checked, works until {date})'],
  st_stopped: ['ڕاگیراو', 'Stopped'],
  newKey: ['نووسینی کلیلی نوێ', 'Enter a new key'],
  changeKey: ['گۆڕینی کلیل', 'Change key'],
  keyPlaceholder: ['KEU-xxxx-xxxx-xxxx', 'KEU-xxxx-xxxx-xxxx'],
  keyBad: ['ئەم کلیلە دروست نییە یان بۆ ئەم ڕاژەکارە نییە.', 'This key is not valid for this server.'],
  activated: ['بەرنامەکە چالاک کرا', 'The app is activated'],
  back: ['گەڕانەوە', 'Back'],
  warn: ['مۆڵەتی بەرنامەکە لە {date} بەسەردەچێت ({days} ڕۆژی ماوە). بۆ نوێکردنەوە پەیوەندی بکە بە HostKurd.', 'The software license expires on {date} ({days} days left). Contact HostKurd to renew it.'],
  warnOffline: ['ڕاژەکار ناتوانێت مۆڵەتەکە بپشکنێت. بەرنامەکە تا {date} کار دەکات؛ پەیوەندی بکە بە HostKurd.', 'The server cannot check the license. The app keeps working until {date}; contact HostKurd.'],
} as const;
type WKey = keyof typeof W;

export function useLicenseText() {
  const { lang } = useI18n();
  return (key: WKey, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce<string>((s, [k, v]) => s.replace(`{${k}}`, String(v)), W[key][lang === 'ku' ? 0 : 1]);
}

/** The thin bar under the ribbon: license ends soon, or the server cannot reach WHMCS. */
export function LicenseBar() {
  const l = useLicense().data;
  const w = useLicenseText();
  const { number } = useI18n();
  const { can } = useAuth();
  const navigate = useNavigate();
  if (!l || !l.enabled || !l.usable) return null;
  const waiting = l.computers?.pending ?? 0;
  if (waiting > 0 && can('license.manage')) {
    return (
      <div role="status" className="row small" style={{ gap: 8, padding: '5px 14px', background: '#fff4e5', color: '#93370d', borderBottom: '1px solid #f8dcb6' }}>
        <Icon name="monitor" size={15} />
        <span className="grow">{w('pcWaitingBar', { n: number(waiting) })}</span>
        <Button size="sm" onClick={() => navigate('/admin/computers')}>{w('pcOpen')}</Button>
      </div>
    );
  }
  const soon = l.days_left !== null && l.days_left <= WARN_DAYS;
  if (!soon && !l.offline) return null;
  const red = (l.days_left ?? 99) <= 3;
  return (
    <div role="status" className="row small" style={{ gap: 8, padding: '6px 14px', background: red ? '#fdeceb' : '#fff4e5', color: red ? '#b42318' : '#93370d', borderBottom: '1px solid ' + (red ? '#f6c9c4' : '#f8dcb6') }}>
      <Icon name="alert" size={15} />
      <span className="grow">{l.offline && !soon
        ? w('warnOffline', { date: l.grace_until ?? '' })
        : w('warn', { date: l.next_due_date ?? '', days: number(l.days_left ?? 0) })}</span>
    </div>
  );
}

/** What the sign-in window shows instead of the form while the license stops the app. */
export function LicenseStopped({ license, onCheck, checking }: { license: License; onCheck: () => void; checking: boolean }) {
  const w = useLicenseText();
  const [entering, setEntering] = useState(false);
  if (license.status === 'missing' || entering) return <LicenseActivate first={license.status === 'missing'} onBack={entering ? () => setEntering(false) : undefined} onDone={onCheck} />;
  const reason: WKey = license.status === 'active' ? 'unchecked' : license.status;
  const facts: [string, string | null][] = [
    [w('registeredTo'), license.registered_to],
    [w('key'), license.key],
    [w('dueDate'), license.next_due_date],
    [w('server'), license.domain],
    [w('lastChecked'), license.last_checked_at?.slice(0, 16).replace('T', ' ') ?? null],
  ];
  return (
    <div className="login-form" style={{ width: 380, gap: 12 }}>
      <div className="row" style={{ gap: 12 }}>
        <span style={{ width: 46, height: 46, borderRadius: 12, background: '#fdeceb', color: '#b42318', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <Icon name="lock" size={24} />
        </span>
        <div>
          <h1 style={{ fontSize: 20 }}>{w('stoppedTitle')}</h1>
          <p style={{ margin: 0, color: '#b42318', fontWeight: 600 }}>{w(reason)}</p>
        </div>
      </div>
      <p className="muted" style={{ margin: 0 }}>{w('nothingLost')}</p>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '120px minmax(0, 1fr)', gap: '7px 10px', fontSize: 12.5, padding: 12, border: '1px solid var(--line)', borderRadius: 8 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0 }} dir="auto">{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <div style={{ fontSize: 12.5 }}>
        <div className="muted">{w('renew')}</div>
        <div style={{ fontWeight: 600, marginTop: 4 }}>{license.support.name}</div>
        <div className="row ltr" style={{ gap: 14, marginTop: 2, flexWrap: 'wrap' }}>
          {license.support.phone && <span className="row" style={{ gap: 5 }}><Icon name="phone" size={13} />{license.support.phone}</span>}
          {license.support.email && <span className="row" style={{ gap: 5 }}><Icon name="mail" size={13} />{license.support.email}</span>}
        </div>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <Button size="lg" icon="key" onClick={() => setEntering(true)}>{w('newKey')}</Button>
        <Button variant="primary" size="lg" icon="refresh" busy={checking} onClick={onCheck} className="grow">{w('checkAgain')}</Button>
      </div>
    </div>
  );
}

/** The license key box: first start of a new server, or a renewed key while the app is stopped. */
export function LicenseActivate({ first, onBack, onDone, value = '', inDialog, change }: { first: boolean; onBack?: () => void; onDone: () => void; value?: string; inDialog?: boolean; /** Signed-in Super Admin changing a working key (PUT /license/key). */ change?: boolean }) {
  const w = useLicenseText();
  const [key, setKey] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (change) await api.put('/license/key', { license_key: key.trim() });
      else await api.post('/license/activate', { license_key: key.trim() });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? (err.status === 422 ? err.field('license_key') ?? w('keyBad') : err.message) : w('keyBad'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="login-form" style={{ width: inDialog ? '100%' : 380 }} onSubmit={submit}>
      {!inDialog && <div className="row" style={{ gap: 12 }}>
        <span style={{ width: 46, height: 46, borderRadius: 12, background: '#e7f0fb', color: '#0b5cad', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <Icon name="key" size={24} />
        </span>
        <div>
          <h1 style={{ fontSize: 20 }}>{w('activateTitle')}</h1>
          {first && <p className="muted" style={{ margin: 0 }}>{w('missing')}</p>}
        </div>
      </div>}
      <p className="muted" style={{ margin: 0 }}>{w('activateHint')}</p>
      <span className="login-input">
        <Icon name="key" size={16} />
        <input className="input" dir="ltr" spellCheck={false} autoFocus value={key} placeholder={w('keyPlaceholder')} aria-label={w('key')}
          style={{ fontFamily: 'Consolas, monospace', letterSpacing: 0.5 }} onChange={(e) => setKey(e.target.value)} />
      </span>
      {error && <div role="alert" className="login-alert"><Icon name="alert" size={16} /><span>{error}</span></div>}
      <div className="row" style={{ gap: 8 }}>
        {onBack && <Button size="lg" onClick={onBack}>{w('back')}</Button>}
        <Button type="submit" variant="primary" size="lg" icon="check" busy={busy} disabled={key.trim().length < 8} className="grow">{w('activate')}</Button>
      </div>
    </form>
  );
}

/**
 * "Activate this computer" (POST /license/devices). The very first computer
 * types the license key from HostKurd; every other one types a one-time code
 * made by a Super Admin in Admin > Computers, or asks to be approved.
 */
export function ComputerActivate({ license, onDone, error: forced }: { license: License; onDone: () => void; error?: string }) {
  const w = useLicenseText();
  const { number } = useI18n();
  const device = useDeviceInfo().data;
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(forced ?? '');
  useEffect(() => setError(forced ?? ''), [forced]);
  const first = license.status === 'missing';
  const used = license.computers?.used ?? 0;
  const max = license.computers?.max ?? null;
  // The license key only on the first computer (also after an update, when the server has a key but no computers yet).
  const withKey = first || used === 0;
  const field = withKey ? 'license_key' : 'code';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device) return;
    setBusy(true);
    setError('');
    try {
      const r = await api.post<Single<{ token: string }>>('/license/devices', { [field]: value.trim(), ...device });
      await setDeviceToken(r.data.token);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? (err.status === 422 ? err.field(field) ?? err.field('code') ?? err.field('license_key') ?? w(withKey ? 'keyBad' : 'pcCodeBad') : err.message) : String(err));
    } finally {
      setBusy(false);
    }
  };
  const [asking, setAsking] = useState(false);
  const ask = async () => {
    if (!device) return;
    setAsking(true);
    setError('');
    try {
      const r = await api.post<Single<{ token: string }>>('/license/devices/request', device);
      await setDeviceToken(r.data.token);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setAsking(false);
    }
  };
  // XXXX-XXXX as it is typed.
  const typeCode = (raw: string) => {
    const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    setValue(clean.length > 4 ? clean.slice(0, 4) + '-' + clean.slice(4) : clean);
  };
  const facts: [string, string][] = device ? [[w('pcName'), device.name], [w('pcUser'), device.user], [w('pcOs'), device.os], [w('pcApp'), device.app_version]] : [];
  const ready = withKey ? value.trim().length >= 8 : value.replace('-', '').length === 8;
  return (
    <form className="login-form" style={{ width: 400, gap: 10 }} onSubmit={submit}>
      <div className="row" style={{ gap: 12 }}>
        <span style={{ width: 46, height: 46, borderRadius: 12, background: '#e7f0fb', color: '#0b5cad', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <Icon name="monitor" size={24} />
        </span>
        <div>
          <h1 style={{ fontSize: 20 }}>{w('pcTitle')}</h1>
          <p className="muted" style={{ margin: 0 }}>{first ? w('missing') : max !== null ? w('pcUsed', { used: number(used), max: number(max) }) : w('pcUsedNoMax', { used: number(used) })}</p>
        </div>
      </div>
      <p className="muted" style={{ margin: 0 }}>{withKey ? w('pcFirst') : w('pcHint')}</p>
      <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px', fontSize: 12.5 }}>
        <div className="row" style={{ gap: 6, fontWeight: 600, marginBottom: 6 }}><Icon name="monitor" size={14} className="c-blue" />{w('pcThis')}</div>
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '120px minmax(0, 1fr)', gap: '3px 10px' }}>
          {facts.map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt className="muted">{k}</dt>
              <dd style={{ margin: 0 }} className="ltr" dir="ltr">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="muted small" style={{ marginTop: 8 }}>{w('pcRecorded')}</div>
      </div>
      <span className="login-input">
        <Icon name="key" size={16} />
        {withKey
          ? <input className="input" dir="ltr" spellCheck={false} autoFocus value={value} placeholder={w('keyPlaceholder')} aria-label={w('key')}
              style={{ fontFamily: 'Consolas, monospace', letterSpacing: 0.5 }} onChange={(e) => setValue(e.target.value)} />
          : <input className="input" dir="ltr" spellCheck={false} autoFocus value={value} placeholder="XXXX-XXXX" aria-label={w('pcCode')}
              style={{ fontFamily: 'Consolas, monospace', letterSpacing: 2, fontSize: 16 }} onChange={(e) => typeCode(e.target.value)} />}
      </span>
      {error && <div role="alert" className="login-alert"><Icon name="alert" size={16} /><span>{error}</span></div>}
      <Button type="submit" variant="primary" size="lg" icon="check" busy={busy} disabled={!ready || !device}>{w('activate')}</Button>
      {!withKey && (
        <>
          <div className="row muted small" style={{ gap: 10 }}><span className="grow" style={{ borderTop: '1px solid var(--line)' }} />{w('pcOr')}<span className="grow" style={{ borderTop: '1px solid var(--line)' }} /></div>
          <Button size="lg" icon="userplus" busy={asking} disabled={!device} onClick={() => void ask()}>{w('pcAsk')}</Button>
        </>
      )}
    </form>
  );
}

/** Sent "Ask an admin to activate": waits, and asks the server every few seconds. */
export function ComputerPending({ license, onCheck, onCancel }: { license: License; onCheck: () => void; onCancel: () => void }) {
  const w = useLicenseText();
  const device = useDeviceInfo().data;
  useEffect(() => {
    const timer = window.setInterval(onCheck, 5000);
    return () => window.clearInterval(timer);
  }, [onCheck]);
  return (
    <div className="login-form" style={{ width: 380, gap: 12 }}>
      <div className="row" style={{ gap: 12 }}>
        <span style={{ width: 46, height: 46, borderRadius: 12, background: '#fff4e5', color: '#b54708', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <Icon name="clock" size={24} />
        </span>
        <div>
          <h1 style={{ fontSize: 20 }}>{w('pcPendingTitle')}</h1>
          <p className="ltr muted" style={{ margin: 0 }}>{license.device?.name ?? device?.name}</p>
        </div>
      </div>
      <p style={{ margin: 0 }}>{w('pcPendingText')}</p>
      <div className="row muted small" style={{ gap: 8 }}><Spinner size={14} />{w('pcSentAt')} <span className="ltr">{license.device?.requested_at?.slice(0, 16).replace('T', ' ')}</span></div>
      <Button size="lg" icon="x" onClick={onCancel}>{w('pcCancel')}</Button>
    </div>
  );
}

/** A Super Admin blocked this computer in Admin > Computers. */
export function ComputerBlocked({ license, onCheck, checking }: { license: License; onCheck: () => void; checking: boolean }) {
  const w = useLicenseText();
  const device = useDeviceInfo().data;
  return (
    <div className="login-form" style={{ width: 380, gap: 12 }}>
      <div className="row" style={{ gap: 12 }}>
        <span style={{ width: 46, height: 46, borderRadius: 12, background: '#fdeceb', color: '#b42318', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <Icon name="monitor" size={24} />
        </span>
        <div>
          <h1 style={{ fontSize: 20 }}>{w('pcBlockedTitle')}</h1>
          <p className="ltr muted" style={{ margin: 0 }}>{license.device?.name ?? device?.name}</p>
        </div>
      </div>
      <p style={{ margin: 0 }}>{w('pcBlockedText')}</p>
      {license.device?.blocked_reason && (
        <div style={{ fontSize: 12.5, padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 8 }}>
          <span className="muted">{w('pcReason')}: </span>{license.device.blocked_reason}
        </div>
      )}
      <Button size="lg" icon="refresh" busy={checking} onClick={onCheck}>{w('checkAgain')}</Button>
    </div>
  );
}

export function LicenseSpinner() {
  return <div className="login-form" style={{ alignItems: 'center' }}><Spinner size={24} /></div>;
}

/** The License part of File > About: read only, for every staff user. */
export function AboutLicense() {
  const l = useLicense().data;
  const w = useLicenseText();
  const { number } = useI18n();
  const { can } = useAuth();
  if (!l || !l.enabled) return null;
  const used = l.computers?.used ?? 0;
  const max = l.computers?.max ?? null;
  const facts: [string, string | null][] = [
    [w('registeredTo'), l.registered_to],
    [w('product'), l.product],
    [w('state'), l.usable ? (l.offline ? w('st_offline', { date: l.grace_until ?? '' }) : w('st_active')) : w('st_stopped')],
    [w('dueDate'), l.next_due_date ? l.next_due_date + (l.days_left !== null ? ' · ' + w('daysLeft', { days: number(l.days_left) }) : '') : null],
    [w('computers'), max !== null ? w('pcUsed', { used: number(used), max: number(max) }) : w('pcUsedNoMax', { used: number(used) })],
    [w('pcThis'), l.device?.name ?? null],
    ...(can('license.view') ? [[w('key'), l.key] as [string, string]] : []),
  ];
  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line-2)' }}>
      <div className="row" style={{ gap: 6, fontWeight: 600, marginBottom: 8 }}><Icon name="key" size={14} className="c-blue" />{w('aboutTitle')}</div>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '120px minmax(0, 1fr)', gap: '6px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0 }}><bdi>{v || '—'}</bdi></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
