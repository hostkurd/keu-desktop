import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Engineer, Membership, Payment } from '../../lib/types';
import { keys, useDoc, useDocs, useDocument, useShortcut } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonGroup } from '../../shell/ribbon';
import { Button, Checkbox, Chip, DateField, Empty, Segmented, SelectField, Spinner, TextArea, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { Avatar, Card, FormSection, NavItem } from '../../ui/layout';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, useToast } from '../../ui/popups';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/** Form values: ids as strings, '' for "not set". */
type Values = {
  keu_id: string; first_name: string; second_name: string; third_name: string; last_name: string; gender: string;
  birthdate: string; birthdate_estimated: boolean; blood_group: string; nationality_id: string; id_type_id: string;
  national_id: string; asaish_code: string; phone: string; email: string; address: string; city_id: string; branch_id: string;
  university_id: string; field_id: string; sub_field_id: string; graduation_year: string; rank_id: string; work_type_id: string;
  organization_id: string; join_date_suly: string; iraqi_id: string; join_date_iraq: string; languages: string[];
  languages_other: string; deceased: boolean; deceased_on: string; blacklisted: boolean; blacklist_reason: string;
};

const EMPTY: Values = {
  keu_id: '', first_name: '', second_name: '', third_name: '', last_name: '', gender: '', birthdate: '',
  birthdate_estimated: false, blood_group: '', nationality_id: '', id_type_id: '', national_id: '', asaish_code: '',
  phone: '', email: '', address: '', city_id: '', branch_id: '', university_id: '', field_id: '', sub_field_id: '',
  graduation_year: '', rank_id: '', work_type_id: '', organization_id: '', join_date_suly: '', iraqi_id: '',
  join_date_iraq: '', languages: [], languages_other: '', deceased: false, deceased_on: '', blacklisted: false,
  blacklist_reason: '',
};

const INT_FIELDS: (keyof Values)[] = ['keu_id', 'gender', 'nationality_id', 'id_type_id', 'city_id', 'branch_id', 'university_id',
  'field_id', 'sub_field_id', 'graduation_year', 'rank_id', 'work_type_id', 'organization_id'];

function toValues(e: Engineer): Values {
  const out = { ...EMPTY };
  for (const key of Object.keys(EMPTY) as (keyof Values)[]) {
    const value = (e as unknown as Record<string, unknown>)[key];
    if (key === 'languages') out.languages = e.languages.map(String);
    else if (typeof EMPTY[key] === 'boolean') (out as Record<string, unknown>)[key] = Boolean(value);
    else (out as Record<string, unknown>)[key] = value === null || value === undefined ? '' : String(value);
  }
  return out;
}

/** The whole form for the API: empty values as null, ids as numbers. */
function toPayload(v: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(v)) {
    if (typeof value === 'boolean') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.map(Number);
    else if (value.trim() === '') out[key] = null;
    else out[key] = INT_FIELDS.includes(key as keyof Values) ? Number(value) : value.trim();
  }
  return out;
}

type Section = 'info' | 'bureaus' | 'payments';

