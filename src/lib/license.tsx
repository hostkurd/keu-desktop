import { useQuery } from '@tanstack/react-query';
import { api, type Single } from './api';
import { useI18n } from './i18n';
import { Button, Spinner } from '../ui/controls';
import { Icon } from '../ui/Icon';

/**
 * The union's software license, checked by the KEU API against HostKurd's
 * WHMCS (never by this app). GET /license needs no sign-in, so the sign-in
 * window can say why the app is stopped. Any other request answers 402 while
 * the license is not active.
 */
export type LicenseStatus = 'active' | 'expired' | 'suspended' | 'invalid' | 'unchecked';
export type License = {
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
  support: { name: string; phone: string | null; email: string | null; url: string | null };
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
  if (!l || !l.usable) return null;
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
      <Button variant="primary" size="lg" icon="refresh" busy={checking} onClick={onCheck}>{w('checkAgain')}</Button>
    </div>
  );
}

export function LicenseSpinner() {
  return <div className="login-form" style={{ alignItems: 'center' }}><Spinner size={24} /></div>;
}
