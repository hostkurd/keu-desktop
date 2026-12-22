import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { DocumentsSection } from '../documents/FileManager';
import { useI18n, type Key } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import { LoadFailed, useConnectionFailBox } from '../../ui/connection';
import { fieldError } from '../../lib/errors';
import type { Engineer, EngineerRow, Payment } from '../../lib/types';
import { rememberEngineer } from '../../lib/recent';
import { Button, Checkbox, Chip, DateField, Empty, Segmented, SelectField, Spinner, TextArea, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { GroupBox, NavItem } from '../../ui/layout';
import { ImageField } from '../../ui/ImageUpload';
import { savePhoto, removePhoto } from './photo';
import { useProfileText } from './profileText';
import { degreePayload, degreeValues, type DegreeValues } from '../registrations/api';
import { DegreesEditor } from '../registrations/FormFields';
import { useRgText } from '../registrations/text';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, SectionTitle, SideLayout, useToast, MessageBox } from '../../ui/popups';

/* ---- Opening the dialog from anywhere ----------------------------------- */

type Target = { id: number | 'new'; n: number; section?: Section };
const EngineerDialogContext = createContext<(id: number | 'new', section?: Section) => void>(() => {});

/** Lets any screen open the add / edit engineer dialog: `useEngineerDialog()(id)` or `('new')`. */
export function useEngineerDialog() {
  return useContext(EngineerDialogContext);
}

export function EngineerDialogProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  const open = useCallback((id: number | 'new', section?: Section) => setTarget((t) => ({ id, section, n: (t?.n ?? 0) + 1 })), []);
  return (
    <EngineerDialogContext.Provider value={open}>
      {children}
      {target && <EngineerDialog key={target.n} id={target.id} section={target.section} onOpen={open} onClose={() => setTarget(null)} />}
    </EngineerDialogContext.Provider>
  );
}

/* ---- Form values -------------------------------------------------------- */

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/** Form values: ids as strings, '' for "not set". */
type Values = {
  keu_id: string; first_name: string; second_name: string; third_name: string; last_name: string; name_en: string; gender: string;
  birthdate: string; birthdate_estimated: boolean; blood_group: string; nationality_id: string; id_type_id: string;
  national_id: string; asaish_code: string; phone: string; email: string; address: string; work_address: string; city_id: string; branch_id: string;
  university_id: string; field_id: string; sub_field_id: string; graduation_year: string; rank_id: string; work_type_id: string;
  organization_id: string; join_date_suly: string; iraqi_id: string; join_date_iraq: string; languages: string[];
  languages_other: string; deceased: boolean; deceased_on: string; blacklisted: boolean; blacklist_reason: string;
};

