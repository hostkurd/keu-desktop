import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { calculateTax, ratesOf, TAX_KINDS, useAreaTaxTables, type TaxKind } from '../../lib/areaTax';
import { useI18n } from '../../lib/i18n';
import { useSettings } from '../../lib/settings';
import type { BureauRef, Project, ProjectBrief } from '../../lib/types';
import { Button, Checkbox } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { GroupBox } from '../../ui/layout';
import { Dialog, MessageBox, useToast } from '../../ui/popups';
import { BureauSearch } from '../../ui/SearchBoxes';
import { formatAmount } from '../payments/amount';
import { Code, digits } from './common';
import { DetailFields, detailsBody, NO_DETAILS, useProjectRefresh, useProjectSave, type Details } from './form';
import type { NewProjectStart } from './ProjectDialog';
import { useProjectText } from './projectText';

type Row = { on: boolean; bureau: BureauRef | null; /** Supervision only: typed by hand. */ tax: string };

/** One window for a new project: its details, and the bureau of each work it already has. */
export function NewProject({ start = {}, onSaved, onPeek, onClose }: { start?: NewProjectStart; onSaved: (id: number) => void; onPeek: (id: number) => void; onClose: () => void }) {
  const { t, number } = useI18n();
  const p = useProjectText();
  const toast = useToast();
  const { confirmUnsaved } = useSettings();
  const refresh = useProjectRefresh();
  const { run, errors, setErrors, clear, busy, failBox } = useProjectSave();
  const tables = useAreaTaxTables();
  const kind = start.kind ?? (start.bureau ? 'supervision' : undefined);
  const [values, setValues] = useState<Details>({ ...NO_DETAILS, size_m2: start.area ?? '' });
  const [rows, setRows] = useState<Record<TaxKind, Row>>(() => Object.fromEntries(TAX_KINDS.map((k) => [k, { on: k === kind, bureau: k === kind ? start.bureau ?? null : null, tax: '' }])) as Record<TaxKind, Row>);
  const [leaving, setLeaving] = useState(false);
  const [first] = useState(() => JSON.stringify([values, rows]));
  const dirty = JSON.stringify([values, rows]) !== first;

  const change = (k: TaxKind, to: Partial<Row>) => {
    setRows((old) => ({ ...old, [k]: { ...old[k], ...to } }));
    clear(k, `${k}.tax`);
  };
  const area = Number(values.size_m2) || 0;
  const taxes = useMemo(() => Object.fromEntries((['design', 'checking'] as const).map((k) => {
    const rates = ratesOf(tables.data, k);
    return [k, rates ? calculateTax(area, rates).tax : null];
  })) as Partial<Record<TaxKind, number | null>>, [tables.data, area]);
  const ownCheck = rows.design.on && rows.checking.on && !!rows.design.bureau && rows.design.bureau.id === rows.checking.bureau?.id;

  const save = async () => {
    if (busy || ownCheck) return;
    const chosen = TAX_KINDS.filter((k) => rows[k].on);
    const empty: Record<string, string> = Object.fromEntries(chosen.filter((k) => !rows[k].bureau).map((k) => [k, p('chooseBureau')]));
    if (values.name.trim() === '') empty.name = t('errRequired');
    if (values.owner_name.trim() === '') empty.owner_name = t('errRequired');
    if (chosen.some((k) => k !== 'supervision') && area <= 0) empty.size_m2 = p('needArea');
    if (Object.keys(empty).length > 0) return setErrors(empty);
    const works = chosen.map((k) => ({ tax_kind: k, bureau_id: rows[k].bureau!.id, ...(k === 'supervision' && rows[k].tax !== '' ? { tax: Number(rows[k].tax) } : {}) }));
    const done = await run(() => api.post<Single<Project>>('/projects', { ...detailsBody(values), works }), () => void save());
    if (!done) {
      // "works.0.bureau_id" -> the row it is about.
      setErrors((old) => Object.fromEntries(Object.entries(old).map(([key, text]) => {
        const [, i, field] = key.match(/^works\.(\d+)\.(\w+)$/) ?? [];
        return [i === undefined ? key : field === 'tax' ? `${chosen[Number(i)]}.tax` : chosen[Number(i)], text];
      })));
      return;
    }
    await refresh(done.data);
    toast(`${t('saved')}: ${done.data.code}`);
    onSaved(done.data.id);
  };
  const close = () => (dirty && confirmUnsaved ? setLeaving(true) : onClose());

  return (
    <Dialog title={t('newProject')} subtitle={<span>{p('code')}: <Code c="PROJ-…" /> <span className="muted">{p('codeHint')}</span></span>}
      icon="project" iconTone="amber" width={900} closeOnOverlay={false} onClose={close}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); } }}
      footer={<><span className="grow" /><Button onClick={close}>{t('cancel')}</Button><Button variant="primary" icon="check" shortcut="Ctrl+S" busy={busy} disabled={ownCheck} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <GroupBox icon="project" title={p('project')} columns={3}>
          <DetailFields brief v={values} errors={errors} set={(to) => { setValues((v) => ({ ...v, ...to })); clear(...Object.keys(to)); }} />
        </GroupBox>
        <Similar values={values} path="/projects/similar" onOpen={(x) => onPeek(x.id)} />
        <GroupBox icon="building" title={p('works')} columns={0}>
          <div className="p-wrows">
            {TAX_KINDS.map((k) => {
              const row = rows[k];
              return (
                <div key={k} className="p-wrow">
                  <Checkbox label={<b>{p(k)}</b>} checked={row.on} onValue={(on) => change(k, on ? { on } : { on, bureau: null, tax: '' })} />
                  <BureauSearch label={p(k)} value={row.bureau?.id ?? null} shown={row.bureau} error={errors[k] ?? (k === 'checking' && ownCheck ? p('ownCheck') : undefined)} onValue={(_, bureau) => change(k, { bureau, on: !!bureau || row.on })} />
                  {k === 'supervision' ? (
                    <span className="p-wtax row" style={{ gap: 6 }}>
                      <input className={`input ltr ${errors['supervision.tax'] ? 'invalid' : ''}`} dir="ltr" inputMode="decimal" maxLength={18} disabled={!row.on} aria-label={t('supervisionTax')} placeholder={t('taxDue')} title={errors['supervision.tax']}
                        value={formatAmount(row.tax)} onChange={(e) => change(k, { tax: digits(formatAmount(e.target.value)) })} /> IQD
                    </span>
                  ) : <span className="p-wtax">{row.on && taxes[k] !== null && area > 0 ? <><b className="ltr">{number(taxes[k] ?? 0)}</b> IQD</> : <span className="muted">—</span>}</span>}
                </div>
              );
            })}
          </div>
          <p className="muted small" style={{ margin: '10px 0 0' }}>{p('worksHint')}</p>
        </GroupBox>
      </div>
      {failBox}
      {leaving && (
        <MessageBox kind="warning" title={t('unsavedTitle')} onClose={() => setLeaving(false)}
          buttons={[{ label: t('discardChanges'), onClick: onClose, primary: true }, { label: t('keepEditing'), onClick: () => setLeaving(false), focus: true }]}>
          {t('unsavedText')}
        </MessageBox>
      )}
    </Dialog>
  );
}

