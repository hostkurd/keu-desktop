import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import type { Degree, PaperKind } from '../../lib/types';
import { uploadOne, type UploadFile } from '../documents/docs';

/** Pre-registration (keu-api RegistrationsController). */

export type RegStatus = 'new' | 'waiting' | 'registered' | 'rejected';
export type RegView = 'open' | RegStatus | 'all';

export type RegistrationRow = {
  id: number; form_no: string; status: RegStatus;
  first_name: string; second_name: string | null; third_name: string | null; last_name: string | null; full_name: string; name_en: string | null;
  field_id: number; rank_id: number | null; birth_year: number | null; blood_group: string | null; phone: string;
  branch_id: number | null; address: string | null; work_address: string | null;
  photo_document_id: number | null; photo_url: string | null; photo_thumb_url: string | null;
  receipt_no: string | null; needs_reprint: boolean; reject_reason: string | null; approved_on: string | null; committee_note: string | null;
  engineer_id: number | null; keu_id: number | null;
  created_at: string; printed_at: string | null; rejected_at: string | null; registered_at: string | null;
  created_by_name: string | null; printed_by_name: string | null; rejected_by_name: string | null; registered_by_name: string | null;
};
export type RegFile = { id: number; original_name: string; mime_type: string | null; size_bytes: number; rotation: number; view_url: string | null; thumb_url: string | null };
export type RegPaper = { kind: PaperKind; note: string | null; doc_no: string | null; doc_date: string | null; document_id: number | null; document: RegFile | null };
/** `check_url`: the public status page, in the QR code of the printed form (missing on a server that is not updated yet). */
export type Registration = RegistrationRow & { degrees: Degree[]; papers: RegPaper[]; check_url?: string };
export type RegCounts = Record<RegView, number>;
/** The union's secretary and head, from Settings › General settings. */
export type FormNames = { secretary: string | null; president: string | null };
export type SamePerson = { kind: 'engineer' | 'registration'; id: number; keu_id: number | null; form_no: string | null; full_name: string; phone: string | null };

const data = <T,>(r: Single<T>) => r.data;

export const getRegistration = (id: number) => api.get<Single<Registration>>(`/registrations/${id}`).then(data);
export const useRegistration = (id: number | null) => useQuery({ queryKey: ['registrations', 'one', id], enabled: id !== null, queryFn: () => getRegistration(id!) });

/** The numbers beside the views; `waiting` is also the red number on the tab and the Engineers ribbon. */
export const useRegCounts = (enabled = true) => useQuery({
  queryKey: ['registrations', 'counts'], enabled, refetchInterval: 120_000,
  queryFn: () => api.get<Single<RegCounts>>('/registrations/counts').then(data),
});
export const useFormNames = () => useQuery({ queryKey: ['registrations', 'settings'], queryFn: () => api.get<Single<FormNames>>('/registrations/settings').then(data) });

export function useRefreshRegistrations() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['registrations'] });
}

/* ---- The form being typed ------------------------------------------------ */

/** A file chosen in the form: sent when the form is saved. */
export type PaperValues = { key: number; kind: PaperKind; note: string; doc_no: string; doc_date: string; document: RegFile | null; file: UploadFile | null };
export type DegreeValues = { key: number; education_level_id: string; department: string; graduation_year: string; university: string; country: string };
export type FormValues = {
  first_name: string; second_name: string; third_name: string; last_name: string; name_en: string; field_id: string; rank_id: string; birth_year: string; blood_group: string;
  phone: string; branch_id: string; address: string; work_address: string;
  photo: { id: number | null; url: string; blob: Blob | null } | null;
  degrees: DegreeValues[]; papers: PaperValues[];
};

let nextKey = 1;
export const newKey = () => nextKey++;
export const newDegree = (level = ''): DegreeValues => ({ key: newKey(), education_level_id: level, department: '', graduation_year: '', university: '', country: 'عێراق' });
export const newPaper = (kind: PaperKind, doc_date = ''): PaperValues => ({ key: newKey(), kind, note: '', doc_no: '', doc_date, document: null, file: null });
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

export const degreeValues = (d: Degree): DegreeValues => ({
  key: newKey(), education_level_id: str(d.education_level_id), department: str(d.department), graduation_year: str(d.graduation_year), university: str(d.university), country: str(d.country),
});
export const degreePayload = (d: DegreeValues) => ({
  education_level_id: d.education_level_id ? Number(d.education_level_id) : null, department: d.department.trim() || null,
  graduation_year: d.graduation_year ? Number(d.graduation_year) : null, university: d.university.trim() || null, country: d.country.trim() || null,
});

