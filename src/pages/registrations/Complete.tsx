import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { formatAmount } from '../payments/amount';
import { today } from '../payments/common';
import { Button, Checkbox, Chip, DateField, Segmented, TextArea, TextField } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { GroupBox, NavItem } from '../../ui/layout';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, SectionTitle, SideLayout, useToast } from '../../ui/popups';
import { formPayload, newPaper, toForm, useKeuNumber, useRefreshRegistrations, useSamePerson, type Registration } from './api';
import { digits, FORM_SECS, FormFields, formSection, missing, PaperFile, PhotoField, type Errors, type FormSec } from './FormFields';
import { useFormState } from './useFormState';
import { useRgText, type RgKey } from './text';

type Sec = 'approval' | FormSec | 'more';
export type Registered = { engineer_id: number; keu_id: number; full_name: string };

const APPROVAL = ['keu_id', 'keu_again', 'approved_on', 'join_date', 'committee_note'];
const MORE = ['name_en', 'gender', 'birthdate', 'nationality_id', 'id_type_id', 'national_id', 'asaish_code', 'email', 'city_id', 'work_type_id', 'sub_field_id', 'languages', 'languages_other'];
const sectionOf = (field: string): Sec => (APPROVAL.includes(field) || field.startsWith('payment') ? 'approval' : MORE.includes(field) ? 'more' : formSection(field));

const NO_MORE = { name_en: '', gender: '', birthdate: '', nationality_id: '', id_type_id: '', national_id: '', asaish_code: '', email: '', city_id: '', work_type_id: '', sub_field_id: '', languages_other: '' };
const IDS = ['gender', 'nationality_id', 'id_type_id', 'city_id', 'work_type_id', 'sub_field_id'];

