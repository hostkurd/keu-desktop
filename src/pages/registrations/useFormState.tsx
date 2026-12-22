import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, type Single } from '../../lib/api';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import { useSettings } from '../../lib/settings';
import { useConnectionFailBox } from '../../ui/connection';
import { MessageBox, useToast } from '../../ui/popups';
import { formPayload, hasNewFiles, sendFiles, useRefreshRegistrations, type FormValues, type Registration } from './api';
import type { Errors } from './FormFields';
import { useRgText } from './text';

/** What the form holds without its row keys and local file objects, to see whether anything changed. */
const mark = (v: FormValues) => JSON.stringify(formPayload(v)) + (hasNewFiles(v) ? '+' : '');

/**
 * Typing, checking and saving a form: shared by the desk form and "Complete
 * registration". `saveForm` creates the form the first time and keeps its id,
 * so pressing Save again after a lost connection never makes a second one.
 */
export function useFormState(start: FormValues, startId: number | null, onClose: () => void) {
  const w = useRgText();
  const { t } = useI18n();
  const toast = useToast();
  const { confirmUnsaved } = useSettings();
  const refresh = useRefreshRegistrations();
  const [failBox, showFailBox] = useConnectionFailBox();
  const [id, setId] = useState(startId);
  const [v, setV] = useState(start);
  const [initial, setInitial] = useState(() => mark(start));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [touched, setTouched] = useState(false);
  const dirty = useMemo(() => mark(v) !== initial, [v, initial]) || touched;

  // The button that opened the camera or scanner is gone once there is a file,
  // and the focus with it: keep it in the form, so Ctrl+S still works.
  const mainRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const main = mainRef.current;
    if (!main || main.ownerDocument.activeElement !== main.ownerDocument.body) return;
    main.tabIndex = -1;
    main.focus({ preventScroll: true });
  });

  /** Replaces part of the form; the messages of what was changed go away. */
  const set = (patch: Partial<FormValues>) => {
    setV((old) => ({ ...old, ...patch }));
    setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !Object.keys(patch).some((p) => k === p || k.startsWith(p + '.') || (p === 'photo' && k === 'photo_document_id')))));
  };

  /** Runs a save; validation messages land in `errors`, and `show` opens the tab of the first one. */
  const attempt = async (work: () => Promise<void>, show: (field: string) => void, retry: () => void) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422 && Object.keys(e.errors).length > 0) {
        const found: Errors = {};
        for (const key of Object.keys(e.errors)) found[key] = fieldError(e.field(key) ?? '', t);
        setErrors(found);
        show(Object.keys(found)[0]);
        toast(t('fixErrors'), 'bad');
      } else if (e instanceof FilesFailed) {
        toast(w('partSaved'), 'bad');
      } else if (!showFailBox(e, 'save', retry)) {
        toast(e instanceof ApiError ? e.message : t('error'), 'bad');
      }
    } finally {
      setBusy(false);
    }
  };

  /** Sends new files to an existing form. */
  const files = async (formId: number, values: FormValues) => {
    try {
      return await sendFiles(formId, values, setV);
    } catch (e) {
      // The API's own answer (storage off, no permission) says more than "a file was not sent".
      if (e instanceof ApiError) throw e;
      throw new FilesFailed();
    }
  };

  const saveForm = async (): Promise<Registration> => {
    let formId = id;
    let saved: Registration | null = null;
    if (formId === null) {
      saved = (await api.post<Single<Registration>>('/registrations', formPayload(v))).data;
      formId = saved.id;
      setId(formId);
      await refresh();
    }
    if (!saved || hasNewFiles(v)) {
      const values = await files(formId, v);
      saved = (await api.put<Single<Registration>>(`/registrations/${formId}`, formPayload(values))).data;
      setInitial(mark(values));
    }
    await refresh();
    return saved;
  };

  const requestClose = () => { if (!busy) { if (dirty && confirmUnsaved) setAsking(true); else onClose(); } };
  const boxes: ReactNode = (
    <>
      {failBox}
      {asking && (
        <MessageBox kind="warning" title={t('unsavedTitle')} onClose={() => setAsking(false)}
          buttons={[{ label: t('discardChanges'), onClick: onClose, primary: true }, { label: t('keepEditing'), onClick: () => setAsking(false), focus: true }]}>
          {t('unsavedText')}
        </MessageBox>
      )}
    </>
  );
  return { id, v, set, errors, setErrors, busy, dirty, touch: () => setTouched(true), attempt, files, saveForm, requestClose, boxes, mainRef };
}

class FilesFailed extends Error {}
