import { useState, type ReactNode } from 'react';
import { ApiError, api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { LicenseActivate, useLicense, useLicenseText, WARN_DAYS, type License } from '../../lib/license';
import { useAuth } from '../../lib/auth';
import { Ribbon, RibbonButton, RibbonGroup } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, Spinner } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { Pane } from '../../ui/layout';
import { Dialog, useToast } from '../../ui/popups';

const T = {
  title: ['مۆڵەتی بەرنامە', 'Software license'],
  active: ['چالاکە', 'Active'],
  expired: ['بەسەرچووە', 'Expired'],
  suspended: ['ڕاگیراوە', 'Suspended'],
  invalid: ['دروست نییە', 'Not valid'],
  unchecked: ['نەپشکنراوە', 'Not checked'],
  missing: ['نەنووسراوە', 'No key'],
  daysLeft: ['ڕۆژی ماوە', 'days left'],
  checkNow: ['پشکنین', 'Check now'],
  checked: ['مۆڵەتەکە پشکنرا', 'License checked'],
  offline: ['ڕاژەکار ئێستا ناگاتە HostKurd. دوایین وەڵامی دروست بەکاردێت تا {date}.', 'The server cannot reach HostKurd right now. The last good answer is used until {date}.'],
  how: ['چۆن کار دەکات', 'How it works'],
  how1: ['ڕاژەکاری KEU ڕۆژانە مۆڵەتەکە لە HostKurd دەپشکنێت. ئەم کۆمپیوتەرانە هیچ پەیوەندییەکیان بە HostKurd ـەوە نییە.', 'The KEU server checks the license with HostKurd once a day. Staff computers never contact HostKurd.'],
  how2: ['{days} ڕۆژ پێش بەسەرچوون، هەموو بەکارهێنەران ئاگادارکردنەوەیەک لە ژێر ڕیبۆنەکە دەبینن.', '{days} days before it ends, every user sees a warning under the ribbon.'],
  how3: ['کاتێک مۆڵەت بەسەردەچێت یان ڕادەگیرێت، بەرنامەکە بە تەواوی دەوەستێت. هیچ زانیارییەک ناسڕێتەوە.', 'When the license expires or is suspended, the app stops completely. No data is deleted.'],
  how4: ['ئەگەر ڕاژەکار نەگاتە HostKurd، بەرنامەکە ٧ ڕۆژ بە دوایین وەڵامی دروست کار دەکات.', 'If the server cannot reach HostKurd, the app keeps working for 7 days on the last good answer.'],
  product: ['بەرهەم', 'Product'],
  computers: ['کۆمپیوتەرەکان', 'Computers'],
  used: ['{used} لە {max}', '{used} of {max}'],
  how5: ['هەر کۆمپیوتەرێک یەکجار چالاک دەکرێت: یەکەمیان بە کلیلی مۆڵەت، ئەوانی تر بە کۆدی یەکجاری یان ڕەزامەندی. لیستەکە و کۆدەکان لە بەڕێوەبردن > کۆمپیوتەرەکان دان.', 'Each computer is activated once: the first with the license key, the others with a one-time code or an approval. The list and the codes are in Admin > Computers.'],
} as const;

