import { useState } from 'react';
import { api, type Single } from '../../lib/api';
import { calculateTax, ratesOf, useAreaTaxTables, type TaxKind } from '../../lib/areaTax';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import type { BureauRef, Project, ProjectWorkFull } from '../../lib/types';
import { Button, Checkbox, DateField, SelectField, TextField } from '../../ui/controls';
import { todayIso } from '../../ui/DateField';
import { Icon } from '../../ui/Icon';
import { GroupBox } from '../../ui/layout';
import { Dialog, MessageBox, SectionTitle, useToast } from '../../ui/popups';
import { BureauSearch } from '../../ui/SearchBoxes';
import { formatAmount } from '../payments/amount';
import { BureauName, digits, Money, num, payState, WORK_ICON } from './common';
import { useProjectRefresh, useProjectSave } from './form';
import { usePayWork } from './ProjectDialog';
import { useProjectText } from './projectText';
import { TaxBreakdown } from './Taxes';
import { useTaxText } from './taxText';

/** Project › Design, Design checking or Supervision: the bureau that has the work, its tax, and how the tax is calculated. */
export function WorkSection({ project, kind }: { project: Project; kind: TaxKind }) {
  const p = useProjectText();
  const { can } = useAuth();
  const [adding, setAdding] = useState(false);
  // One record, except where two old records of the same project were joined.
  const works = project.works.filter((w) => w.tax_kind === kind);
  return (
    <>
      <SectionTitle icon={WORK_ICON[kind]} title={p(kind)} />
      {works.length === 0 ? (
        <div className="p-empty">
          <Icon name={WORK_ICON[kind]} size={30} />
          <b>{p('noBureau')}</b>
          <Button variant="primary" icon="plus" disabled={!can('supervision.edit')} onClick={() => setAdding(true)}>{p('addBureau')}</Button>
        </div>
      ) : <div className="col" style={{ gap: 26 }}>{works.map((w) => <Work key={w.id} project={project} work={w} />)}</div>}
      {adding && <WorkDialog project={project} kind={kind} onClose={() => setAdding(false)} />}
    </>
  );
}

