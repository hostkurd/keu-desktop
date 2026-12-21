import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { useDocument, useDocs, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonGroup } from '../../shell/ribbon';
import { SelectField } from '../../ui/controls';
import { Bar, Card, Stat } from '../../ui/layout';
import { askView, PORTAL_PATHS } from './nav';
import { usePortalCounts } from './PortalRequestsPage';
import { FIELD_KEY, LETTER_KEY, usePortalText } from './text';

/**
 * The Portal tab's summary: how many requests are waiting and how fast staff
 * answer them, how many accounts are in use, month by month and by branch.
 */
type Summary = {
  open: number; older3: number; done_month: number; rejected_month: number; avg_days: number;
  active: number; signed_in_30: number; codes_unused: number; codes_expired: number;
  months: { month: string; received: number; done: number; rejected: number; cancelled: number; avg_days: number }[];
  types: { type: 'change' | 'letter' | 'message'; kind: string; count: number }[];
  branches: { branch_id: number; active: number; waiting: number; off: number }[];
};

const MONTHS_KU = ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەممووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function PortalSummaryPage() {
  const w = usePortalText();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const docs = useDocs();
  useDocument(w('psTitle'), 'chart');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  // The portal opened in 2026.
  const years = Array.from({ length: Math.max(1, new Date().getFullYear() - 2025) }, (_, i) => String(new Date().getFullYear() - i));
  const waiting = usePortalCounts(can('portal.requests')).data?.pending ?? 0;
  const q = useQuery({
    queryKey: ['portal-summary', year],
    queryFn: () => api.get<Single<Summary>>('/portal-summary', { year }).then((r) => r.data),
  });
  const s = q.data;
  useShortcut(keys.plain('F5'), () => void q.refetch());
  const go = (screen: 'requests' | 'accounts', view: string) => { askView(screen, view); docs.open(PORTAL_PATHS[screen]); };
  const monthName = (m: string) => (lang === 'en' ? MONTHS_EN : MONTHS_KU)[Number(m.slice(5, 7)) - 1];
  const typeMax = Math.max(1, ...(s?.types.map((x) => x.count) ?? [1]));
  const sum = (k: 'received' | 'done' | 'rejected' | 'cancelled') => s?.months.reduce((a, m) => a + m[k], 0) ?? 0;

  return (
    <>
      <Ribbon>
        <RibbonGroup label={w('pnRequestsGroup')} icon="list">
          <RibbonButton icon="list" tone="blue" label={w('pnInbox')} badge={waiting || undefined} onClick={() => go('requests', 'open')} disabled={!can('portal.requests')} />
        </RibbonGroup>
        <RibbonGroup label={w('paAccounts')} icon="key">
          <RibbonButton icon="key" tone="amber" label={w('paAccounts')} onClick={() => go('accounts', 'all')} disabled={!can('portal.accounts')} />
          <RibbonButton icon="mail" tone="violet" label={w('pmMessages')} onClick={() => docs.open(PORTAL_PATHS.messages)} disabled={!can('portal.messages')} />
        </RibbonGroup>
        <RibbonGroup label={t('reports')} icon="chart">
          <RibbonButton icon="chart" tone="violet" label={w('psSummary')} pressed />
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void q.refetch()} shortcut="F5" />
        </RibbonGroup>
      </Ribbon>

      <div className="ps-page">
        <header className="dash-head">
          <div className="col grow" style={{ gap: 2 }}>
            <h1>{w('psTitle')}</h1>
            <span className="muted">{w('psYear', { y: year })}</span>
          </div>
          <div style={{ width: 150 }}>
            <SelectField label="" value={year} onValue={setYear} options={years.map((y) => ({ value: y, label: y }))} />
          </div>
        </header>

        <div className="ps-kpis">
          <Stat icon="list" tone="amber" label={w('psOpen')} value={number(s?.open ?? 0)} sub={w('psOld', { n: number(s?.older3 ?? 0) })} onClick={() => go('requests', 'open')} />
          <Stat icon="check" tone="green" label={w('psDoneMonth')} value={number(s?.done_month ?? 0)} sub={w('psRejectedN', { n: number(s?.rejected_month ?? 0) })} onClick={() => go('requests', 'done')} />
          <Stat icon="clock" tone="blue" label={w('psAvg')} value={w('psDays', { n: number(s?.avg_days ?? 0) })} sub={w('psAvgSub')} />
          <Stat icon="users" tone="violet" label={w('psActive')} value={number(s?.active ?? 0)} sub={w('psActiveSub', { n: number(s?.signed_in_30 ?? 0) })} onClick={() => go('accounts', 'active')} />
          <Stat icon="key" tone="red" label={w('psCodes')} value={number(s?.codes_unused ?? 0)} sub={w('psCodesSub', { n: number(s?.codes_expired ?? 0) })} onClick={() => go('accounts', 'waiting')} />
        </div>

        <div className="ps-row">
          <Card title={w('psByMonth')} icon="calendar" className="ps-wide">
            <table className="mini-table">
              <thead><tr><th>{w('psMonth')}</th><th>{w('psReceived')}</th><th>{w('prDone')}</th><th>{w('prRejected')}</th><th>{w('prCancelled')}</th><th>{w('psAvg')}</th></tr></thead>
              <tbody>
                {s?.months.map((m) => (
                  <tr key={m.month}><td>{monthName(m.month)}</td><td><b>{number(m.received)}</b></td><td>{number(m.done)}</td><td>{number(m.rejected)}</td><td>{number(m.cancelled)}</td><td>{w('psDays', { n: number(m.avg_days) })}</td></tr>
                ))}
                <tr className="ps-total"><td>{w('psTotal')}</td><td>{number(sum('received'))}</td><td>{number(sum('done'))}</td><td>{number(sum('rejected'))}</td><td>{number(sum('cancelled'))}</td><td>{w('psDays', { n: number(s?.avg_days ?? 0) })}</td></tr>
              </tbody>
            </table>
          </Card>
          <Card title={w('psByType')} icon="pie">
            <div className="col" style={{ gap: 12, padding: 16 }}>
              {s?.types.map((x) => (
                <Bar key={`${x.type}-${x.kind}`} percent={(x.count / typeMax) * 100} value={number(x.count)} color={x.type === 'letter' ? '#7c5cc4' : x.type === 'message' ? '#475467' : '#2f6db5'}
                  label={<span className="row" style={{ gap: 6 }}><span className={`pr-type ${x.type}`}>{w(x.type === 'letter' ? 'prLetter' : x.type === 'message' ? 'prMessage' : 'prChange')}</span>{x.type === 'message' ? null : w(x.type === 'letter' ? LETTER_KEY[x.kind] ?? 'lOther' : FIELD_KEY[x.kind] ?? 'fOther')}</span>} />
              ))}
            </div>
          </Card>
        </div>

        <Card title={w('psByBranch')} icon="building">
          <table className="mini-table">
            <thead><tr><th>{w('prBranch')}</th><th>{w('paActive')}</th><th>{w('paWaiting')}</th><th>{w('paOff')}</th><th>{w('psTotal')}</th></tr></thead>
            <tbody>
              {s?.branches.map((b) => (
                <tr key={b.branch_id}><td>{lookups.label('branches', b.branch_id)}</td><td><b>{number(b.active)}</b></td><td>{number(b.waiting)}</td><td>{number(b.off)}</td><td>{number(b.active + b.waiting + b.off)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
