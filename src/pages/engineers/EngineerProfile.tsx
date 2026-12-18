import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Engineer, Membership, Payment } from '../../lib/types';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { Chip, Spinner } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { FileManagerDialog } from '../documents/FileManager';
import { useDocs as useOwnerDocs } from '../documents/docs';
import { useFees } from '../fees/EngineerFees';
import { useEngineerFees, type EngineerFeesData, type FeeYear } from '../fees/feesApi';
import { useLetterDialog } from '../letters/LetterDialog';
import { statusChip } from '../letters/LetterDialog';
import type { LetterRow } from '../letters/letters';
import { useLetterText } from '../letters/text';
import { useMoney, usePaymentType } from '../payments/common';
import { usePayments } from '../payments/PaymentDialog';
import { useReportViewer } from '../reports/ReportViewer';
import { useEngineerDialog } from './EngineerDialog';
import { useCardDialog } from './MembershipCard';
import { usePersonalQrTools } from './PersonalQr';
import { useProfileText } from './profileText';

const ymd = (d: string | null | undefined) => (d ? d.slice(0, 10).replace(/-/g, '/') : '—');

function Box({ icon, title, action, children, wide }: { icon: IconName; title: string; action?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`pf-box ${wide ? 'wide' : ''}`}>
      <header><Icon name={icon} size={16} /><b className="grow">{title}</b>{action}</header>
      <div className="pf-box-body">{children}</div>
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="pf-facts">{rows.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v === '' || v === null || v === undefined ? <span className="muted">—</span> : v}</dd></div>)}</dl>;
}

