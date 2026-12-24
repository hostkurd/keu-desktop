import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { TAX_KINDS } from '../../lib/areaTax';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Project, ProjectEvent } from '../../lib/types';
import { LoadFailed } from '../../ui/connection';
import { Spinner } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { SectionTitle } from '../../ui/popups';
import { QrSvg } from '../engineers/PersonalQr';
import { BureauName, Money, PayChip, payState, WORK_ICON } from './common';
import type { ProjectSection } from './ProjectDialog';
import { useProjectQr } from './ProjectQr';
import { useProjectText, type ProjectWord } from './projectText';

/** The first page of a project: numbers, what needs attention, and each work with its bureau and tax. */
export function Overview({ project, onSection, onQr }: { project: Project; onSection: (s: ProjectSection) => void; onQr: () => void }) {
  const { t, number, lang } = useI18n();
  const p = useProjectText();
  const { can } = useAuth();
  const qr = useProjectQr(project.id).data;
  const { counts } = project;
  const seePayments = can('payments.bureaus.view');
  const nowBefore = (now: number, all: number) => (all > now ? p('nowBefore', { now: number(now), before: number(all - now) }) : p('nowOnly'));
  const stat = (icon: IconName, n: number, label: ProjectWord, sub: string, to: ProjectSection) => (
    <button type="button" className="p-stat" onClick={() => onSection(to)}>
      <Icon name={icon} size={20} /><span><b>{number(n)}</b>{lang === 'en' && n === 1 ? p(label).replace(/s$/, '') : p(label)}<small>{sub}</small></span>
    </button>
  );
  const both = project.works.find((w) => w.tax_kind === 'design' && project.works.some((x) => x.tax_kind === 'supervision' && x.bureau.id === w.bureau.id));

  const attention = project.attention.flatMap((a): { key: string; to: ProjectSection; text: ReactNode; side?: ReactNode }[] => {
    if (a === 'tax_due') return project.works.filter((w) => ['unpaid', 'partly'].includes(payState(w))).map((w) => ({ key: `tax-${w.id}`, to: w.tax_kind, text: `${p(w.tax_kind)}: ${p('attTax')}`, side: <Money v={w.remaining} c={w.currency} /> }));
    if (a === 'contract_expired') return project.staff.filter((s) => s.expired).map((s) => ({ key: `staff-${s.id}`, to: 'staff', text: p('attExpired'), side: s.engineer.full_name }));
    return [{ key: a, to: 'staff', text: p('attNoStaff') }];
  });

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="p-top">
        <div className="p-stats">
          {stat('building', counts.bureaus, 'bureausWord', nowBefore(counts.bureaus_now, counts.bureaus), project.works.at(-1)?.tax_kind ?? 'design')}
          {stat('users', counts.engineers, 'engineersWord', nowBefore(counts.engineers_now, counts.engineers), 'staff')}
          {stat('money', counts.payments, 'paymentsWord', p('eachTax'), seePayments ? 'payments' : 'overview')}
          {stat('calendar', counts.days, 'daysWord', p('sinceReg'), 'history')}
        </div>
        <button type="button" className="pq-tile" onClick={onQr}>
          {qr ? <QrSvg text={qr.verify_url} size={92} /> : <span className="pq-svg pq-wait" style={{ width: 92, height: 92 }}><Icon name="qr" size={28} /></span>}
          <b className="ltr">{project.code}</b><span>{p('printCheck')}</span>
        </button>
      </div>
      {attention.length > 0 && (
        <div className="p-att">
          <b className="row"><Icon name="alert" size={16} />{p('attention')}</b>
          {attention.map((a) => <button key={a.key} type="button" onClick={() => onSection(a.to)}><span>{a.text}</span><span>{a.side}</span></button>)}
        </div>
      )}
      <div className="p-cards">
        {TAX_KINDS.flatMap((k) => {
          const works = project.works.filter((w) => w.tax_kind === k);
          if (works.length === 0) {
            return [<button type="button" key={k} className="p-card add" onClick={() => onSection(k)}><Icon name="plus" size={18} /><b>{p(k)}</b><span className="muted small">{p('addBureau')}</span></button>];
          }
          return works.map((w) => (
            <button type="button" key={w.id} className="p-card" onClick={() => onSection(k)}>
              <span className="row"><Icon name={WORK_ICON[k]} size={16} /><b className="grow">{p(k)}</b><PayChip w={w} /></span>
              <BureauName b={w.bureau} />
              <span className="p-prog"><i style={{ width: `${Number(w.tax) > 0 ? Math.min(100, (Number(w.paid) / Number(w.tax)) * 100) : 0}%` }} /></span>
              <span className="row small"><span className="grow muted">{t('paidAmount')}</span><span className="ltr">{number(Number(w.paid))} / {w.tax === null ? '—' : number(Number(w.tax))}</span></span>
            </button>
          ));
        })}
      </div>
      {both && <div className="p-same"><Icon name="info" size={16} />{p('sameBureau', { no: both.bureau.keu_id })}</div>}
    </div>
  );
}

