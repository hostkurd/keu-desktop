import { useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { copyText } from '../../lib/clipboard';
import { useI18n } from '../../lib/i18n';
import type { Engineer } from '../../lib/types';
import { Button, Spinner } from '../../ui/controls';
import { Dialog, MessageBox, useToast } from '../../ui/popups';
import { Icon, type IconName } from '../../ui/Icon';
import { QrSvg } from '../engineers/PersonalQr';
import { printPages } from '../reports/output';
import { PORTAL_URL, usePortalText } from './text';
import { SendDialog } from './PortalMessagesPage';
import { canUsePortal } from './nav';

/**
 * An engineer's portal account (portal.keu92.org), staff side: whether they
 * have activated it, a one-time activation code to give them (also how a
 * forgotten password is reset), and switching the account off or on.
 */

export type PortalAccount = {
  activated: boolean; active: boolean; last_seen_at: string | null;
  code_valid_until: string | null; staff_account: boolean;
};
type Issued = { code: string; expires_at: string; keu_id: number; account: PortalAccount };
type State = 'none' | 'waiting' | 'active' | 'off' | 'staff' | 'deceased';

const ymd = (d: string | null | undefined) => (d ? d.slice(0, 10).replace(/-/g, '/') : '');
const ymdhm = (d: string | null | undefined) => (d ? `${ymd(d)} ${d.slice(11, 16)}` : '');

export function usePortalAccount(id: number, enabled = true) {
  return useQuery({
    queryKey: ['engineer', id, 'portal'], enabled,
    queryFn: () => api.get<Single<PortalAccount>>(`/engineers/${id}/portal`).then((r) => r.data),
  });
}

function stateOf(a: PortalAccount | undefined, e: Engineer): State {
  if (e.deceased) return 'deceased';
  if (!a) return 'none';
  if (a.staff_account) return 'staff';
  if (a.activated) return a.active ? 'active' : 'off';
  return a.code_valid_until ? 'waiting' : 'none';
}

const LOOK: Record<State, { icon: IconName; tone: string }> = {
  none: { icon: 'globe', tone: 'mute' }, waiting: { icon: 'clock', tone: 'warn' }, active: { icon: 'check', tone: 'ok' },
  off: { icon: 'pause', tone: 'bad' }, staff: { icon: 'shield', tone: 'mute' }, deceased: { icon: 'x', tone: 'mute' },
};

function useStateText() {
  const w = usePortalText();
  return (s: State, a: PortalAccount | undefined): { title: string; sub: string } => {
    switch (s) {
      case 'waiting': return { title: w('ptWaiting'), sub: w('ptWaitingSub', { date: ymd(a?.code_valid_until) }) };
      case 'active': return { title: w('ptActive'), sub: a?.last_seen_at ? w('ptActiveSub', { date: ymdhm(a.last_seen_at) }) : w('ptNeverSeen') };
      case 'off': return { title: w('ptOff'), sub: w('ptOffSub') };
      case 'staff': return { title: w('ptStaff'), sub: w('ptStaffSub') };
      case 'deceased': return { title: w('ptNotActivated'), sub: w('ptDeceased') };
      default: return { title: w('ptNotActivated'), sub: w('ptNotActivatedSub') };
    }
  };
}

const SLIP_CSS = '@page { size: 105mm 148mm; margin: 0; } .pt-print { display: block !important; } .pq-page { box-shadow: none !important; }';

/** The A6 slip handed to the engineer: their number, the code, and the three steps. */
function Slip({ e, code, until }: { e: Engineer; code: string | null; until: string | null }) {
  return (
    <div className="pq-page pq-a6 pt-slip" dir="rtl">
      <div className="pq-slip-head"><img src="/logo.svg" alt="" /><div className="col"><b>یەکێتی ئەندازیارانی کوردستان</b><span dir="ltr">Kurdistan Engineers Union</span></div></div>
      <div className="pt-slip-title">چالاککردنی پۆرتاڵی ئەندازیاران<span dir="ltr">Engineers portal activation</span></div>
      <div className="pt-slip-who">
        <b>{e.full_name}</b>
        <span>ژمارەی ئەندامێتی · <span dir="ltr">KEU no.</span> <b dir="ltr">{e.keu_id}</b></span>
      </div>
      <div className="pt-slip-code">
        <span>کۆدی چالاککردن · <span dir="ltr">Activation code</span></span>
        <b dir="ltr" className={code ? '' : 'blank'}>{code ?? '••••-••••'}</b>
        {until && <em>تا <span dir="ltr">{ymd(until)}</span> کار دەکات · <span dir="ltr">valid until {ymd(until)}</span></em>}
      </div>
      <div className="pt-slip-steps">
        <ol>
          <li><span dir="ltr">portal.keu92.org</span> بکەرەوە و «چالاککردنی هەژمار» هەڵبژێرە.</li>
          <li>ژمارەی ئەندامێتی و ئەم کۆدە بنووسە.</li>
          <li>وشەی نهێنی دابنێ و بچۆ ژوورەوە.</li>
        </ol>
        <span className="pt-slip-qr"><span className="pq-fit" style={{ width: '22mm', height: '22mm' }}><QrSvg text={`${PORTAL_URL}/activate`} size={84} /></span></span>
      </div>
      <div className="pq-slip-hint">ئەم کۆدە بە کەس مەدە. یەکجار بەکاردێت.<br /><span dir="ltr">Keep this code private. It works once.</span></div>
    </div>
  );
}

export function PortalDialog({ e, onClose }: { e: Engineer; onClose: () => void }) {
  const w = usePortalText();
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const query = usePortalAccount(e.id);
  const a = query.data;
  const st = stateOf(a, e);
  const text = useStateText()(st, a);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState<'code' | 'on' | 'off' | 'print' | null>(null);
  const [asking, setAsking] = useState<'code' | 'off' | null>(null);
  const [writing, setWriting] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const canManage = can('portal.accounts') && st !== 'staff' && st !== 'deceased';

  const store = (acc: PortalAccount) => {
    qc.setQueryData(['engineer', e.id, 'portal'], acc);
    void qc.invalidateQueries({ queryKey: ['engineers'] });
  };
  const fail = (err: unknown) => toast(err instanceof ApiError ? err.message : t('error'), 'bad');

  const makeCode = async () => {
    setBusy('code'); setAsking(null);
    try {
      const r = await api.post<Single<Issued>>(`/engineers/${e.id}/portal/code`);
      setIssued(r.data); store(r.data.account);
    } catch (err) { fail(err); } finally { setBusy(null); }
  };
  const setActive = async (on: boolean) => {
    setBusy(on ? 'on' : 'off'); setAsking(null);
    try {
      const r = await api.put<Single<PortalAccount>>(`/engineers/${e.id}/portal/active`, { active: on });
      store(r.data); setIssued(null); toast(w(on ? 'ptOnDone' : 'ptOffDone'));
    } catch (err) { fail(err); } finally { setBusy(null); }
  };
  const print = async () => {
    setBusy('print');
    try { if (holder.current) await printPages(holder.current, { orientation: 'portrait', margins: 'normal' }, SLIP_CSS); }
    catch { toast(t('error'), 'bad'); } finally { setBusy(null); }
  };
  // An unused code from before is replaced: ask first, so a code already handed out isn't lost by accident.
  const askCode = () => (a?.code_valid_until && !issued ? setAsking('code') : void makeCode());

  return (
    <Dialog title={w('ptTitle')} subtitle={`${e.keu_id} · ${e.full_name}`} icon="globe" iconTone="amber" width={800} onClose={onClose}
      footer={<>
        {canManage && a?.activated && (a.active
          ? <Button icon="pause" busy={busy === 'off'} onClick={() => setAsking('off')}>{w('ptTurnOff')}</Button>
          : <Button icon="check" busy={busy === 'on'} onClick={() => void setActive(true)}>{w('ptTurnOn')}</Button>)}
        {st === 'active' && can('portal.messages') && <Button icon="mail" onClick={() => setWriting(true)}>{w('pmSendMsg')}</Button>}
        <span className="grow" />
        {issued && <Button icon="copy" onClick={() => void copyText(issued.code).then(() => toast(w('ptCopied')))}>{w('ptCopyCode')}</Button>}
        {issued && <Button icon="print" busy={busy === 'print'} onClick={() => void print()}>{w('ptPrintSlip')}</Button>}
        {canManage && st !== 'off' && (
          <Button variant={issued ? 'default' : 'primary'} icon="key" busy={busy === 'code'} onClick={askCode}>
            {a?.activated || a?.code_valid_until || issued ? w('ptNewCode') : w('ptMakeCode')}
          </Button>
        )}
        {issued && <Button variant="primary" onClick={onClose}>{w('ptClose')}</Button>}
      </>}>
      <div className="pt-dialog">
        <div className="pt-side">
          <div className={`pt-state ${LOOK[st].tone}`}>
            <span className="pt-state-icon">{query.isLoading ? <Spinner size={16} /> : <Icon name={LOOK[st].icon} size={20} />}</span>
            <div className="col" style={{ gap: 2, minWidth: 0 }}><b>{text.title}</b><span>{text.sub}</span></div>
          </div>

          {issued ? (
            <div className="pt-code fresh">
              <span className="pt-code-label">{w('ptCode')}</span>
              <b className="ltr">{issued.code}</b>
              <span className="pt-code-until"><Icon name="clock" size={14} />{w('ptValidUntil', { date: ymd(issued.expires_at) })}</span>
              <div className="pt-code-note"><Icon name="info" size={15} /><span>{w('ptCodeFresh')} {w('ptOneUse')}</span></div>
            </div>
          ) : canManage ? (
            <div className="pt-code">
              <span className="pt-code-label">{w('ptCode')}</span>
              <b className="ltr blank">••••-••••</b>
              <span className="muted small">{w('ptCodeHidden')}</span>
            </div>
          ) : null}

          {canManage && (
            <div className="pt-steps">
              <b>{w('ptSteps')}</b>
              <ol><li>{w('ptStep1')}</li><li>{w('ptStep2')}</li><li>{w('ptStep3')}</li></ol>
            </div>
          )}
          {canManage && a?.activated && <div className="pq-info"><Icon name="key" size={16} /><span>{w('ptResetHint')}</span></div>}
        </div>
        <div className="pq-preview pt-preview"><div className="pq-zoom slip"><Slip e={e} code={issued?.code ?? null} until={issued?.expires_at ?? null} /></div></div>
      </div>
      <div ref={holder} className="pq-print pt-print" aria-hidden><Slip e={e} code={issued?.code ?? null} until={issued?.expires_at ?? null} /></div>

      {writing && <SendDialog kind="message" engineer={{ id: e.id, keu_id: e.keu_id, full_name: e.full_name }} onClose={() => setWriting(false)} />}
      {asking === 'off' && (
        <MessageBox kind="warning" title={w('ptOffTitle')} heading={w('ptOffHead')} width={480} onClose={() => setAsking(null)}
          buttons={[{ label: w('ptOffYes'), primary: true, busy: busy === 'off', onClick: () => void setActive(false) }, { label: w('ptCancel'), focus: true, onClick: () => setAsking(null) }]}>
          {w('ptOffBody')}
        </MessageBox>
      )}
      {asking === 'code' && (
        <MessageBox kind="question" title={w('ptNewTitle')} heading={w('ptNewHead')} width={460} onClose={() => setAsking(null)}
          buttons={[{ label: w('ptNewCode'), primary: true, busy: busy === 'code', onClick: () => void makeCode() }, { label: w('ptCancel'), focus: true, onClick: () => setAsking(null) }]}>
          {w('ptNewBody', { date: ymd(a?.code_valid_until) })}
        </MessageBox>
      )}
    </Dialog>
  );
}

/** For the engineer's profile: the ribbon button, a status line for the header, and the window. */
export function usePortalTools(e: Engineer | undefined) {
  const w = usePortalText();
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  // No portal permission at all: no Portal button, no portal box on the profile.
  const allowed = canUsePortal(can);
  const query = usePortalAccount(e?.id ?? 0, !!e && allowed && can('engineers.view'));
  const st = e ? stateOf(query.data, e) : 'none';
  const text = useStateText()(st, query.data);

  const stat: ReactNode = e && allowed && !e.deceased ? (
    <button type="button" className={`pf-stat pt-stat ${LOOK[st].tone}`} onClick={() => setOpen(true)} title={w('ptTitle')}>
      <Icon name="globe" size={18} />
      <div className="col"><b>{w('ptPortal')}: {text.title}</b>{st === 'active' && query.data?.last_seen_at ? <span className="ltr">{ymdhm(query.data.last_seen_at)}</span> : st === 'waiting' ? <span>{w('ptValidUntil', { date: ymd(query.data?.code_valid_until) })}</span> : null}</div>
    </button>
  ) : null;

  return {
    label: w('ptPortal'),
    allowed,
    ready: !!e,
    open: () => setOpen(true),
    stat,
    windows: open && e && allowed ? <PortalDialog e={e} onClose={() => setOpen(false)} /> : null,
  };
}

