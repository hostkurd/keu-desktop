import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../lib/api';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import type { Project } from '../../lib/types';
import { useConnectionFailBox } from '../../ui/connection';
import { DateField, TextArea, TextField } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { useToast } from '../../ui/popups';
import { digits, num } from './common';
import { projectMessage, useProjectText } from './projectText';

/** The details of a project, as typed: shared by the New project window and Project › Details. */
export type Details = {
  name: string; type_id: string; status_id: string; owner_name: string; owner_phone: string; location: string; size_m2: string;
  start_date: string; end_date: string; note: string;
};
export const NO_DETAILS: Details = { name: '', type_id: '', status_id: '1', owner_name: '', owner_phone: '', location: '', size_m2: '', start_date: '', end_date: '', note: '' };

export const detailsOf = (p: Project): Details => ({
  name: p.name, type_id: p.type_id ? String(p.type_id) : '', status_id: p.status_id ? String(p.status_id) : '', owner_name: p.owner_name, owner_phone: p.owner_phone ?? '',
  location: p.location ?? '', size_m2: num(p.size_m2), start_date: p.start_date ?? '', end_date: p.end_date ?? '', note: p.note ?? '',
});

export const detailsBody = (v: Details) => ({
  name: v.name, type_id: v.type_id ? Number(v.type_id) : null, status_id: v.status_id ? Number(v.status_id) : null, owner_name: v.owner_name, owner_phone: v.owner_phone || null,
  location: v.location || null, size_m2: v.size_m2 === '' ? null : Number(v.size_m2), start_date: v.start_date || null, end_date: v.end_date || null, note: v.note || null,
});

/** The detail fields; the caller puts them in a form grid of its own width. */
export function DetailFields({ v, set, errors, readOnly, brief }: {
  v: Details; set: (change: Partial<Details>) => void; errors: Record<string, string>; readOnly?: boolean;
  /** The New project window: without the end date and the note. */
  brief?: boolean;
}) {
  const { t } = useI18n();
  const p = useProjectText();
  return (
    <>
      <TextField label={t('projectName')} required maxLength={200} value={v.name} onValue={(name) => set({ name })} error={errors.name} readOnly={readOnly} fieldClass="span-2" />
      <LookupPicker label={t('type')} type="project-types" value={v.type_id} onValue={(type_id) => set({ type_id })} error={errors.type_id} disabled={readOnly} />
      <TextField label={t('projectOwner')} required maxLength={200} value={v.owner_name} onValue={(owner_name) => set({ owner_name })} error={errors.owner_name} readOnly={readOnly} />
      <TextField label={p('phone')} ltr maxLength={50} inputMode="tel" value={v.owner_phone} onValue={(owner_phone) => set({ owner_phone })} error={errors.owner_phone} readOnly={readOnly} />
      <TextField label={t('location')} maxLength={200} value={v.location} onValue={(location) => set({ location })} error={errors.location} readOnly={readOnly} />
      <TextField label={t('sizeM2')} ltr inputMode="decimal" maxLength={13} value={v.size_m2} onValue={(size) => set({ size_m2: digits(size) })} error={errors.size_m2} readOnly={readOnly} />
      <DateField label={t('startDate')} value={v.start_date} onValue={(start_date) => set({ start_date })} error={errors.start_date} disabled={readOnly} />
      {!brief && <DateField label={t('endDate')} value={v.end_date} onValue={(end_date) => set({ end_date })} error={errors.end_date} disabled={readOnly} />}
      <LookupPicker label={t('status')} type="project-statuses" value={v.status_id} onValue={(status_id) => set({ status_id })} error={errors.status_id} disabled={readOnly} />
      {!brief && <TextArea label={t('note')} value={v.note} onValue={(note) => set({ note })} error={errors.note} readOnly={readOnly} fieldClass="span-2" />}
    </>
  );
}

/** After any change of a project: the project itself, the lists, its bureaus and its payments. */
export function useProjectRefresh() {
  const queryClient = useQueryClient();
  return (saved?: Project) => {
    if (saved) queryClient.setQueryData(['project', saved.id], saved);
    return Promise.all([
      ...[['projects'], ['bureau'], ['payment-projects'], ['staff-check']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ...(saved ? [['project', saved.id, 'history'], ['project', saved.id, 'payments']].map((queryKey) => queryClient.invalidateQueries({ queryKey })) : []),
    ]);
  };
}

/**
 * Runs a save: the API's messages go on the fields (`errors`), anything else
 * in a message. Returns what was saved, or null when it was refused.
 */
export function useProjectSave() {
  const { t } = useI18n();
  const p = useProjectText();
  const toast = useToast();
  const [failBox, showFailBox] = useConnectionFailBox();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const run = async <T,>(action: () => Promise<T>, retry?: () => void): Promise<T | null> => {
    setBusy(true);
    try {
      return await action();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const found = Object.fromEntries(Object.keys(e.errors).map((key) => [key, projectMessage(fieldError(e.field(key) ?? '', t), p)]));
        setErrors(found);
        toast(found.work ?? found.project ?? t('fixErrors'), 'bad');
      } else if (!showFailBox(e, 'save', () => retry?.())) toast(e instanceof ApiError ? e.message : t('error'), 'bad');
      return null;
    } finally {
      setBusy(false);
    }
  };
  const clear = (...keys: string[]) => setErrors((old) => Object.fromEntries(Object.entries(old).filter(([key]) => !keys.includes(key))));
  return { run, errors, setErrors, clear, busy, failBox };
}