/** The signed form came back: the KEU number, the rest of the details, and the person becomes a member. */
export function CompleteDialog({ r, onClose, onDone, onReject }: { r: Registration; onClose: () => void; onDone: (x: Registered) => void; onReject: () => void }) {
  const w = useRgText();
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const L = useLookups();
  const queryClient = useQueryClient();
  const refresh = useRefreshRegistrations();
  const [start] = useState(() => toForm(r));
  const f = useFormState(start, r.id, onClose);
  const { v, errors } = f;
  const [sec, setSec] = useState<Sec>('approval');
  const [a, setA] = useState({ keu: '', again: '', approved_on: today(), join_date: today(), note: r.committee_note ?? '' });
  const [m, setM] = useState(NO_MORE);
  const [languages, setLanguages] = useState<number[]>([]);
  const mayPay = can('payments.engineers.create');
  const receipt = v.papers.find((p) => p.kind === 'receipt');
  const feeType = L.list('payment-types').find((x) => x.system_key === 'engineer_registration');
  const [fee, setFee] = useState(() => ({
    on: mayPay, amount: feeType?.default_amount ? formatAmount(String(Number(feeType.default_amount))) : '', currency: feeType?.default_currency ?? 'IQD' as 'IQD' | 'USD',
    receipt_no: receipt?.doc_no ?? '', paid_on: receipt?.doc_date || today(),
  }));
  const same = useSamePerson(v, r.id);

  const clear = (...keys: string[]) => f.setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !keys.includes(k))));
  const setApproval = (p: Partial<typeof a>, ...keys: string[]) => { setA({ ...a, ...p }); f.touch(); clear(...keys); };
  const setMore = (k: keyof typeof NO_MORE) => (x: string) => { setM((old) => ({ ...old, [k]: x })); f.touch(); clear(k); };
  const setPay = (p: Partial<typeof fee>, ...keys: string[]) => { setFee({ ...fee, ...p }); f.touch(); clear(...keys.map((k) => 'payment.' + k)); };
  // A specialisation belongs to its field.
  useEffect(() => { setM((old) => ({ ...old, sub_field_id: '' })); }, [v.field_id]);

  const number = useKeuNumber(a.keu);
  const taken = number.answer?.used_by ?? null;
  const free = number.answer?.free === true;
  const differ = a.again !== '' && a.again.length >= a.keu.length && a.again !== a.keu;
  const ready = free && a.again === a.keu;
  const fieldId = Number(v.field_id) || null;
  const hasSpecs = L.list('fields').some((x) => x.parent_id === fieldId && fieldId !== null);

  const register = () => {
    const found: Errors = missing(v, w('required'));
    if (!a.approved_on) found.approved_on = w('required');
    if (!a.join_date) found.join_date = w('required');
    if (mayPay && fee.on) {
      if (!Number(fee.amount.replace(/,/g, ''))) found['payment.amount'] = w('required');
      if (!fee.paid_on) found['payment.paid_on'] = w('required');
      if (!fee.receipt_no.trim()) found['payment.receipt_no'] = w('required');
    }
    const first = Object.keys(found)[0];
    if (first) {
      f.setErrors(found);
      setSec(sectionOf(first));
      return toast(t('fixErrors'), 'bad');
    }
    void f.attempt(async () => {
      const values = await f.files(r.id, v);
      const more = Object.fromEntries(Object.entries(m).map(([k, x]) => [k, x.trim() === '' ? null : IDS.includes(k) ? Number(x) : x.trim()]));
      const done = (await api.post<Single<{ engineer_id: number; keu_id: number; registration: Registration }>>(`/registrations/${r.id}/complete`, {
        ...formPayload(values), ...more, languages, keu_id: Number(a.keu), approved_on: a.approved_on, join_date: a.join_date, committee_note: a.note.trim() || null,
        ...(mayPay && fee.on ? { payment: { amount: Number(fee.amount.replace(/,/g, '')), currency: fee.currency, paid_on: fee.paid_on, receipt_no: fee.receipt_no.trim() } } : {}),
      })).data;
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ['engineers'] }), queryClient.invalidateQueries({ queryKey: ['payments'] })]);
      // A university typed for the first time joins the list.
      void queryClient.invalidateQueries({ queryKey: ['lookups'] });
      onDone({ engineer_id: done.engineer_id, keu_id: done.keu_id, full_name: done.registration.full_name });
    }, (field) => setSec(sectionOf(field)), register);
  };

  const secs: [Sec, IconName, RgKey, RgKey][] = [['approval', 'stamp', 'cApproval', 'cApprovalH'], ...FORM_SECS, ['more', 'user', 'cMore', 'cMoreH']];
  const cur = secs.find((s) => s[0] === sec)!;
  const count = (k: Sec) => {
    const bad = Object.keys(errors).filter((x) => sectionOf(x) === k).length;
    if (bad) return <Chip tone="bad">{bad}</Chip>;
    return k === 'approval' && ready ? <Icon name="check" size={14} /> : k === 'edu' ? v.degrees.length : k === 'docs' ? v.papers.length : undefined;
  };
  const signed = v.papers.find((p) => p.kind === 'signed');
  const setSigned = (p: Pick<ReturnType<typeof newPaper>, 'document' | 'file'>) => f.set({
    papers: signed ? v.papers.map((x) => (x === signed ? { ...x, ...p } : x)) : [...v.papers, { ...newPaper('signed'), ...p }],
  });
  const more = (k: keyof typeof NO_MORE) => ({ value: m[k], onValue: setMore(k), error: errors[k] });

  return (
    <Dialog icon="userplus" iconTone="green" title={r.full_name} width={1000} height={800} bare closeOnOverlay={false} onClose={f.requestClose}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (ready) register(); } }}
      subtitle={<span className="row" style={{ gap: 6, marginTop: 2 }}><span className="ltr">{r.form_no}</span><Chip tone="warn">{w('waiting')}</Chip>{ready && <Chip tone="ok">KEU {a.keu}</Chip>}</span>}
      footer={<>
        <Button icon="void" disabled={f.busy} onClick={onReject}>{w('rejected')}</Button><span className="grow" />
        <Button onClick={f.requestClose} disabled={f.busy}>{w('cancel')}</Button>
        <Button variant="primary" icon="check" busy={f.busy} disabled={!ready} onClick={register}>{w('register')}</Button>
      </>}>
      <SideLayout mainRef={f.mainRef} nav={secs.map(([k, icon, l]) => <NavItem key={k} icon={icon} label={w(l)} active={sec === k} onClick={() => setSec(k)} count={count(k)} />)}>
        <SectionTitle icon={cur[1]} title={w(cur[2])} hint={w(cur[3])} />
        <fieldset className="form-fieldset" disabled={f.busy}>
          {r.needs_reprint && sec === 'approval' && <div className="dup-box" role="status"><span className="row"><Icon name="alert" size={16} /><b>{w('reprint')}</b></span><span>{w('hintReprint')}</span></div>}
          {sec === 'approval' && (
            <div className="eg">
              <div className="eg-col">
                <GroupBox title={w('keu')} icon="idcard" columns={2}>
                  <TextField label={w('keu')} required ltr autoFocus className="rg-keu" value={a.keu} onValue={(x) => setApproval({ keu: digits(x).slice(0, 9) }, 'keu_id')}
                    error={errors.keu_id ?? (taken ? w('keuTaken', { n: taken.full_name }) : undefined)}
                    hint={free ? `✓ ${w('keuFree')}` : a.keu && !number.answer ? w('keuCheck') : number.next ? w('nextNo', { n: number.next }) : undefined} />
                  <TextField label={w('keuAgain')} required ltr className="rg-keu" value={a.again} onValue={(x) => setApproval({ again: digits(x).slice(0, 9) })}
                    onPaste={(e) => e.preventDefault()} error={differ ? w('keuDiffer') : undefined} />
                  <div className="note-box" style={{ gridColumn: '1 / -1' }}><Icon name="lock" size={15} /><span>{w('keuLock')}</span></div>
                </GroupBox>
                <GroupBox title={w('cApproval')} icon="stamp" columns={2}>
                  <DateField label={w('apprDate')} required value={a.approved_on} onValue={(x) => setApproval({ approved_on: x }, 'approved_on')} error={errors.approved_on} />
                  <DateField label={w('joinDate')} required value={a.join_date} onValue={(x) => setApproval({ join_date: x }, 'join_date')} error={errors.join_date} />
                  <TextArea label={w('committee')} rows={2} value={a.note} onValue={(x) => setApproval({ note: x }, 'committee_note')} error={errors.committee_note} fieldClass="rg-span" />
                </GroupBox>
                <GroupBox title={w('fee')} icon="money" columns={mayPay && fee.on ? 2 : 0}
                  extra={mayPay && <Checkbox label={w('feeRecord')} checked={fee.on} onValue={(on) => setPay({ on }, 'amount', 'paid_on', 'receipt_no')} />}>
                  {!mayPay ? <span className="muted small">{w('feeNo')}</span> : !fee.on ? <span className="muted small">—</span> : (
                    <>
                      <TextField label={w('feeAmount')} required ltr inputMode="decimal" value={fee.amount} onValue={(x) => setPay({ amount: formatAmount(x) }, 'amount')} error={errors['payment.amount']} hint={w('feeAmountHint')} />
                      <div className="field"><span>{w('feeCur')}</span><Segmented label={w('feeCur')} value={fee.currency} onValue={(currency) => setPay({ currency })} options={[{ value: 'IQD', label: 'IQD' }, { value: 'USD', label: 'USD' }]} /></div>
                      <TextField label={w('receiptNo')} required ltr value={fee.receipt_no} onValue={(x) => setPay({ receipt_no: x }, 'receipt_no')} error={errors['payment.receipt_no']} maxLength={50} />
                      <DateField label={w('receiptDate')} required value={fee.paid_on} onValue={(x) => setPay({ paid_on: x }, 'paid_on')} error={errors['payment.paid_on']} />
                    </>
                  )}
                </GroupBox>
              </div>
              <div className="eg-col">
                <GroupBox title={w('gPhoto')} icon="image" columns={0} className="eg-photo"><PhotoField v={v} set={f.set} /></GroupBox>
                <GroupBox title={w('signed')} icon="scanner" columns={0} className="eg-photo">
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}><PaperFile paper={signed ?? { document: null, file: null }} name={w('signed')} onChange={setSigned} /></div>
                </GroupBox>
              </div>
            </div>
          )}
          {(sec === 'general' || sec === 'edu' || sec === 'docs') && <FormFields sec={sec} v={v} set={f.set} errors={errors} same={same} />}
          {sec === 'more' && (
            <div className="form-grid cols-2" style={{ padding: 0 }}>
              <TextField label={w('nameEn')} ltr {...more('name_en')} />
              <div className="field"><span>{w('gender')}</span><Segmented label={w('gender')} value={m.gender} onValue={setMore('gender')} options={[{ value: '1', label: w('male') }, { value: '2', label: w('female') }]} /></div>
              <DateField label={w('birthdate')} {...more('birthdate')} />
              <LookupPicker label={w('nat')} type="nationalities" {...more('nationality_id')} />
              <LookupPicker label={w('idType')} type="id-types" {...more('id_type_id')} />
              <TextField label={w('idNo')} ltr {...more('national_id')} />
              <TextField label={w('asaish')} ltr {...more('asaish_code')} />
              <TextField label={w('email')} ltr {...more('email')} />
              <LookupPicker label={w('city')} type="cities" {...more('city_id')} />
              <LookupPicker label={w('workType')} type="work-types" {...more('work_type_id')} />
              {hasSpecs && <LookupPicker label={w('spec')} type="fields" {...more('sub_field_id')} filter={(x) => x.parent_id === fieldId} parentId={fieldId} />}
              <div className="field span-2"><span>{w('langs')}</span>
                <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>{L.options('languages').map((l) => (
                  <Checkbox key={l.value} label={l.label} checked={languages.includes(Number(l.value))} onValue={(on) => { f.touch(); setLanguages(on ? [...languages, Number(l.value)] : languages.filter((x) => x !== Number(l.value))); }} />
                ))}</div>
              </div>
              <TextField label={t('languagesOther')} {...more('languages_other')} fieldClass="span-2" />
            </div>
          )}
        </fieldset>
      </SideLayout>
      {f.boxes}
    </Dialog>
  );
}
