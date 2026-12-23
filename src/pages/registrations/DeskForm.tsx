import { useState } from 'react';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { today } from '../payments/common';
import { Button, Chip } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { NavItem } from '../../ui/layout';
import { Dialog, SectionTitle, SideLayout, useToast } from '../../ui/popups';
import { newDegree, newPaper, toForm, useSamePerson, type FormValues, type Registration } from './api';
import { FORM_SECS, FormFields, formSection, missing, type Errors, type FormSec } from './FormFields';
import { useFormState } from './useFormState';
import { useRgText } from './text';

function blank(level: string, branch: string): FormValues {
  return {
    first_name: '', second_name: '', third_name: '', last_name: '', name_en: '', field_id: '', rank_id: '', birth_year: '', blood_group: '', phone: '', branch_id: branch, address: '', work_address: '',
    photo: null, degrees: [newDegree(level)], papers: [newPaper('cert'), newPaper('receipt', today())],
  };
}

/** The desk: the paper form typed in, with the photo and papers, then saved and printed. */
export function DeskForm({ r, onClose, onSaved }: { r: Registration | null; onClose: () => void; onSaved: (id: number, print: boolean) => void }) {
  const w = useRgText();
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const L = useLookups();
  const [start] = useState(() => {
    const levels = L.list('education-levels');
    const branches = L.list('branches');
    // Most applicants hold a bachelor's degree.
    const bachelor = levels.find((l) => /bachelor/i.test(l.name_en ?? '')) ?? levels[0];
    return r ? toForm(r) : blank(bachelor ? String(bachelor.id) : '', branches.length === 1 ? String(branches[0].id) : '');
  });
  const f = useFormState(start, r?.id ?? null, onClose);
  const [sec, setSec] = useState<FormSec>('general');
  const same = useSamePerson(f.v, f.id);
  const mayEdit = r ? can('registrations.create') || can('registrations.complete') : can('registrations.create');
  const cur = FORM_SECS.find((x) => x[0] === sec)!;
  const name = [f.v.first_name, f.v.second_name, f.v.third_name, f.v.last_name].filter(Boolean).join(' ');

  const save = (print: boolean) => {
    const empty: Errors = missing(f.v, w('required'), w('nameEnBad'));
    const first = Object.keys(empty)[0];
    if (first) {
      f.setErrors(empty);
      setSec(formSection(first));
      return toast(t('fixErrors'), 'bad');
    }
    void f.attempt(async () => {
      const saved = await f.saveForm();
      toast(`${w('saved')}: ${saved.form_no}`);
      onSaved(saved.id, print);
    }, (field) => setSec(formSection(field)), () => save(print));
  };

  const errorsIn = (k: FormSec) => Object.keys(f.errors).filter((x) => formSection(x) === k).length;
  const count = (k: FormSec) => {
    const bad = errorsIn(k);
    if (bad) return <Chip tone="bad">{bad}</Chip>;
    return k === 'edu' ? f.v.degrees.length : k === 'docs' ? f.v.papers.length : undefined;
  };
  const errorCount = Object.keys(f.errors).length;

  return (
    <Dialog icon="userplus" title={name || w('newTitle')} width={1000} height={800} bare closeOnOverlay={false} onClose={f.requestClose}
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey) || !mayEdit) return;
        const k = e.key.toLowerCase();
        if (k === 's' || k === 'p') { e.preventDefault(); save(k === 'p'); }
      }}
      subtitle={<span className="row" style={{ gap: 6, marginTop: 2 }}>{r && <span className="ltr">{r.form_no}</span>}<Chip tone="info">{w('newSub')}</Chip>{f.dirty && <Chip tone="warn">{t('unsaved')}</Chip>}</span>}
      footer={<>
        {errorCount > 0 && <span className="row small c-red"><Icon name="alert" size={16} />{errorCount} {t('errorsToFix')}</span>}
        <span className="grow" />
        <Button onClick={f.requestClose} disabled={f.busy}>{w('cancel')}</Button>
        <Button icon="save" shortcut="Ctrl+S" disabled={f.busy || !mayEdit} onClick={() => save(false)}>{w('save')}</Button>
        <Button variant="primary" icon="print" shortcut="Ctrl+P" busy={f.busy} disabled={!mayEdit} onClick={() => save(true)}>{w('savePrint')}</Button>
      </>}>
      <SideLayout mainRef={f.mainRef} nav={FORM_SECS.map(([k, icon, l]) => <NavItem key={k} icon={icon} label={w(l)} active={sec === k} onClick={() => setSec(k)} count={count(k)} />)}>
        <SectionTitle icon={cur[1]} title={w(cur[2])} hint={w(cur[3])} />
        <fieldset className="form-fieldset" disabled={f.busy || !mayEdit}><FormFields sec={sec} v={f.v} set={f.set} errors={f.errors} same={same} /></fieldset>
      </SideLayout>
      {f.boxes}
    </Dialog>
  );
}