function Work({ project, work }: { project: Project; work: ProjectWorkFull }) {
  const { t, number } = useI18n();
  const p = useProjectText();
  const w = useTaxText();
  const { can } = useAuth();
  const pay = usePayWork();
  const toast = useToast();
  const refresh = useProjectRefresh();
  const { run, failBox } = useProjectSave();
  const [open, setOpen] = useState<'edit' | 'move' | 'remove' | null>(null);
  const editable = can('supervision.edit');
  const hasStaff = project.staff.some((s) => s.work_id === work.id);

  const remove = async () => {
    setOpen(null);
    const done = await run(() => api.delete<Single<Project>>(`/projects/${project.id}/works/${work.id}`));
    if (!done) return;
    await refresh(done.data);
    toast(t('saved'));
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="owner-card" style={{ padding: '10px 14px' }}>
        <span className="avatar" style={{ width: 38, height: 38 }}><Icon name="building" size={18} /></span>
        <div className="col grow" style={{ gap: 3, minWidth: 0 }}>
          <BureauName b={work.bureau} />
          {work.started_on && <span className="muted small">{p('since')} <span className="ltr">{work.started_on}</span></span>}
        </div>
        {editable && (
          <>
            <Button icon="edit" onClick={() => setOpen('edit')}>{p('edit')}</Button>
            <Button icon="building" onClick={() => setOpen('move')}>{p('move')}</Button>
            <Button icon="trash" aria-label={p('removeWork')} disabled={work.payments_count > 0 || hasStaff}
              title={work.payments_count > 0 ? p('hasPayments') : hasStaff ? p('hasStaff') : p('removeWork')} onClick={() => setOpen('remove')} />
          </>
        )}
      </div>
      <div className="tx-stats">
        <div><span>{w('due')}</span><b><Money v={work.tax} c={work.currency} /></b></div>
        <div><span>{w('paid')}</span><b className="c-green"><Money v={work.paid} c={work.currency} /></b></div>
        <div><span>{w('left')}</span><b><Money v={work.remaining} c={work.currency} /></b></div>
        <Button icon="money" variant="primary" disabled={payState(work) === 'paid' || !can('payments.bureaus.create')} onClick={() => pay(project.id, work)}>{t('payNew')}</Button>
      </div>
      <GroupBox icon="chart" title={w('how')} columns={0}>
        {work.tax_rates ? <TaxBreakdown area={Number(work.size_m2 ?? project.size_m2) || 0} rates={work.tax_rates} short />
          : work.tax_reason ? <p className="small" style={{ margin: 0 }}>{p('typedByHand')} <b>{work.tax_reason}</b></p>
          : (
            <div className="col" style={{ gap: 8 }}>
              <span className="muted small">{p('supHand')}</span>
              {(work.project_cost ?? work.supervision_fee ?? work.fee_rate ?? work.installments) !== null && (
                <dl className="p-facts wide">
                  {work.project_cost && <><dt>{t('projectCost')}</dt><dd><Money v={work.project_cost} c={work.currency} /></dd></>}
                  {work.supervision_fee && <><dt>{t('supervisionFee')}</dt><dd><Money v={work.supervision_fee} c={work.currency} /></dd></>}
                  {work.fee_rate && <><dt>{t('feeRate')}</dt><dd className="ltr">{number(Number(work.fee_rate))}</dd></>}
                  {work.installments && <><dt>{t('installments')}</dt><dd>{work.installments === 1 ? t('oneInstallment') : `${number(work.installments)} ${t('installmentsWord')}`}</dd></>}
                </dl>
              )}
            </div>
          )}
        {work.size_m2 !== null && <p className="muted small" style={{ margin: '10px 0 0' }}>{p('ownArea')}: <span className="ltr">{number(Number(work.size_m2))}</span> {p('sqm')}</p>}
      </GroupBox>
      {work.past_bureaus.length > 0 && (
        <GroupBox icon="clock" title={p('earlier')} columns={0}>
          <div className="col" style={{ gap: 8 }}>
            {work.past_bureaus.map((b, i) => (
              <div key={i} className="row">
                <span className="grow"><BureauName b={b.bureau} />{b.note && <span className="muted small"> · {b.note}</span>}</span>
                <span className="ltr muted">{b.from ?? '…'} – {b.to}</span>
              </div>
            ))}
          </div>
        </GroupBox>
      )}
      {failBox}
      {open === 'edit' && <WorkDialog project={project} kind={work.tax_kind} work={work} onClose={() => setOpen(null)} />}
      {open === 'move' && <MoveDialog project={project} work={work} onClose={() => setOpen(null)} />}
      {open === 'remove' && (
        <MessageBox kind="warning" title={p('removeWork')} onClose={() => setOpen(null)}
          buttons={[{ label: p('removeWork'), primary: true, onClick: () => void remove() }, { label: t('cancel'), focus: true, onClick: () => setOpen(null) }]}>
          <p>{p('removeWorkText')}</p>
          <p><b>{p(work.tax_kind)}</b> · <BureauName b={work.bureau} /></p>
        </MessageBox>
      )}
    </div>
  );
}

