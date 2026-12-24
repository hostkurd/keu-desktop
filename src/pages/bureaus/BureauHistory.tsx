import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { BureauEvent, BureauHistory, EngineerRef } from '../../lib/types';
import { Button, Chip, Empty, Segmented, Spinner } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { Dialog } from '../../ui/popups';
import { EngineerProjects } from '../projects/Staff';
import { RoleCell, WorkTimeCell } from './members';

/**
 * An engineer's bureau history: the bureaus they worked in, for how long,
 * where they work now, and every move in and out and every change of role or
 * work time (API: GET /engineers/{id}/bureau-history).
 */

/** "3 y 2 m", "5 m", "12 d". */
export function useDuration() {
  const { t, number } = useI18n();
  return (days: number | null | undefined) => {
    if (days === null || days === undefined) return '—';
    const y = Math.floor(days / 365);
    const m = Math.floor((days % 365) / 30);
    if (y === 0 && m === 0) return `${number(days)} ${t('daysShort')}`;
    return [y > 0 && `${number(y)} ${t('yearsShort')}`, m > 0 && `${number(m)} ${t('monthsShort')}`].filter(Boolean).join(' ');
  };
}

const EVENTS: Record<BureauEvent['event'], { icon: IconName; tone: string; key: 'evJoined' | 'evLeft' | 'evRejoined' | 'evRole' | 'evWorkTime' | 'evDates' }> = {
  joined: { icon: 'userplus', tone: 'ev-green', key: 'evJoined' },
  left: { icon: 'leave', tone: 'ev-red', key: 'evLeft' },
  rejoined: { icon: 'undo', tone: 'ev-green', key: 'evRejoined' },
  role: { icon: 'crown', tone: 'ev-amber', key: 'evRole' },
  work_time: { icon: 'clock', tone: 'ev-blue', key: 'evWorkTime' },
  dates: { icon: 'calendar', tone: 'ev-gray', key: 'evDates' },
};