export function EngineerFormPage() {
  const { id } = useParams();
  const isNew = id === undefined || id === 'new';
  const engineerId = Number(id);
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const { path } = useDoc();
  const { open, close } = useDocs();
  const toast = useToast();
  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLDivElement>(null);
  const editable = isNew ? can('engineers.create') : can('engineers.edit');

  const [values, setValues] = useState<Values>(EMPTY);
  const [initial, setInitial] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState<Section>('info');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const engineer = useQuery({
    queryKey: ['engineer', engineerId],
    queryFn: () => api.get<Single<Engineer>>(`/engineers/${engineerId}`).then((r) => r.data),
    enabled: !isNew,
  });
  const nextId = useQuery({
    queryKey: ['engineers', 'next-keu-id'],
    queryFn: () => api.get<Single<{ keu_id: number }>>('/engineers/next-keu-id').then((r) => r.data.keu_id),
    enabled: isNew && can('engineers.create'),
    staleTime: 0,
  });

  useEffect(() => {
    if (engineer.data) {
      const v = toValues(engineer.data);
      setValues(v);
      setInitial(v);
    }
  }, [engineer.data]);
  useEffect(() => {
    if (isNew && nextId.data && values.keu_id === '') {
      setValues((v) => ({ ...v, keu_id: String(nextId.data) }));
      setInitial((v) => ({ ...v, keu_id: String(nextId.data) }));
    }
  }, [isNew, nextId.data, values.keu_id]);

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(initial), [values, initial]);
  const fullName = [values.first_name, values.second_name, values.third_name, values.last_name].filter(Boolean).join(' ');
  useDocument(isNew ? t('addEngineer') : `${engineer.data?.keu_id ?? '…'} · ${engineer.data?.full_name ?? ''}`, isNew ? 'userplus' : 'user', dirty);

  const set = <K extends keyof Values>(key: K) => (value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors(({ [key]: _, ...rest }) => rest);
  };
  const err = (key: keyof Values) => errors[key];

  const save = async (thenNew = false) => {
    if (!editable || saving) return;
    setSaving(true);
    try {
      const payload = toPayload(values);
      const saved = isNew
        ? await api.post<Single<Engineer>>('/engineers', payload)
        : await api.put<Single<Engineer>>(`/engineers/${engineerId}`, payload);
      await queryClient.invalidateQueries({ queryKey: ['engineers'] });
      queryClient.setQueryData(['engineer', saved.data.id], saved.data);
      setErrors({});
      toast(`${t('saved')}: ${saved.data.keu_id} · ${saved.data.full_name}`);
      if (thenNew) {
        setValues(EMPTY);
        setInitial(EMPTY);
        void nextId.refetch();
        if (!isNew) open('/engineers/new');
      } else if (isNew) {
        // The new record gets its own tab; this "new" tab closes.
        setInitial(values);
        open(`/engineers/${saved.data.id}`);
        setTimeout(() => close(path, true), 0);
      } else {
        const v = toValues(saved.data);
        setValues(v);
        setInitial(v);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(e.errors)) found[key] = e.field(key) ?? '';
        setErrors(found);
        setSection('info');
        mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        toast(Object.values(found).find(Boolean) ?? e.message, 'bad');
      } else {
        toast(e instanceof ApiError ? e.message : t('error'), 'bad');
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/engineers/${engineerId}`);
      await queryClient.invalidateQueries({ queryKey: ['engineers'] });
      toast(t('deleted'));
      close(path, true);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  useShortcut(keys.ctrl('s'), () => void save(), editable);

  if (!isNew && engineer.isLoading) return <div className="empty grow"><Spinner size={24} /></div>;
  if (!isNew && engineer.error) return <div className="empty grow">{engineer.error.message}</div>;

  const fieldId = Number(values.field_id) || null;
  const errorCount = Object.values(errors).filter(Boolean).length;
  const e = engineer.data;
  const ro = !editable;

  return (
    <div className="doc">
      <Ribbon>
        <RibbonGroup label={t('record')}>
          <RibbonButton icon="save" label={t('save')} onClick={() => void save()} disabled={!editable || saving} shortcut="Ctrl+S" />
          <RibbonButton icon="userplus" label={t('saveAndNew2')} onClick={() => void save(true)} disabled={!editable || saving} />
          <RibbonButton icon="undo" tone="gray" label={t('undoChanges2')} onClick={() => { setValues(initial); setErrors({}); }} disabled={!dirty} />
          <RibbonButton icon="trash" tone="red" label={t('delete')} onClick={() => setConfirmDelete(true)} disabled={isNew || !can('engineers.delete')} />
        </RibbonGroup>
        <RibbonGroup label={t('selectedEngineer')}>
          <RibbonButton icon="money" tone="green" label={t('newPayment2')} onClick={() => open('/payments')} disabled={isNew || !can('payments.engineers.create')} />
          <RibbonButton icon="building" tone="violet" label={t('engineerBureaus')} onClick={() => setSection('bureaus')} disabled={isNew || !can('bureaus.view')} />
        </RibbonGroup>
        <RibbonGroup label={t('navigate')}>
          <RibbonButton icon="list" label={t('engineersList2')} onClick={() => open('/engineers')} />
        </RibbonGroup>
      </Ribbon>

      <div className="doc-head">
        <Avatar name={fullName || '+'} size={60} />
        <div className="col grow" style={{ gap: 6 }}>
          <span style={{ fontSize: 18, fontWeight: 700 }}>{fullName || t('addEngineer')}</span>
          <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <span className="muted">KEU</span>
            <input
              className={`input ${err('keu_id') ? 'invalid' : ''}`}
              aria-label={t('keuId')}
              value={values.keu_id}
              readOnly={ro}
              onChange={(ev) => set('keu_id')(ev.target.value.replace(/\D/g, ''))}
              dir="ltr"
              style={{ width: 96, height: 28, fontWeight: 700, textAlign: 'center' }}
            />
            {err('keu_id') && <span className="small" style={{ color: 'var(--c-red)' }}>{err('keu_id')}</span>}
            {values.deceased ? <Chip>{t('deceased')}</Chip> : values.blacklisted ? <Chip tone="bad">{t('blacklisted')}</Chip> : <Chip tone="ok">{t('active')}</Chip>}
            {dirty && <Chip tone="warn">{t('unsaved')}</Chip>}
            {ro && <Chip tone="info">{t('readOnly')}</Chip>}
          </span>
        </div>
        {e && <span className="muted small">{t('lastChange')}: <span className="ltr">{e.updated_at ?? e.created_at}</span></span>}
      </div>

      <div className="doc-body">
        <nav className="doc-nav" aria-label={t('sections')}>
          <NavItem icon="idcard" label={t('mainInfo')} active={section === 'info'} onClick={() => setSection('info')} count={errorCount > 0 ? <Chip tone="bad">{errorCount}</Chip> : undefined} />
          {!isNew && can('bureaus.view') && <NavItem icon="building" label={t('engineerBureaus')} active={section === 'bureaus'} onClick={() => setSection('bureaus')} />}
          {!isNew && can('payments.engineers.view') && <NavItem icon="money" label={t('payments')} active={section === 'payments'} onClick={() => setSection('payments')} />}
        </nav>

        <div ref={mainRef} className="doc-main">
          {section === 'info' && (
            <>
              <FormSection title={t('personal')} icon="user">
                <TextField label={t('firstName')} required value={values.first_name} onValue={set('first_name')} error={err('first_name')} readOnly={ro} />
                <TextField label={t('secondName')} value={values.second_name} onValue={set('second_name')} error={err('second_name')} readOnly={ro} />
                <TextField label={t('thirdName')} value={values.third_name} onValue={set('third_name')} error={err('third_name')} readOnly={ro} />
                <TextField label={t('lastName')} value={values.last_name} onValue={set('last_name')} error={err('last_name')} readOnly={ro} />
                <div className="field">
                  <span>{t('gender')}</span>
                  <Segmented label={t('gender')} value={values.gender} onValue={ro ? () => {} : set('gender')} options={[{ value: '1', label: t('male') }, { value: '2', label: t('female') }]} />
                </div>
                <DateField label={t('birthdate')} value={values.birthdate} onValue={set('birthdate')} error={err('birthdate')} disabled={ro} />
                <SelectField label={t('bloodGroup')} value={values.blood_group} onValue={set('blood_group')} placeholder="—" options={BLOOD_GROUPS.map((b) => ({ value: b, label: b }))} disabled={ro} />
                <LookupPicker label={t('nationality')} type="nationalities" value={values.nationality_id} onValue={set('nationality_id')} error={err('nationality_id')} disabled={ro} />
                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <Checkbox label={t('birthdateEstimated')} checked={values.birthdate_estimated} onValue={set('birthdate_estimated')} disabled={ro} />
                </div>
                <LookupPicker label={t('idType')} type="id-types" value={values.id_type_id} onValue={set('id_type_id')} disabled={ro} />
                <TextField label={t('nationalId')} value={values.national_id} onValue={set('national_id')} error={err('national_id')} ltr readOnly={ro} />
                <TextField label={t('asaishCode')} value={values.asaish_code} onValue={set('asaish_code')} error={err('asaish_code')} ltr readOnly={ro} />
              </FormSection>

              <FormSection title={t('education')} icon="grad">
                <LookupPicker label={t('field')} required type="fields" value={values.field_id} error={err('field_id')} disabled={ro}
                  filter={(f) => !f.parent_id} onValue={(v) => setValues((x) => ({ ...x, field_id: v, sub_field_id: '' }))} />
                <LookupPicker label={t('subField')} type="fields" value={values.sub_field_id} onValue={set('sub_field_id')} error={err('sub_field_id')}
                  disabled={ro || fieldId === null} filter={(f) => fieldId !== null && f.parent_id === fieldId} parentId={fieldId} />
                <LookupPicker label={t('university')} type="universities" value={values.university_id} onValue={set('university_id')} error={err('university_id')} disabled={ro} />
                <TextField label={t('graduationYear')} value={values.graduation_year} onValue={(v) => set('graduation_year')(v.replace(/\D/g, '').slice(0, 4))} error={err('graduation_year')} ltr readOnly={ro} />
                <LookupPicker label={t('rank')} type="engineer-ranks" value={values.rank_id} onValue={set('rank_id')} error={err('rank_id')} disabled={ro} />
                <LookupPicker label={t('workType')} type="work-types" value={values.work_type_id} onValue={set('work_type_id')} disabled={ro} />
                <LookupPicker label={t('organization')} type="organizations" value={values.organization_id} onValue={set('organization_id')} disabled={ro} fieldClass="span-2" />
              </FormSection>

              <FormSection title={t('contact')} icon="phone">
                <TextField label={t('phone')} value={values.phone} onValue={set('phone')} error={err('phone')} ltr readOnly={ro} />
                <TextField label={t('emailAddress')} value={values.email} onValue={set('email')} error={err('email')} ltr readOnly={ro} />
                <LookupPicker label={t('branch')} type="branches" value={values.branch_id} onValue={set('branch_id')} error={err('branch_id')} disabled={ro} />
                <LookupPicker label={t('city')} type="cities" value={values.city_id} onValue={set('city_id')} error={err('city_id')} disabled={ro} />
                <TextField label={t('address')} value={values.address} onValue={set('address')} error={err('address')} readOnly={ro} fieldClass="span-2" />
                <div className="field span-3">
                  <span>{t('languages')}</span>
                  <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                    {lookups.options('languages').map((l) => {
                      const on = values.languages.includes(l.value);
                      return (
                        <button key={l.value} type="button" className={`chip ${on ? 'info' : 'mute'}`} aria-pressed={on} disabled={ro}
                          onClick={() => set('languages')(on ? values.languages.filter((x) => x !== l.value) : [...values.languages, l.value])}>
                          {on && <Icon name="check" size={12} />}{l.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <TextField label={t('languagesOther')} value={values.languages_other} onValue={set('languages_other')} readOnly={ro} fieldClass="span-3" />
              </FormSection>

              <FormSection title={t('membership')} icon="idcard">
                <DateField label={t('joinDateSuly')} value={values.join_date_suly} onValue={set('join_date_suly')} error={err('join_date_suly')} disabled={ro} />
                <TextField label={t('iraqiId')} value={values.iraqi_id} onValue={set('iraqi_id')} error={err('iraqi_id')} ltr readOnly={ro} />
                <DateField label={t('joinDateIraq')} value={values.join_date_iraq} onValue={set('join_date_iraq')} error={err('join_date_iraq')} disabled={ro} />
                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <Checkbox label={t('deceased')} checked={values.deceased} onValue={set('deceased')} disabled={ro} />
                </div>
                {values.deceased && <DateField label={t('deceasedOn')} value={values.deceased_on} onValue={set('deceased_on')} error={err('deceased_on')} disabled={ro} />}
                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <Checkbox label={t('blacklisted')} checked={values.blacklisted} onValue={set('blacklisted')} disabled={ro} />
                </div>
                {values.blacklisted && <TextArea label={t('blacklistReason')} value={values.blacklist_reason} onValue={set('blacklist_reason')} error={err('blacklist_reason')} readOnly={ro} fieldClass="span-3" />}
              </FormSection>
            </>
          )}
          {section === 'bureaus' && !isNew && <EngineerBureaus engineerId={engineerId} />}
          {section === 'payments' && !isNew && <EngineerPayments engineerId={engineerId} />}
        </div>
      </div>

      <div className="doc-foot">
        {errorCount > 0 && (
          <span className="row small" style={{ color: 'var(--c-red)' }}>
            <Icon name="alert" size={16} />
            {number(errorCount)} {t('errorsToFix')}
          </span>
        )}
        <span className="grow" />
        <Button onClick={() => close(path)}>{t('closeTab')}</Button>
        {editable && <Button onClick={() => void save(true)} disabled={saving}>{t('saveAndNew')}</Button>}
        {editable && <Button variant="primary" icon="check" shortcut="Ctrl+S" busy={saving} onClick={() => void save()}>{t('save')}</Button>}
      </div>

      {confirmDelete && (
        <Dialog title={t('deleteEngineer')} icon="trash" iconTone="red" width={440} onClose={() => setConfirmDelete(false)}
          footer={<><span className="grow" /><Button onClick={() => setConfirmDelete(false)}>{t('cancel')}</Button><Button variant="danger" onClick={remove}>{t('delete')}</Button></>}>
          <p style={{ margin: 0 }}>{t('confirmDelete')}</p>
          <p style={{ margin: '8px 0 0' }}><b>{e?.keu_id} · {e?.full_name}</b></p>
          <p className="muted small" style={{ margin: '8px 0 0' }}>{t('deleteKeepsHistory')}</p>
        </Dialog>
      )}
    </div>
  );
}

function EngineerBureaus({ engineerId }: { engineerId: number }) {
  const { t } = useI18n();
  const lookups = useLookups();
  const data = useQuery({
    queryKey: ['engineer', engineerId, 'bureaus'],
    queryFn: () => api.get<Single<{ memberships: Membership[]; owned: { id: number; keu_id: number; name: string }[] }>>(`/engineers/${engineerId}/bureaus`).then((r) => r.data),
  });
  const columns: Column<Membership>[] = [
    { key: 'no', label: t('number'), width: '10%', bold: true, render: (m) => m.bureau?.keu_id },
    { key: 'name', label: t('bureau'), width: '34%', render: (m) => m.bureau?.name },
    { key: 'role', label: t('role'), width: '20%', render: (m) => lookups.label('bureau-member-roles', m.role_id) },
    { key: 'from', label: t('joinedOn'), width: '14%', ltr: true, render: (m) => m.joined_on },
    { key: 'to', label: t('leftOn'), width: '12%', ltr: true, render: (m) => m.left_on },
    { key: 'st', label: t('status'), width: '10%', render: (m) => (m.left_on === null ? <Chip tone="ok">{t('current')}</Chip> : <Chip>{t('worked')}</Chip>) },
  ];
  if (data.isLoading) return <Spinner />;
  return (
    <>
      {data.data && data.data.owned.length > 0 && (
        <Card title={t('owns')} icon="building" tone="violet">
          <div style={{ padding: '12px 16px' }} className="row">{data.data.owned.map((b) => <Chip key={b.id} tone="info">{b.keu_id} · {b.name}</Chip>)}</div>
        </Card>
      )}
      <Card title={t('worksIn')} icon="users">
        <div style={{ display: 'flex', minHeight: 120 }}>
          <DataTable columns={columns} rows={data.data?.memberships ?? []} rowKey={(m) => m.id} empty={t('noResults')} label={t('worksIn')} />
        </div>
      </Card>
    </>
  );
}

function EngineerPayments({ engineerId }: { engineerId: number }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const data = useQuery({
    queryKey: ['engineer', engineerId, 'payments'],
    queryFn: () => api.get<Page<Payment>>(`/engineers/${engineerId}/payments`, { per_page: 200 }),
  });
  const columns: Column<Payment>[] = [
    { key: 'date', label: t('paidOn'), width: '14%', ltr: true, render: (p) => p.paid_on },
    { key: 'type', label: t('type'), width: '30%', render: (p) => lookups.label('payment-types', p.type_id) },
    { key: 'year', label: t('forYear'), width: '10%', render: (p) => p.for_year },
    { key: 'amount', label: t('amount'), width: '18%', ltr: true, bold: true, render: (p) => `${number(p.amount)} ${p.currency}` },
    { key: 'receipt', label: t('receiptNo'), width: '14%', ltr: true, render: (p) => p.receipt_no },
    { key: 'st', label: t('status'), width: '14%', render: (p) => (p.voided ? <Chip tone="bad">{t('voided')}</Chip> : <Chip tone="ok">{t('recorded')}</Chip>) },
  ];
  if (data.isLoading) return <Spinner />;
  if (!data.data || data.data.data.length === 0) return <Empty>{t('noResults')}</Empty>;
  return (
    <Card title={t('payments')} icon="money" tone="green">
      <div style={{ display: 'flex', minHeight: 120 }}>
        <DataTable columns={columns} rows={data.data.data} rowKey={(p) => p.id} dim={(p) => p.voided} label={t('payments')} />
      </div>
    </Card>
  );
}