/** An engineer's profile: everything about them in one read-only tab (#/engineers/12). */
export function EngineerProfilePage() {
  const id = Number(useParams().id);
  const p = useProfileText();
  const l = useLetterText();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const money = useMoney();
  const typeName = usePaymentType();
  const openEdit = useEngineerDialog();
  const openLetter = useLetterDialog();
  const openCard = useCardDialog();
  const payments = usePayments();
  const fees = useFees();
  const report = useReportViewer();
  const [files, setFiles] = useState(false);

  const q = useQuery({ queryKey: ['engineer', id], queryFn: () => api.get<Single<Engineer>>(`/engineers/${id}`).then((r) => r.data) });
  const e = q.data;
  const qr = usePersonalQrTools(e);
  const feeData = useEngineerFees(can('payments.engineers.view') ? id : null).data;
  const bureaus = useQuery({ queryKey: ['engineer', id, 'bureaus'], enabled: can('bureaus.view'),
    queryFn: () => api.get<Single<{ memberships: Membership[]; owned: { id: number; keu_id: number; name: string }[] }>>(`/engineers/${id}/bureaus`).then((r) => r.data) }).data;
  const pays = useQuery({ queryKey: ['engineer', id, 'payments', 'profile'], enabled: can('payments.engineers.view'),
    queryFn: () => api.get<Page<Payment>>(`/engineers/${id}/payments`, { per_page: 6 }) }).data;
  const letters = useQuery({ queryKey: ['letters', 'engineer', id], enabled: can('letters.view'),
    queryFn: () => api.get<Page<LetterRow>>('/letters', { engineer_id: id, period: 'all', per_page: 6 }) }).data;
  const docs = useOwnerDocs({ owner: 'engineer', id }).data;

  useDocument(e ? `${e.keu_id} · ${e.full_name}` : p('pfProfile'), 'idcard');
  useShortcut(keys.plain('F5'), () => void q.refetch());

  if (!e) return <div className="empty" style={{ flex: 1 }}>{q.isLoading ? <Spinner /> : t('error')}</div>;

  const ref = { keu_id: e.keu_id, full_name: e.full_name };
  const L = (type: Parameters<typeof lookups.label>[0], v: number | null | undefined) => lookups.label(type, v);
  const age = e.birthdate ? new Date().getFullYear() - Number(e.birthdate.slice(0, 4)) : null;
  const current = bureaus?.memberships.filter((m) => m.current) ?? [];
  const past = bureaus?.memberships.filter((m) => !m.current) ?? [];
  const paidYears = feeData?.years.filter((y) => y.state === 'paid' || y.state === 'old' || y.state === 'exempt' || y.state === 'unrecorded').map((y) => y.year) ?? [];
  const lastPaid = paidYears.length ? Math.max(...paidYears) : null;

  return (
    <>
      <Ribbon>
        <RibbonGroup label={p('pfRecord')}>
          <RibbonButton icon="edit" label={p('pfEdit')} onClick={() => openEdit(id)} disabled={!can('engineers.view')} shortcut="Ctrl+E" />
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void q.refetch()} shortcut="F5" />
        </RibbonGroup>
        <RibbonGroup label={p('pfActions')}>
          <RibbonButton icon="money" tone="green" label={p('pfPayment')} onClick={() => payments.newPayment({ engineer: { id, ref } })} disabled={!can('payments.engineers.create')} />
          <RibbonButton icon="letter" tone="blue" label={p('pfLetter')} onClick={() => openLetter({ new: true, engineer: { id, ...ref } })} disabled={!can('letters.create')} />
          <RibbonButton icon="idcard" tone="violet" label={p('pfCardShort')} onClick={() => openCard([id])} disabled={!can('engineers.cards')} />
          <RibbonButton icon="qr" tone="violet" label={qr.label} onClick={qr.open} disabled={!qr.ready} />
          <RibbonColumn>
            <RibbonSmall icon="calendar" label={p('pfFees')} onClick={() => fees.engineer({ id, ref })} disabled={!can('payments.engineers.view')} />
            <RibbonSmall icon="folder" label={p('pfDocuments')} onClick={() => setFiles(true)} disabled={!can('documents.engineers.view')} />
            <RibbonSmall icon="print" label={p('pfReport')} onClick={() => report('engineer-profile', { engineer: String(id), engineer__label: e.full_name, engineer__no: String(e.keu_id) })} disabled={!can('reports.view')} />
          </RibbonColumn>
        </RibbonGroup>
      </Ribbon>

      <div className="pf-page">
        <div className="pf-hero">
          <div className="pf-photo">{e.photo_url ? <img src={e.photo_url} alt="" /> : <Icon name="portrait" size={44} />}</div>
          <div className="col grow" style={{ gap: 6, minWidth: 0 }}>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <h1>{e.full_name}</h1>
              {e.deceased ? <Chip tone="mute">{p('pfDeceased')}</Chip> : e.blacklisted ? <Chip tone="bad">{p('pfBlacklisted')}</Chip> : <Chip tone="ok">{p('pfActive')}</Chip>}
            </div>
            {e.name_en && <div className="pf-en ltr">{e.name_en}</div>}
            <div className="pf-tags">
              <span><Icon name="idcard" size={15} /><b className="ltr">{e.keu_id}</b></span>
              {e.rank_id && <span><Icon name="star" size={15} />{L('engineer-ranks', e.rank_id)}</span>}
              {e.field_id && <span><Icon name="grad" size={15} />{[L('fields', e.field_id), L('fields', e.sub_field_id)].filter(Boolean).join(' · ')}</span>}
              {e.branch_id && <span><Icon name="building" size={15} />{L('branches', e.branch_id)}</span>}
              {e.phone && <span><Icon name="phone" size={15} /><span className="ltr">{e.phone}</span></span>}
            </div>
            {e.join_date_suly && <span className="muted small">{p('pfMemberSince', { date: ymd(e.join_date_suly) })}</span>}
          </div>
          <div className="pf-hero-side">
            {feeData && (feeData.unpaid_years.length > 0
              ? <div className="pf-stat bad"><Icon name="alert" size={18} /><div className="col"><b>{p('pfFeesOwes', { years: feeData.unpaid_years.join('، ') })}</b>{Number(feeData.owed) > 0 && <span className="ltr">{money(feeData.owed, 'IQD')}</span>}</div></div>
              : <div className="pf-stat ok"><Icon name="check" size={18} /><div className="col"><b>{p('pfFeesClear')}</b>{lastPaid && <span>{p('pfFeesPaidTo', { year: lastPaid })}</span>}</div></div>)}
            {e.last_card
              ? <div className={`pf-stat${e.last_card.valid_until < new Date().getFullYear() ? ' warn' : ''}`}><Icon name="idcard" size={18} /><div className="col"><b>{p(e.last_card.valid_until < new Date().getFullYear() ? 'pfCardExpired' : 'pfCardValid', { year: e.last_card.valid_until })}</b><span className="ltr">{e.last_card.printed_at.slice(0, 10).replace(/-/g, '/')}</span></div></div>
              : <div className="pf-stat"><Icon name="idcard" size={18} /><div className="col"><span>{p('pfNoCard')}</span></div></div>}
          </div>
          {qr.tile}
        </div>

        <div className="pf-grid">
          <Box icon="user" title={p('pfPersonal')}>
            <Facts rows={[
              [t('gender'), e.gender === 1 ? t('male') : e.gender === 2 ? t('female') : ''],
              [t('birthdate'), e.birthdate ? <span><span className="ltr">{ymd(e.birthdate)}</span>{age ? <span className="muted"> · {p('pfAge', { n: age })}</span> : null}</span> : ''],
              [t('bloodGroup'), e.blood_group ? <span className="ltr">{e.blood_group}</span> : ''],
              [t('nationality'), L('nationalities', e.nationality_id)],
              [t('idType'), L('id-types', e.id_type_id)],
              [t('nationalId'), e.national_id ? <span className="ltr">{e.national_id}</span> : ''],
            ]} />
          </Box>
          <Box icon="shield" title={p('pfMembership')}>
            <Facts rows={[
              [t('keuId'), <b className="ltr">{e.keu_id}</b>],
              [t('joinDateSuly'), <span className="ltr">{ymd(e.join_date_suly)}</span>],
              [t('iraqiId'), e.iraqi_id ? <span className="ltr">{e.iraqi_id}</span> : ''],
              [t('joinDateIraq'), e.join_date_iraq ? <span className="ltr">{ymd(e.join_date_iraq)}</span> : ''],
              [t('rank'), L('engineer-ranks', e.rank_id)],
              [t('branch'), L('branches', e.branch_id)],
            ]} />
          </Box>
          <Box icon="grad" title={p('pfEducation')}>
            <Facts rows={[
              [t('field'), L('fields', e.field_id)],
              [t('subField'), L('fields', e.sub_field_id)],
              [t('university'), L('universities', e.university_id)],
              [t('graduationYear'), e.graduation_year ? <span className="ltr">{e.graduation_year}</span> : ''],
              [t('workType'), L('work-types', e.work_type_id)],
              [t('organization'), L('organizations', e.organization_id)],
            ]} />
          </Box>
          <Box icon="phone" title={p('pfContact')}>
            <Facts rows={[
              [t('phone'), e.phone ? <span className="ltr">{e.phone}</span> : ''],
              [lang === 'ku' ? 'ئیمەیڵ' : 'Email', e.email ? <span className="ltr">{e.email}</span> : ''],
              [t('city'), L('cities', e.city_id)],
              [t('address'), e.address ?? ''],
              [t('languages'), e.languages.map((x) => L('languages', x)).join('، ')],
            ]} />
          </Box>

          {can('payments.engineers.view') && (
            <Box icon="calendar" title={p('pfFees')} wide action={<span className="row" style={{ gap: 14 }}>
              {can('payments.engineers.create') && feeData && feeData.unpaid_years.length > 0 && <button type="button" className="linkbtn" onClick={() => payments.newPayment({ engineer: { id, ref }, years: feeData.unpaid_years })}>{p('pfyPayUnpaid')}</button>}
              <button type="button" className="linkbtn" onClick={() => fees.engineer({ id, ref })}>{p('pfSeeAll')}</button>
            </span>}>
              {!feeData ? <Spinner size={14} /> : <YearlyFees data={feeData} />}
            </Box>
          )}

          {can('bureaus.view') && (
            <Box icon="building" title={p('pfBureaus')}>
              {!bureaus ? <Spinner size={14} /> : bureaus.owned.length + current.length + past.length === 0 ? <span className="muted">{p('pfNoBureau')}</span> : (
                <ul className="pf-list">
                  {bureaus.owned.map((b) => <li key={`o${b.id}`}><Chip tone="info">{p('pfOwner')}</Chip><span className="ltr muted">{b.keu_id}</span><span className="grow">{b.name}</span></li>)}
                  {current.map((m) => <li key={m.id}><Chip tone="ok">{p('pfCurrent')}</Chip><span className="ltr muted">{m.bureau?.keu_id}</span><span className="grow">{m.bureau?.name}</span><span className="muted small">{L('bureau-member-roles', m.role_id)}</span></li>)}
                  {past.slice(0, 4).map((m) => <li key={m.id} className="dim"><Chip tone="mute">{p('pfPast')}</Chip><span className="ltr muted">{m.bureau?.keu_id}</span><span className="grow">{m.bureau?.name}</span><span className="muted small ltr">{ymd(m.left_on)}</span></li>)}
                </ul>
              )}
            </Box>
          )}

          {can('payments.engineers.view') && (
            <Box icon="money" title={p('pfLastPayments')}>
              {!pays ? <Spinner size={14} /> : pays.data.length === 0 ? <span className="muted">—</span> : (
                <ul className="pf-list">
                  {pays.data.map((x) => (
                    <li key={x.id} className={x.voided ? 'dim' : ''}>
                      <span className="ltr muted" style={{ width: 82 }}>{ymd(x.paid_on)}</span>
                      <span className="grow">{typeName(x)}{x.years?.length ? <span className="muted ltr"> · {x.years.join(', ')}</span> : null}</span>
                      <b className="ltr">{money(x.amount, x.currency)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </Box>
          )}

          {can('letters.view') && (
            <Box icon="letter" title={p('pfLetters')} action={<button type="button" className="linkbtn" onClick={() => openLetter({ new: true, engineer: { id, ...ref } })}>+ {p('pfLetter')}</button>}>
              {!letters ? <Spinner size={14} /> : letters.data.length === 0 ? <span className="muted">{p('pfNoLetters')}</span> : (
                <ul className="pf-list">
                  {letters.data.map((x) => (
                    <li key={x.id} className="click" onClick={() => openLetter({ id: x.id })}>
                      <b className="ltr" style={{ width: 82 }}>{x.number ?? '—'}</b>
                      <span className="grow">{x.subject}<span className="muted"> · {x.recipient}</span></span>
                      {statusChip(x.status, l)}
                    </li>
                  ))}
                </ul>
              )}
            </Box>
          )}

          {can('documents.engineers.view') && (
            <Box icon="folder" title={p('pfDocuments')} action={<button type="button" className="linkbtn" onClick={() => setFiles(true)}>{p('pfOpenFiles')}</button>}>
              {!docs ? <Spinner size={14} /> : (
                <div className="col" style={{ gap: 8 }}>
                  <b>{p('pfFilesCount', { n: number(docs.meta.total) })}</b>
                  <ul className="pf-list">
                    {docs.data.slice(0, 4).map((d) => <li key={d.id}><Icon name="doc" size={14} /><span className="grow">{d.title || d.original_name}</span><span className="muted small ltr">{ymd(d.created_at)}</span></li>)}
                  </ul>
                </div>
              )}
            </Box>
          )}
        </div>
        <div className="muted small" style={{ padding: '4px 2px 18px' }}>{p('pfLastChange')}: <span className="ltr">{e.updated_at ?? e.created_at}</span></div>
      </div>
      {qr.windows}
      {files && <FileManagerDialog owner={{ owner: 'engineer', id, name: e.full_name, no: e.keu_id }} onClose={() => setFiles(false)} />}
    </>
  );
}

/* ---- Yearly fees: summary numbers + one tile per year ---------------------- */

const COVERED = ['paid', 'old', 'exempt', 'unrecorded', 'joined'];

function YearlyFees({ data }: { data: EngineerFeesData }) {
  const { t, number } = useI18n();
  const p = useProfileText();
  const money = useMoney();
  const years = [...data.years].sort((a, b) => a.year - b.year);
  const count = (...states: string[]) => years.filter((y) => states.includes(y.state)).length;
  const label: Record<string, string> = {
    paid: t('feePaid'), old: t('feeOld'), exempt: t('feeExempt'), unrecorded: t('feeUnrecorded'), unpaid: t('feeUnpaid'),
    part: t('feePart'), joined: t('feeJoinYear'), upcoming: t('feeUpcoming'), not_member: t('feeNotMember'),
  };
  const icon: Record<string, IconName> = { paid: 'check', old: 'check', unrecorded: 'check', joined: 'check', exempt: 'shield', unpaid: 'alert', part: 'clock', upcoming: 'calendar', not_member: 'x' };
  const detail = (y: FeeYear) => {
    if (y.state === 'paid' && y.payment) return <>{t('payColReceipt')} <bdi className="ltr">{y.payment.receipt_no ?? '—'}</bdi></>;
    if (y.state === 'old' && y.old_receipt_no) return <>{t('payColReceipt')} <bdi className="ltr">{y.old_receipt_no}</bdi></>;
    if (y.state === 'unpaid' || y.state === 'upcoming') return y.fee ? <bdi className="ltr">{money(y.fee, 'IQD')}</bdi> : t('feeNoPrice');
    if (y.state === 'part') return <>{t('feeLeft')} <bdi className="ltr">{money(y.left ?? '0', 'IQD')}</bdi></>;
    if (y.state === 'exempt') return y.note ?? '';
    return '\u00a0';
  };
  const owed = Number(data.owed);
  const stat = (title: string, value: ReactNode, tone: string, sub?: ReactNode) => (
    <div className={`fy-stat ${tone}`}><span>{title}</span><b>{value}</b>{sub && <small>{sub}</small>}</div>
  );
  return (
    <div className="fy">
      <div className="fy-stats">
        {stat(p('pfyCovered'), number(count(...COVERED)), 'ok', p('pfyCoveredSub'))}
        {stat(t('feeUnpaidYears'), number(data.unpaid_years.length), data.unpaid_years.length ? 'bad' : 'ok', data.unpaid_years.length ? <bdi className="ltr">{data.unpaid_years.join(', ')}</bdi> : t('feeAllPaid'))}
        {stat(t('feeOwed'), <bdi className="ltr">{money(data.owed, 'IQD')}</bdi>, owed > 0 ? 'bad' : 'ok', <>{t('feeCountedFrom')} <bdi className="ltr">{data.start_year}</bdi></>)}
        {stat(t('feeExempt'), number(count('exempt')), count('exempt') ? 'warn' : 'mute')}
      </div>
      <div className="fy-grid">
        {years.map((y) => (
          <div key={y.year} className={`fy-year ${y.state}`} title={y.note ?? undefined}>
            <div className="fy-top"><b className="ltr">{y.year}</b><Icon name={icon[y.state] ?? 'x'} size={14} /></div>
            <span className="fy-state">{label[y.state] ?? y.state}</span>
            <span className="fy-detail">{detail(y)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