/** Warns while a project is typed: this owner has projects already. `path`: cashiers ask through the payments. */
export function Similar({ values, path, onOpen, action }: { values: { owner_name: string; name?: string; location?: string; size_m2?: string }; path: string; onOpen: (x: ProjectBrief) => void; action?: string }) {
  const { number } = useI18n();
  const p = useProjectText();
  const owner = values.owner_name.trim();
  const [asked, setAsked] = useState({ owner_name: '', name: '', location: '', size_m2: '' });
  useEffect(() => {
    const id = setTimeout(() => setAsked({ owner_name: owner, name: values.name?.trim() ?? '', location: values.location?.trim() ?? '', size_m2: values.size_m2 ?? '' }), 400);
    return () => clearTimeout(id);
  }, [owner, values.name, values.location, values.size_m2]);
  const found = useQuery({
    queryKey: ['projects', 'similar', path, asked],
    queryFn: () => api.get<Single<ProjectBrief[]>>(path, Object.fromEntries(Object.entries(asked).filter(([, v]) => v !== ''))).then((r) => r.data),
    enabled: asked.owner_name.length >= 3,
    placeholderData: (old) => old,
  });
  const rows = owner.length >= 3 && asked.owner_name.length >= 3 ? (found.data ?? []).slice(0, 3) : [];
  if (rows.length === 0) return null;
  return (
    <div className="dup-box" style={{ margin: 0 }} role="status">
      <span className="row"><Icon name="alert" size={15} /><b>{p('similar')}</b></span>
      {rows.map((x) => (
        <span key={x.id} className="row" style={{ gap: 10 }}>
          <Code c={x.code} />
          <span className="grow">{[x.name, x.location].filter(Boolean).join(' · ')}{x.size_m2 && <> · <span className="ltr">{number(Number(x.size_m2))}</span> {p('sqm')}</>}</span>
          <button type="button" className="linkish" onClick={() => onOpen(x)}>{action ?? p('open')}</button>
        </span>
      ))}
    </div>
  );
}