export function toForm(r: Registration): FormValues {
  return {
    first_name: r.first_name, second_name: str(r.second_name), third_name: str(r.third_name), last_name: str(r.last_name), name_en: str(r.name_en), field_id: str(r.field_id), rank_id: str(r.rank_id),
    birth_year: str(r.birth_year), blood_group: str(r.blood_group), phone: r.phone, branch_id: str(r.branch_id), address: str(r.address), work_address: str(r.work_address),
    photo: r.photo_document_id ? { id: r.photo_document_id, url: r.photo_url ?? r.photo_thumb_url ?? '', blob: null } : null,
    degrees: r.degrees.map(degreeValues),
    papers: r.papers.map((p) => ({ key: newKey(), kind: p.kind, note: str(p.note), doc_no: str(p.doc_no), doc_date: str(p.doc_date), document: p.document, file: null })),
  };
}

/** Rows left completely empty (the certificate and receipt a new form starts with) are not saved. */
const used = (p: PaperValues) => !!(p.note.trim() || p.doc_no.trim() || p.document || p.file);

export function formPayload(v: FormValues): Record<string, unknown> {
  const text = (s: string) => s.trim() || null;
  const id = (s: string) => (s ? Number(s) : null);
  return {
    first_name: text(v.first_name), second_name: text(v.second_name), third_name: text(v.third_name), last_name: text(v.last_name), name_en: text(v.name_en),
    field_id: id(v.field_id), rank_id: id(v.rank_id), birth_year: id(v.birth_year), blood_group: text(v.blood_group), phone: text(v.phone), branch_id: id(v.branch_id),
    address: text(v.address), work_address: text(v.work_address), photo_document_id: v.photo?.id ?? null,
    degrees: v.degrees.map(degreePayload),
    papers: v.papers.filter(used).map((p) => ({ kind: p.kind, note: text(p.note), doc_no: text(p.doc_no), doc_date: text(p.doc_date), document_id: p.document?.id ?? null })),
  };
}

/** The papers as formPayload sends them, so an error for papers.2 finds its row. */
export const sentPapers = (v: FormValues) => v.papers.filter(used);

/**
 * Sends the photo and files that are not on the server yet. Each one that
 * arrives is kept in the values (`onProgress`), so pressing Save again after
 * a lost connection sends only the rest.
 */
export async function sendFiles(id: number, v: FormValues, onProgress: (v: FormValues) => void): Promise<FormValues> {
  const meta = { title: null, category_id: null, note: null };
  let out = v;
  if (out.photo?.blob) {
    const doc = await uploadOne({ owner: 'registration', id }, { name: 'photo.jpg', type: 'image/jpeg', data: out.photo.blob }, meta);
    out = { ...out, photo: { ...out.photo, id: doc.id, blob: null } };
    onProgress(out);
  }
  for (const p of v.papers) {
    if (!p.file) continue;
    const doc = await uploadOne({ owner: 'registration', id }, p.file, meta);
    const document: RegFile = { id: doc.id, original_name: doc.original_name, mime_type: doc.mime_type, size_bytes: doc.size_bytes ?? 0, rotation: 0, view_url: doc.view_url, thumb_url: doc.thumb_url };
    out = { ...out, papers: out.papers.map((x) => (x.key === p.key ? { ...x, file: null, document } : x)) };
    onProgress(out);
  }
  return out;
}

export const hasNewFiles = (v: FormValues) => !!v.photo?.blob || v.papers.some((p) => p.file);

/* ---- Checks while typing -------------------------------------------------- */

export function useDelayed<T>(value: T, ms = 500): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return late;
}

/** Engineers and open forms with this mobile number or the same first three names. */
export function useSamePerson(v: Pick<FormValues, 'first_name' | 'second_name' | 'third_name' | 'phone'>, except: number | null): SamePerson[] {
  const key = useDelayed([[v.first_name, v.second_name, v.third_name].map((x) => x.trim()).join('|'), v.phone.trim()].join('\n'));
  const [names, phone] = key.split('\n');
  const name = names.split('|').every(Boolean) ? names.replace(/\|/g, ' ') : '';
  const q = useQuery({
    queryKey: ['registrations', 'check', name, phone, except], enabled: name !== '' || phone.replace(/\D/g, '').length >= 10 || /[٠-٩]{10}/.test(phone),
    queryFn: () => api.get<Single<SamePerson[]>>('/registrations/check', { name, phone, except: except ?? undefined }).then(data),
  });
  return q.data ?? [];
}

export type KeuNumber = { next: number; keu_id: number | null; free: boolean | null; used_by: { id: number; full_name: string; deleted: boolean } | null };
export const useKeuNumber = (keuId: string) => {
  const late = useDelayed(keuId, 300);
  const q = useQuery({ queryKey: ['registrations', 'keu-number', late], staleTime: 0, queryFn: () => api.get<Single<KeuNumber>>('/registrations/keu-number', { keu_id: late || undefined }).then(data), placeholderData: (old) => old });
  return { next: q.data?.next ?? null, answer: q.data && String(q.data.keu_id ?? '') === keuId ? q.data : null };
};