const EMPTY: Values = {
  keu_id: '', first_name: '', second_name: '', third_name: '', last_name: '', name_en: '', gender: '', birthdate: '',
  birthdate_estimated: false, blood_group: '', nationality_id: '', id_type_id: '', national_id: '', asaish_code: '',
  phone: '', email: '', address: '', work_address: '', city_id: '', branch_id: '', university_id: '', field_id: '', sub_field_id: '',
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

/* ---- Sections ----------------------------------------------------------- */

export type Section = 'general' | 'personal' | 'education' | 'contact' | 'membership' | 'payments' | 'documents';

const SECTIONS: { key: Section; label: Key; icon: IconName; hint: Key; fields: (keyof Values)[] }[] = [
  { key: 'general', label: 'general', icon: 'idcard', hint: 'generalHint', fields: ['keu_id', 'first_name', 'second_name', 'third_name', 'last_name', 'name_en', 'gender', 'branch_id'] },
  { key: 'personal', label: 'personalDetails', icon: 'user', hint: 'personalHint', fields: ['birthdate', 'birthdate_estimated', 'blood_group', 'nationality_id', 'id_type_id', 'national_id', 'asaish_code'] },
  { key: 'education', label: 'education', icon: 'grad', hint: 'educationHint', fields: ['field_id', 'sub_field_id', 'university_id', 'graduation_year', 'rank_id', 'work_type_id', 'organization_id'] },
  { key: 'contact', label: 'contactInfo', icon: 'phone', hint: 'contactHint', fields: ['phone', 'email', 'city_id', 'address', 'work_address', 'languages', 'languages_other'] },
  { key: 'membership', label: 'membership', icon: 'shield', hint: 'membershipHint', fields: ['join_date_suly', 'iraqi_id', 'join_date_iraq', 'deceased', 'deceased_on', 'blacklisted', 'blacklist_reason'] },
];

function sectionOf(field: string): Section {
  if (field.startsWith('degrees')) return 'education';
  return SECTIONS.find((s) => (s.fields as string[]).includes(field))?.key ?? 'general';
}

/* ---- The dialog --------------------------------------------------------- */

function EngineerDialog({ id, section: firstSection, onOpen, onClose }: { id: number | 'new'; section?: Section; onOpen: (id: number | 'new') => void; onClose: () => void }) {
  const isNew = id === 'new';
  const engineerId = isNew ? 0 : id;
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const [failBox, showFailBox] = useConnectionFailBox();
  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLDivElement>(null);
  const editable = isNew ? can('engineers.create') : can('engineers.edit');
  const { confirmUnsaved } = useSettings();

  const [values, setValues] = useState<Values>(EMPTY);
  const [initial, setInitial] = useState<Values>(EMPTY);
  // Every degree is its own list in the API, sent only when it changed.
  const [degrees, setDegrees] = useState<DegreeValues[]>([]);
  const [initialDegrees, setInitialDegrees] = useState('[]');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState<Section>(firstSection ?? 'general');
  const [confirm, setConfirm] = useState<'close' | 'delete' | null>(null);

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
      const d = (engineer.data.degrees ?? []).map(degreeValues);
      setDegrees(d);
      setInitialDegrees(JSON.stringify(d.map(degreePayload)));
      rememberEngineer(engineer.data);
    }
  }, [engineer.data]);

  // A new engineer: look for people already registered with the same name or phone.
  const nameKey = [values.first_name, values.second_name, values.third_name].map((x) => x.trim()).filter(Boolean).join(' ');
  const phoneKey = values.phone.replace(/\D/g, '');
  const [dupKey, setDupKey] = useState('');
  useEffect(() => {
    if (!isNew) return;
    const id = setTimeout(() => setDupKey(`${values.first_name.trim() && values.second_name.trim() ? nameKey : ''}|${phoneKey.length >= 7 ? phoneKey : ''}`), 500);
    return () => clearTimeout(id);
  }, [isNew, nameKey, phoneKey, values.first_name, values.second_name]);
  const duplicates = useQuery({
    queryKey: ['engineers', 'duplicates', dupKey],
    enabled: isNew && dupKey !== '|' && dupKey !== '',
    queryFn: async () => {
      const [byName, byPhone] = dupKey.split('|');
      const found = new Map<number, EngineerRow>();
      for (const q of [byName, byPhone].filter(Boolean)) {
        const r = await api.get<Page<EngineerRow>>('/engineers', { q, per_page: 5, deceased: '' });
        r.data.forEach((e) => found.set(e.id, e));
      }
      return [...found.values()];
    },
  });
  useEffect(() => {
    if (isNew && nextId.data && values.keu_id === '') {
      setValues((v) => ({ ...v, keu_id: String(nextId.data) }));
      setInitial((v) => ({ ...v, keu_id: String(nextId.data) }));
    }
  }, [isNew, nextId.data, values.keu_id]);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [section]);

  const degreesChanged = useMemo(() => JSON.stringify(degrees.map(degreePayload)) !== initialDegrees, [degrees, initialDegrees]);
  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(initial), [values, initial]) || degreesChanged;
  const fullName = [values.first_name, values.second_name, values.third_name, values.last_name].filter(Boolean).join(' ');

  const set = <K extends keyof Values>(key: K) => (value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors(({ [key]: _, ...rest }) => rest);
  };
  const err = (key: keyof Values) => errors[key];
  const errorsIn = (s: Section) => Object.keys(errors).filter((k) => errors[k] && sectionOf(k) === s).length;
  const errorCount = Object.values(errors).filter(Boolean).length;

  const requestClose = () => (dirty && editable && confirmUnsaved ? setConfirm('close') : onClose());

  // The photo saves on its own (at once for a saved engineer, right after the first save for a new one).
  const p = useProfileText();
  const rw = useRgText();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [photoGone, setPhotoGone] = useState(false);
  const photoShown = pendingPhoto?.url ?? (photoGone ? null : engineer.data?.photo_url ?? null);
  const refreshPhoto = async (id: number) => {
    await queryClient.invalidateQueries({ queryKey: ['engineer', id] });
    await queryClient.invalidateQueries({ queryKey: ['engineers'] });
  };
  const pickPhoto = async (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    if (isNew || !engineerId) { setPendingPhoto({ blob, url }); return; }
    setPhotoBusy(true);
    setPendingPhoto({ blob, url });
    try {
      await savePhoto(engineerId, blob);
      setPhotoGone(false);
      await refreshPhoto(engineerId);
      toast(p('pfSaved'));
    } catch (e) {
      setPendingPhoto(null);
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setPhotoBusy(false);
    }
  };
  const dropPhoto = async () => {
    if (pendingPhoto && (isNew || !engineerId)) { setPendingPhoto(null); return; }
    if (!engineerId) return;
    setPhotoBusy(true);
    try {
      await removePhoto(engineerId);
      setPendingPhoto(null);
      setPhotoGone(true);
      await refreshPhoto(engineerId);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setPhotoBusy(false);
    }
  };

  const save = async (thenNew = false) => {
    if (!editable || saving) return;
    setSaving(true);
    try {
      const payload = { ...toPayload(values), ...(degreesChanged ? { degrees: degrees.map(degreePayload) } : {}) };
      const saved = isNew
        ? await api.post<Single<Engineer>>('/engineers', payload)
        : await api.put<Single<Engineer>>(`/engineers/${engineerId}`, payload);
      await queryClient.invalidateQueries({ queryKey: ['engineers'] });
      queryClient.setQueryData(['engineer', saved.data.id], saved.data);
      if (isNew && pendingPhoto) await savePhoto(saved.data.id, pendingPhoto.blob).catch(() => toast(t('error'), 'bad'));
      // The rank prices the yearly fees: refresh them (an open payment form too).
      await queryClient.invalidateQueries({ queryKey: ['engineer', saved.data.id, 'fees'] });
      toast(`${t('saved')}: ${saved.data.keu_id} · ${saved.data.full_name}`);
      if (thenNew) onOpen('new');
      else onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(e.errors)) found[key] = fieldError(e.field(key) ?? '', t);
        setErrors(found);
        const first = Object.keys(found)[0];
        if (first) setSection(sectionOf(first));
        toast(t('fixErrors'), 'bad');
      } else if (!showFailBox(e, 'save', () => void save(thenNew))) {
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
      onClose();
    } catch (e) {
      setConfirm(null);
      if (!showFailBox(e, 'delete', () => void remove())) toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void save();
    }
  };

  const ro = !editable;
  const fieldId = Number(values.field_id) || null;
  const hasSpecs = fieldId !== null && lookups.list('fields').some((f) => f.parent_id === fieldId);
  const loading = !isNew && engineer.isLoading;
  const e = engineer.data;
  const current = SECTIONS.find((s) => s.key === section);

  const subtitle = (
    <span className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
      <span className="ltr">KEU {values.keu_id || '—'}</span>
      {(isNew || engineer.data) && (values.deceased ? <Chip>{t('deceased')}</Chip> : values.blacklisted ? <Chip tone="bad">{t('blacklisted')}</Chip> : <Chip tone="ok">{t('active')}</Chip>)}
      {dirty && <Chip tone="warn">{t('unsaved')}</Chip>}
      {ro && <Chip tone="info">{t('readOnly')}</Chip>}
    </span>
  );

  const footer = (
    <>
      {!isNew && !!engineer.data && can('engineers.delete') && <Button variant="danger" icon="trash" onClick={() => setConfirm('delete')}>{t('delete')}</Button>}
      {errorCount > 0 && (
        <span className="row small" style={{ color: 'var(--c-red)' }}>
          <Icon name="alert" size={16} />
          {number(errorCount)} {t('errorsToFix')}
        </span>
      )}
      <span className="grow" />
      {e && <span className="muted small">{t('lastChange')}: <span className="ltr">{e.updated_at ?? e.created_at}</span></span>}
      <Button onClick={requestClose}>{editable ? t('cancel') : t('close')}</Button>
      {editable && <Button onClick={() => void save(true)} disabled={saving || loading}>{t('saveAndNew')}</Button>}
      {editable && <Button variant="primary" icon="check" shortcut="Ctrl+S" busy={saving} disabled={loading} onClick={() => void save()}>{t('save')}</Button>}
    </>
  );

  return (
    <Dialog
      title={isNew ? (fullName || t('addEngineer')) : (fullName || e?.full_name || t('editEngineer'))}
      subtitle={subtitle}
      icon={isNew ? 'userplus' : 'user'}
      width={960}
      height={760}
      bare
      closeOnOverlay={false}
      onKeyDown={onKeyDown}
      onClose={requestClose}
      footer={footer}
    >
      <SideLayout
        mainRef={mainRef}
        fill={section === 'documents' && !!e}
        nav={
          <>
            {SECTIONS.map((s) => {
              const n = errorsIn(s.key);
              return <NavItem key={s.key} icon={s.icon} label={t(s.label)} active={section === s.key} onClick={() => setSection(s.key)} count={n > 0 ? <Chip tone="bad">{n}</Chip> : undefined} />;
            })}
            {!isNew && (can('payments.engineers.view') || can('documents.engineers.view')) && <div className="nav-sep" />}
            {!isNew && can('payments.engineers.view') && <NavItem icon="money" label={t('payments')} active={section === 'payments'} onClick={() => setSection('payments')} />}
            {!isNew && can('documents.engineers.view') && <NavItem icon="folder" label={t('documents')} active={section === 'documents'} onClick={() => setSection('documents')} />}
          </>
        }
      >
        {/* Only when there is nothing to show: a failed refresh of a loaded record keeps the form usable. */}
        {engineer.error && !engineer.data && <LoadFailed error={engineer.error} onRetry={() => void engineer.refetch()} onClose={onClose} />}
        {loading && <div className="form-loading" role="status"><span className="spinner" style={{ width: 14, height: 14 }} />{t('loading')}</div>}
        {/* The form shows at once, locked, and fills in when the record arrives (Khalat, 2026-12-15). */}
        <fieldset className="form-fieldset" disabled={loading || (!!engineer.error && !engineer.data)}>
        {section === 'documents' && e ? (
          <>
            <SectionTitle icon="folder" title={t('documents')} hint={t('dmEngineerDocsHint')} />
            <DocumentsSection owner={{ owner: 'engineer', id: e.id, name: e.full_name, no: e.keu_id }} />
          </>
        ) : section === 'payments' ? (
          <>
            <SectionTitle icon="money" title={t('payments')} hint={t('paymentsHint')} />
            <EngineerPayments engineerId={engineerId} />
          </>
        ) : (
          <>
            {current && <SectionTitle icon={current.icon} title={t(current.label)} hint={t(current.hint)} />}
            {isNew && (section === 'general' || section === 'contact') && (duplicates.data?.length ?? 0) > 0 && (
              <div className="dup-box" role="status">
                <span className="row"><Icon name="alert" size={16} /><b>{t('possibleDuplicates')}</b></span>
                {duplicates.data!.map((d) => (
                  <span key={d.id} className="row">
                    <span className="ltr">KEU {d.keu_id}</span>
                    <span className="grow">{d.full_name}</span>
                    {d.phone && <span className="ltr muted">{d.phone}</span>}
                  </span>
                ))}
              </div>
            )}
            {section === 'general' && (
              <div className="eg">
                <div className="eg-col">
                  <GroupBox title={p('egRegistration')} icon="idcard" columns={3}>
                    <TextField label={t('keuId')} required value={values.keu_id} onValue={(v) => set('keu_id')(v.replace(/\D/g, ''))} error={err('keu_id')} ltr readOnly={ro || !isNew} hint={isNew ? t('keuIdHint') : t('keuIdLocked')} />
                    <LookupPicker label={t('branch')} type="branches" value={values.branch_id} onValue={set('branch_id')} error={err('branch_id')} disabled={ro} />
                    <div className="field">
                      <span>{t('gender')}</span>
                      <Segmented label={t('gender')} value={values.gender} onValue={ro ? () => {} : set('gender')} options={[{ value: '1', label: t('male') }, { value: '2', label: t('female') }]} />
                    </div>
                  </GroupBox>
                  <GroupBox title={p('egNameEnBox')} icon="globe" columns={1}>
                    <TextField aria-label={p('pfNameEn')} ltr value={values.name_en} onValue={set('name_en')} error={err('name_en')} readOnly={ro} hint={p('egNameEnHint')} placeholder="Hemin Abubakr Hussein" />
                  </GroupBox>
                </div>
                <GroupBox title={p('egPhoto')} icon="image" columns={0} className="eg-photo">
                  <ImageField url={photoShown} aspect={3 / 4} height={164} hint={p('egPhotoHint')} busy={photoBusy} stacked
                    disabled={ro || !can('documents.engineers.upload')} onPick={(b) => void pickPhoto(b)} onRemove={() => void dropPhoto()} />
                </GroupBox>
                <GroupBox title={p('egNameKu')} icon="user" columns={4} className="eg-wide"
                  extra={<span className="eg-fullname"><span className="muted">{p('egFullName')}:</span> <b>{fullName || '—'}</b></span>}>
                  <TextField label={t('firstName')} required value={values.first_name} onValue={set('first_name')} error={err('first_name')} readOnly={ro} dir="rtl" />
                  <TextField label={t('secondName')} value={values.second_name} onValue={set('second_name')} error={err('second_name')} readOnly={ro} dir="rtl" />
                  <TextField label={t('thirdName')} value={values.third_name} onValue={set('third_name')} error={err('third_name')} readOnly={ro} dir="rtl" />
                  <TextField label={t('lastName')} value={values.last_name} onValue={set('last_name')} error={err('last_name')} readOnly={ro} dir="rtl" />
                </GroupBox>
              </div>
            )}
            <div className="form-grid cols-2">
              {section === 'personal' && (
                <>
                  <DateField label={t('birthdate')} value={values.birthdate} onValue={set('birthdate')} error={err('birthdate')} disabled={ro} />
                  <div className="field" style={{ justifyContent: 'flex-end', paddingBottom: 6 }}>
                    <Checkbox label={t('birthdateEstimated')} checked={values.birthdate_estimated} onValue={set('birthdate_estimated')} disabled={ro} />
                  </div>
                  <SelectField label={t('bloodGroup')} value={values.blood_group} onValue={set('blood_group')} placeholder="—" options={BLOOD_GROUPS.map((b) => ({ value: b, label: b }))} disabled={ro} />
                  <LookupPicker label={t('nationality')} type="nationalities" value={values.nationality_id} onValue={set('nationality_id')} error={err('nationality_id')} disabled={ro} />
                  <LookupPicker label={t('idType')} type="id-types" value={values.id_type_id} onValue={set('id_type_id')} disabled={ro} />
                  <TextField label={t('nationalId')} value={values.national_id} onValue={set('national_id')} error={err('national_id')} ltr readOnly={ro} />
                  <TextField label={t('asaishCode')} value={values.asaish_code} onValue={set('asaish_code')} error={err('asaish_code')} ltr readOnly={ro} />
                </>
              )}

              {section === 'education' && (
                <>
                  <LookupPicker label={t('field')} required type="fields" value={values.field_id} error={err('field_id')} disabled={ro}
                    filter={(f) => !f.parent_id} onValue={(v) => setValues((x) => ({ ...x, field_id: v, sub_field_id: '' }))} />
                  <LookupPicker label={t('subField')} type="fields" value={values.sub_field_id} onValue={set('sub_field_id')} error={err('sub_field_id')}
                    disabled={ro || fieldId === null || !hasSpecs} filter={(f) => fieldId !== null && f.parent_id === fieldId} parentId={fieldId}
                    emptyLabel={fieldId === null ? t('chooseFieldFirst') : !hasSpecs ? t('noSpecsForField') : undefined} />
                  <LookupPicker label={t('university')} type="universities" value={values.university_id} onValue={set('university_id')} error={err('university_id')} disabled={ro} />
                  <TextField label={t('graduationYear')} value={values.graduation_year} onValue={(v) => set('graduation_year')(v.replace(/\D/g, '').slice(0, 4))} error={err('graduation_year')} ltr readOnly={ro} />
                  <LookupPicker label={t('rank')} type="engineer-ranks" value={values.rank_id} onValue={set('rank_id')} error={err('rank_id')} disabled={ro} />
                  <LookupPicker label={t('workType')} type="work-types" value={values.work_type_id} onValue={set('work_type_id')} disabled={ro} />
                  <LookupPicker label={t('organization')} type="organizations" value={values.organization_id} onValue={set('organization_id')} disabled={ro} fieldClass="span-2" />
                  <div className="span-2">
                    <DegreesEditor value={degrees} errors={errors} max={10} levelOnly disabled={ro}
                      onValue={(d) => { setDegrees(d); setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !k.startsWith('degrees')))); }} />
                  </div>
                </>
              )}

              {section === 'contact' && (
                <>
                  <TextField label={t('phone')} value={values.phone} onValue={set('phone')} error={err('phone')} ltr readOnly={ro} />
                  <TextField label={t('emailAddress')} value={values.email} onValue={set('email')} error={err('email')} ltr readOnly={ro} />
                  <LookupPicker label={t('city')} type="cities" value={values.city_id} onValue={set('city_id')} error={err('city_id')} disabled={ro} />
                  <TextField label={t('address')} value={values.address} onValue={set('address')} error={err('address')} readOnly={ro} />
                  <TextField label={rw('work')} value={values.work_address} onValue={set('work_address')} error={err('work_address')} readOnly={ro} fieldClass="span-2" />
                  <div className="field span-2">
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
                  <TextField label={t('languagesOther')} value={values.languages_other} onValue={set('languages_other')} readOnly={ro} fieldClass="span-2" />
                </>
              )}

              {section === 'membership' && (
                <>
                  <DateField label={t('joinDateSuly')} value={values.join_date_suly} onValue={set('join_date_suly')} error={err('join_date_suly')} disabled={ro} />
                  <span />
                  <TextField label={t('iraqiId')} value={values.iraqi_id} onValue={set('iraqi_id')} error={err('iraqi_id')} ltr readOnly={ro} />
                  <DateField label={t('joinDateIraq')} value={values.join_date_iraq} onValue={set('join_date_iraq')} error={err('join_date_iraq')} disabled={ro} />
                  <div className="field" style={{ justifyContent: 'flex-end', paddingBottom: 6 }}>
                    <Checkbox label={t('deceased')} checked={values.deceased} onValue={set('deceased')} disabled={ro} />
                  </div>
                  {values.deceased ? <DateField label={t('deceasedOn')} value={values.deceased_on} onValue={set('deceased_on')} error={err('deceased_on')} disabled={ro} /> : <span />}
                  <div className="field span-2" style={{ paddingTop: 4 }}>
                    <Checkbox label={t('blacklisted')} checked={values.blacklisted} onValue={set('blacklisted')} disabled={ro} />
                  </div>
                  {values.blacklisted && <TextArea label={t('blacklistReason')} value={values.blacklist_reason} onValue={set('blacklist_reason')} error={err('blacklist_reason')} readOnly={ro} fieldClass="span-2" />}
                </>
              )}
            </div>
          </>
        )}
        </fieldset>
      </SideLayout>
      {failBox}

      {confirm === 'close' && (
        <MessageBox kind="warning" title={t('unsavedTitle')} onClose={() => setConfirm(null)}
          buttons={[{ label: t('discardChanges'), onClick: onClose, primary: true }, { label: t('keepEditing'), onClick: () => setConfirm(null), focus: true }]}>
          {t('unsavedText')}
        </MessageBox>
      )}
      {confirm === 'delete' && (
        <MessageBox kind="warning" title={t('deleteEngineer')} onClose={() => setConfirm(null)}
          buttons={[{ label: t('delete'), onClick: () => void remove(), primary: true }, { label: t('cancel'), onClick: () => setConfirm(null), focus: true }]}>
          <p>{t('confirmDelete')}</p>
          <p><b>{e?.keu_id} · {e?.full_name}</b></p>
          <p className="muted small">{t('deleteKeepsHistory')}</p>
        </MessageBox>
      )}
    </Dialog>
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
    { key: 'date', label: t('paidOn'), width: '15%', ltr: true, render: (p) => p.paid_on },
    { key: 'type', label: t('type'), width: '27%', render: (p) => lookups.label('payment-types', p.type_id) },
    { key: 'year', label: t('forYear'), width: '10%', render: (p) => p.for_year },
    { key: 'amount', label: t('amount'), width: '19%', ltr: true, bold: true, render: (p) => `${number(p.amount)} ${p.currency}` },
    { key: 'receipt', label: t('receiptNo'), width: '14%', ltr: true, render: (p) => p.receipt_no },
    { key: 'st', label: t('status'), width: '15%', render: (p) => (p.voided ? <Chip tone="bad">{t('voided')}</Chip> : <Chip tone="ok">{t('recorded')}</Chip>) },
  ];
  if (data.isLoading) return <Spinner />;
  if (!data.data || data.data.data.length === 0) return <Empty>{t('noPayments')}</Empty>;
  return (
    <div style={{ display: 'flex', minHeight: 160, border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden' }}>
      <DataTable columns={columns} rows={data.data.data} rowKey={(p) => p.id} dim={(p) => p.voided} label={t('payments')} />
    </div>
  );
}