export function LicenseView({ nav }: { nav: ReactNode }) {
  const { lang, number } = useI18n();
  const w = useLicenseText();
  const toast = useToast();
  const license = useLicense();
  const manage = useAuth().can('license.manage');
  const [checking, setChecking] = useState(false);
  const [changing, setChanging] = useState(false);
  const x = (k: keyof typeof T, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce<string>((s, [key, v]) => s.replace(`{${key}}`, String(v)), T[k][lang === 'ku' ? 0 : 1]);

  const check = async () => {
    setChecking(true);
    try {
      await api.post('/license/check');
      toast(x('checked'));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Error', 'bad');
    } finally {
      await license.refetch();
      setChecking(false);
    }
  };

  const l = license.data;
  return (
    <>
      <Ribbon>
        <RibbonGroup label={x('title')}>
          <RibbonButton icon="refresh" label={x('checkNow')} onClick={() => void check()} disabled={checking || !manage} />
          <RibbonButton icon="key" tone="amber" label={w('changeKey')} onClick={() => setChanging(true)} disabled={!manage} />
        </RibbonGroup>
      </Ribbon>
      <StatusText>{x('title')}{l ? ` · ${x(l.status)}` : ''}</StatusText>
      <Pane width={236}>{nav}</Pane>
      <div className="col grow" style={{ overflow: 'auto', background: 'var(--bg, #f4f6f9)' }}>
        {!l ? <div style={{ padding: 40 }}><Spinner /></div> : (
          <div className="col" style={{ gap: 14, padding: 20, maxWidth: 820 }}>
            <StatusCard l={l} label={x(l.status)} daysLeft={x('daysLeft')} checking={checking} onCheck={() => void check()} checkLabel={x('checkNow')} number={number} />
            {l.offline && (
              <div className="row small" style={{ gap: 8, padding: '10px 14px', background: '#fff4e5', color: '#93370d', border: '1px solid #f8dcb6', borderRadius: 8 }}>
                <Icon name="alert" size={16} />{x('offline', { date: l.grace_until ?? '' })}
              </div>
            )}
            <section className="card" style={{ padding: 0 }}>
              <dl style={{ margin: 0, padding: '14px 18px', display: 'grid', gridTemplateColumns: '170px minmax(0, 1fr)', gap: '10px 14px', fontSize: 13 }}>
                {([
                  [w('registeredTo'), l.registered_to],
                  [x('product'), l.product],
                  [w('key'), <span className="ltr" style={{ fontFamily: 'Consolas, monospace' }}>{l.key}</span>],
                  [w('dueDate'), <span className="ltr">{l.next_due_date ?? '—'}</span>],
                  [w('server'), <span className="ltr">{l.domain}</span>],
                  [w('lastChecked'), <span className="ltr">{l.last_checked_at?.slice(0, 16).replace('T', ' ') ?? '—'}</span>],
                  [x('computers'), l.computers && (l.computers.max !== null ? x('used', { used: number(l.computers.used), max: number(l.computers.max) }) : number(l.computers.used))],
                ] as [string, ReactNode][]).map(([k, v]) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <dt className="muted">{k}</dt>
                    <dd style={{ margin: 0 }}>{v || '—'}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="card" style={{ padding: '12px 18px' }}>
              <b className="row" style={{ gap: 8 }}><Icon name="info" size={16} className="c-blue" />{x('how')}</b>
              <ul style={{ margin: '8px 0 0', paddingInlineStart: 22, display: 'grid', gap: 6, fontSize: 12.5 }}>
                <li>{x('how1')}</li>
                <li>{x('how2', { days: number(WARN_DAYS) })}</li>
                <li>{x('how3')}</li>
                <li>{x('how4')}</li>
                <li>{x('how5')}</li>
              </ul>
              <div className="muted small" style={{ marginTop: 10 }}>{w('renew')} <b>{l.support.name}</b> <span className="ltr">{[l.support.phone, l.support.email].filter(Boolean).join(' · ')}</span></div>
            </section>
          </div>
        )}
      </div>
      {changing && (
        <Dialog title={w('changeKey')} icon="key" iconTone="amber" width={460} closeOnOverlay={false} onClose={() => setChanging(false)}>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <LicenseActivate inDialog change first={false} onBack={() => setChanging(false)} onDone={() => { setChanging(false); toast(w('activated')); void license.refetch(); }} />
          </div>
        </Dialog>
      )}
    </>
  );
}

function StatusCard({ l, label, daysLeft, checking, onCheck, checkLabel, number }: {
  l: License; label: string; daysLeft: string; checking: boolean; onCheck: () => void; checkLabel: string; number: (v: number) => string;
}) {
  const ok = l.usable && l.status === 'active';
  const soon = ok && l.days_left !== null && l.days_left <= WARN_DAYS;
  const tone = !ok ? ['#fdeceb', '#b42318'] : soon ? ['#fff4e5', '#b54708'] : ['#e6f4ea', '#1f7a3a'];
  const icon: IconName = !ok ? 'lock' : soon ? 'alert' : 'check';
  return (
    <section className="card row" style={{ gap: 16, padding: '18px 20px' }}>
      <span style={{ width: 56, height: 56, borderRadius: 14, background: tone[0], color: tone[1], display: 'grid', placeItems: 'center', flexShrink: 0 }}>
        <Icon name={icon} size={28} />
      </span>
      <div className="col grow" style={{ gap: 4 }}>
        <div className="row" style={{ gap: 8 }}>
          <b style={{ fontSize: 17 }}>{l.registered_to}</b>
          <Chip tone={!ok ? 'bad' : soon ? 'warn' : 'ok'}>{label}</Chip>
        </div>
        {l.days_left !== null && (
          <div style={{ color: tone[1], fontWeight: 600 }}>
            <span className="ltr">{l.next_due_date}</span> · {number(Math.max(0, l.days_left))} {daysLeft}
          </div>
        )}
      </div>
      <Button icon="refresh" busy={checking} onClick={onCheck}>{checkLabel}</Button>
    </section>
  );
}