export function BureauHistoryDialog({ engineerId, engineer, onClose }: { engineerId: number; engineer?: EngineerRef | null; onClose: () => void }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const duration = useDuration();
  const [tab, setTab] = useState<'timeline' | 'memberships' | 'projects'>('timeline');
  const data = useQuery({
    queryKey: ['engineer', engineerId, 'bureau-history'],
    queryFn: () => api.get<Single<BureauHistory>>(`/engineers/${engineerId}/bureau-history`).then((r) => r.data),
  });
  const h = data.data;

  const columns: Column<BureauHistory['memberships'][number]>[] = [
    { key: 'bureau', label: t('bureau'), width: '27%', render: (m) => m.bureau && <span><span className="muted ltr">{m.bureau.keu_id}</span> · {m.bureau.name}</span> },
    { key: 'role', label: t('role'), width: '19%', render: (m) => <RoleCell m={m} /> },
    { key: 'time', label: t('workTime'), width: '12%', render: (m) => <WorkTimeCell id={m.work_time_id} /> },
    { key: 'from', label: t('joinedOn'), width: '12%', ltr: true, render: (m) => m.joined_on },
    { key: 'to', label: t('leftOn'), width: '13%', render: (m) => (m.current ? <Chip tone="ok">{t('currentMember')}</Chip> : <span className="ltr">{m.left_on}</span>) },
    { key: 'dur', label: t('duration'), width: '17%', bold: true, render: (m) => duration(m.days) },
  ];

  const change = (e: BureauEvent): ReactNode => {
    if (e.event === 'role') return <span className="row" style={{ gap: 6 }}>{lookups.label('bureau-member-roles', e.from_id)} <Icon name="chevr" size={12} className="flip-rtl" /> <b>{lookups.label('bureau-member-roles', e.to_id)}</b></span>;
    if (e.event === 'work_time') return <span className="row" style={{ gap: 6 }}>{lookups.label('work-times', e.from_id) || '—'} <Icon name="chevr" size={12} className="flip-rtl" /> <b>{lookups.label('work-times', e.to_id)}</b></span>;
    if (e.event === 'joined' || e.event === 'rejoined') return e.to_id ? <span className="muted">{t('role')}: {lookups.label('bureau-member-roles', e.to_id)}</span> : null;
    if (e.event === 'dates') return <span className="muted ltr">{e.note}</span>;
    return null;
  };

  return (
    <Dialog title={`${t('bureauHistory')}${engineer ? ` · ${engineer.full_name}` : ''}`} subtitle={engineer ? <span className="ltr">KEU {engineer.keu_id}</span> : t('bureauHistoryHint')}
      icon="clock" iconTone="violet" width={920} height={660} onClose={onClose}
      footer={<><span className="muted small">{t('bureauHistoryHint')}</span><span className="grow" /><Button variant="primary" onClick={onClose}>{t('close')}</Button></>}>
      {data.isLoading || !h ? <div className="empty"><Spinner size={24} /></div> : (
        <div className="col" style={{ gap: 14, height: '100%', minHeight: 0 }}>
          <div className="mm-stats" style={{ gridTemplateColumns: '2fr 1fr 1fr' }}>
            <div className="mm-stat">
              <Icon name="building" size={18} className="c-violet" />
              <div className="col" style={{ gap: 2, minWidth: 0 }}>
                <span className="muted small">{t('currentBureau')}</span>
                {h.summary.current.length === 0 ? <b className="muted">{t('notInBureau')}</b> : h.summary.current.map((b) => <b key={b.id}><span className="ltr muted">{b.keu_id}</span> · {b.name}</b>)}
              </div>
            </div>
            <div className="mm-stat"><Icon name="list" size={18} className="c-blue" /><div className="col"><span className="muted small">{t('bureausWorkedIn')}</span><b style={{ fontSize: 16 }}>{number(h.summary.bureaus_count)}</b></div></div>
            <div className="mm-stat"><Icon name="clock" size={18} className="c-blue" /><div className="col"><span className="muted small">{t('timeInBureaus')}</span><b style={{ fontSize: 16 }}>{duration(h.summary.total_days)}</b></div></div>
          </div>
          <Segmented value={tab} onValue={setTab} label={t('bureauHistory')}
            options={[{ value: 'timeline', label: `${t('timeline')} (${number(h.events.length)})` }, { value: 'memberships', label: `${t('memberships')} (${number(h.memberships.length)})` }, ...(h.projects.length > 0 ? [{ value: 'projects' as const, label: `${t('supervisionProjects')} (${number(h.projects.length)})` }] : [])]} />
          {tab === 'projects' ? (
            <div className="history-table"><EngineerProjects rows={h.projects} /></div>
          ) : tab === 'memberships' ? (
            h.memberships.length === 0 ? <Empty>{t('noHistory')}</Empty> : (
              <div className="history-table">
                <DataTable columns={columns} rows={h.memberships} rowKey={(m) => m.id} label={t('memberships')} dim={(m) => !m.current} />
              </div>
            )
          ) : h.events.length === 0 ? <Empty>{t('noHistory')}</Empty> : (
            <ol className="timeline">
              {h.events.map((e) => {
                const ev = EVENTS[e.event];
                return (
                  <li key={e.id}>
                    <span className="tl-date ltr">{e.happened_on ?? '—'}</span>
                    <span className={`tl-dot ${ev.tone}`}><Icon name={ev.icon} size={14} /></span>
                    <div className="tl-body">
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <b>{t(ev.key)}</b>
                        {e.bureau && <span><span className="muted ltr">{e.bureau.keu_id}</span> · {e.bureau.name}</span>}
                      </div>
                      <div className="row small" style={{ gap: 10, flexWrap: 'wrap' }}>
                        {change(e)}
                        {e.by && <span className="muted">{t('byUser')} {e.by}</span>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </Dialog>
  );
}