const EVENTS: Record<ProjectEvent['event'], [ProjectWord, IconName, string]> = {
  registered: ['hRegistered', 'project', 'blue'], work_added: ['hWork', 'building', 'blue'], work_moved: ['hMoved', 'building', 'amber'], staff_added: ['hStaff', 'userplus', 'green'],
  staff_ended: ['hEnded', 'leave', 'gray'], payment: ['hPayment', 'money', 'green'], status: ['hStatus', 'edit', 'blue'], joined: ['hJoined', 'link', 'blue'],
};

/** Every important change of the project with its date, newest first. */
export function History({ project }: { project: Project }) {
  const p = useProjectText();
  const { number, dir } = useI18n();
  const lookups = useLookups();
  const events = useQuery({ queryKey: ['project', project.id, 'history'], queryFn: () => api.get<Single<ProjectEvent[]>>(`/projects/${project.id}/history`).then((r) => r.data) });
  if (events.error && !events.data) return <LoadFailed error={events.error} onRetry={() => void events.refetch()} />;
  const about = (e: ProjectEvent): ReactNode => {
    const bureau = e.bureau && `${e.bureau.keu_id} · ${e.bureau.name}`;
    if (e.event === 'work_moved') return <>{e.from_bureau?.keu_id} · {e.from_bureau?.name} {dir === 'rtl' ? '←' : '→'} {bureau}{e.note && ` · ${e.note}`}</>;
    if (e.event === 'staff_added' || e.event === 'staff_ended') return `${e.engineer?.keu_id} · ${e.engineer?.full_name} · ${lookups.label('project-staff-roles', e.role_id ?? null)} · ${bureau}`;
    if (e.event === 'payment') return <><span className="ltr">{number(Number(e.amount))} {e.currency}</span> · {bureau}{e.receipt_no && ` · ${p('receipt')} ${e.receipt_no}`}</>;
    return bureau;
  };
  return (
    <>
      <SectionTitle icon="clock" title={p('history')} hint={p('historyHint')} />
      {events.isLoading ? <Spinner /> : (
        <ol className="timeline">
          {(events.data ?? []).map((e, i) => {
            const [word, icon, tone] = EVENTS[e.event];
            const text = p(word, { work: e.work ? p(e.work) : '', code: e.code ?? '' });
            const sub = about(e);
            return (
              <li key={i}>
                <span className="tl-date ltr">{e.on}</span>
                <span className={`tl-dot ev-${tone}`}><Icon name={icon} size={14} /></span>
                <div className="tl-body"><b>{text}{e.event === 'status' && ` «${lookups.label('project-statuses', e.status_id ?? null)}»`}</b>{sub && <span className="muted small"><bdi>{sub}</bdi></span>}</div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