/** Adds a work to the project, or changes one. */
export function WorkDialog({ project, kind, work, onClose }: { project: Project; kind: TaxKind; work?: ProjectWorkFull; onClose: () => void }) {
  const { t, number } = useI18n();
  const p = useProjectText();
  const w = useTaxText();
  const toast = useToast();
  const refresh = useProjectRefresh();
  const { run, errors, setErrors, clear, busy, failBox } = useProjectSave();
  const tables = useAreaTaxTables();
  const [bureau, setBureau] = useState<BureauRef | null>(work?.bureau ?? null);
  const [v, setV] = useState({
    started_on: work ? work.started_on ?? '' : todayIso(), size_m2: num(work?.size_m2), tax: num(work?.tax), tax_manual: !!work?.tax_reason, tax_reason: work?.tax_reason ?? '',
    currency: work?.currency ?? 'IQD', project_cost: num(work?.project_cost), supervision_fee: num(work?.supervision_fee), fee_rate: num(work?.fee_rate), installments: work?.installments ? String(work.installments) : '1',
  });
  const set = (change: Partial<typeof v>) => { setV((old) => ({ ...old, ...change })); clear(...Object.keys(change)); };
  const rates = work?.tax_rates ?? ratesOf(tables.data, kind);
  const byArea = kind !== 'supervision';
  const area = Number(v.size_m2 || project.size_m2) || 0;
  const calculated = rates ? calculateTax(area, rates).tax : null;
  const fixed = !!work && (work.payments_count > 0 || work.past_bureaus.length > 0 || project.staff.some((s) => s.work_id === work.id));
  const n = (x: string) => (x === '' ? null : Number(x));

  const save = async () => {
    if (busy) return;
    if (!bureau) return setErrors({ bureau_id: p('chooseBureau') });
    const body = {
      ...(work ? {} : { tax_kind: kind }), bureau_id: bureau.id, started_on: v.started_on || null, size_m2: n(v.size_m2), currency: v.currency, installments: n(v.installments),
      project_cost: n(v.project_cost), supervision_fee: n(v.supervision_fee), fee_rate: n(v.fee_rate), tax: byArea && !v.tax_manual ? null : n(v.tax),
      ...(byArea ? { tax_manual: v.tax_manual, tax_reason: v.tax_reason || null } : {}),
    };
    const path = `/projects/${project.id}/works`;
    const done = await run(() => (work ? api.put<Single<Project>>(`${path}/${work.id}`, body) : api.post<Single<Project>>(path, body)), () => void save());
    if (!done) return;
    await refresh(done.data);
    toast(t('saved'));
    onClose();
  };
  const amount = (key: 'project_cost' | 'supervision_fee' | 'tax', label: string, required = false) => (
    <TextField label={label} required={required} ltr inputMode="decimal" maxLength={22} value={formatAmount(v[key])} error={errors[key]} onValue={(x) => set({ [key]: digits(formatAmount(x)) })} />
  );

  return (
    <Dialog title={p(kind)} subtitle={`${project.code} · ${project.name}`} icon={WORK_ICON[kind]} width={640} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="form-grid cols-2">
        {fixed ? (
          <div className="span-2 col" style={{ gap: 4 }}><div className="owner-card" style={{ padding: '8px 12px' }}><Icon name="building" size={16} /><BureauName b={work.bureau} /></div><span className="muted small">{p('bureauFixed')}</span></div>
        ) : <BureauSearch label={t('bureau')} required value={bureau?.id ?? null} shown={bureau} error={errors.bureau_id} onValue={(_, ref) => { setBureau(ref); clear('bureau_id'); }} fieldClass="span-2" />}
        <DateField label={p('sinceDate')} value={v.started_on} onValue={(started_on) => set({ started_on })} error={errors.started_on} />
        {byArea ? (
          <>
            <TextField label={`${p('ownArea')} (${p('sqm')})`} ltr inputMode="decimal" maxLength={13} value={v.size_m2} placeholder={num(project.size_m2)} error={errors.size_m2} onValue={(x) => set({ size_m2: digits(x) })} />
            <div className="span-2 p-duebox"><span className="grow">{w('due')}</span><b className="ltr">{number(v.tax_manual ? Number(v.tax) || 0 : calculated ?? 0)} IQD</b></div>
            <div className="span-2"><Checkbox label={w('byHand')} checked={v.tax_manual} onValue={(on) => set({ tax_manual: on, tax: on && calculated !== null ? String(calculated) : v.tax })} /></div>
            {v.tax_manual && amount('tax', `${w('due')} (IQD)`, true)}
            {v.tax_manual && <TextField label={w('reason')} required maxLength={255} value={v.tax_reason} error={errors.tax_reason} onValue={(tax_reason) => set({ tax_reason })} />}
          </>
        ) : (
          <>
            {amount('tax', t('supervisionTax'))}
            {amount('project_cost', t('projectCost'))}
            {amount('supervision_fee', t('supervisionFee'))}
            <TextField label={t('feeRate')} ltr inputMode="decimal" maxLength={7} value={v.fee_rate} error={errors.fee_rate} onValue={(x) => set({ fee_rate: digits(x) })} />
            <SelectField label={t('currency')} value={v.currency} error={errors.currency} disabled={(work?.payments_count ?? 0) > 0} onValue={(c) => set({ currency: c as 'IQD' | 'USD' })} options={['IQD', 'USD'].map((c) => ({ value: c, label: c }))} />
            <SelectField label={t('installments')} value={v.installments} error={errors.installments} placeholder="—" onValue={(installments) => set({ installments })}
              options={[1, 2, 3, 4, 6, 12].map((x) => ({ value: String(x), label: x === 1 ? t('oneInstallment') : `${x} ${t('installmentsWord')}` }))} />
          </>
        )}
      </div>
      {failBox}
    </Dialog>
  );
}

/** Another bureau takes the work over. The tax is not paid again, and the earlier bureau stays in the history. */
function MoveDialog({ project, work, onClose }: { project: Project; work: ProjectWorkFull; onClose: () => void }) {
  const { t } = useI18n();
  const p = useProjectText();
  const w = useTaxText();
  const toast = useToast();
  const refresh = useProjectRefresh();
  const { run, errors, setErrors, clear, busy, failBox } = useProjectSave();
  const [bureau, setBureau] = useState<BureauRef | null>(null);
  const [on, setOn] = useState(todayIso());
  const [note, setNote] = useState('');
  const leaving = project.staff.filter((s) => s.working && s.work_id === work.id);
  const save = async () => {
    if (busy) return;
    if (!bureau) return setErrors({ bureau_id: p('chooseBureau') });
    const done = await run(() => api.post<Single<Project>>(`/projects/${project.id}/works/${work.id}/move`, { bureau_id: bureau.id, moved_on: on || null, note: note || null }), () => void save());
    if (!done) return;
    await refresh(done.data);
    toast(t('saved'));
    onClose();
  };
  return (
    <Dialog title={p('move')} subtitle={`${project.code} · ${p(work.tax_kind)}`} icon="building" iconTone="amber" width={560} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} onClick={() => void save()}>{p('moveButton')}</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <div className="owner-card" style={{ padding: '10px 14px' }}>
          <Icon name="building" size={18} /><span className="grow"><BureauName b={work.bureau} /></span>
          <span className="small">{w('left')}: <b><Money v={work.remaining} c={work.currency} /></b></span>
        </div>
        <div className="form-grid cols-2">
          <BureauSearch label={p('newBureau')} required value={bureau?.id ?? null} shown={bureau} error={errors.bureau_id} onValue={(_, ref) => { setBureau(ref); clear('bureau_id'); }} fieldClass="span-2" />
          <DateField label={p('movedOn')} required value={on} onValue={(d) => { setOn(d); clear('moved_on'); }} error={errors.moved_on} />
          <TextField label={p('why')} maxLength={255} value={note} onValue={setNote} error={errors.note} />
        </div>
        <div className="note-box"><Icon name="info" size={15} /><span>{p('moveText')}</span></div>
        {leaving.length > 0 && <div className="dup-box" role="status"><span className="row"><Icon name="alert" size={15} /><span>{p('moveStaff')} <b>{leaving.map((s) => s.engineer.full_name).join(' · ')}</b></span></span></div>}
      </div>
      {failBox}
    </Dialog>
  );
}
