import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import type { BureauRef, EngineerRef } from '../../lib/types';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Checkbox, Chip, Segmented, SelectField, TextArea, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { MessageBox, useHost, useToast } from '../../ui/popups';
import { BureauSearch, EngineerSearch } from '../../ui/SearchBoxes';
import { LtSection } from './EditorParts';
import { useFieldValues, useLetterDialog } from './LetterDialog';
import { LetterSheet } from './LetterSheet';
import { ReadOnlyBar } from './Offices';
import { RichEditor, insertHtmlAtCursor } from './RichEditor';
import {
  FIELDS, chipsToMarkers, errorOf, fieldLabel, fillTemplate, markersToChips, useOffices, useRecipients, useTemplates,
  type FieldScope, type LetterTemplate,
  styleOf, useStyles, type LetterStyle,
} from './letters';
import { useLetterText, type LtKey } from './text';

/**
 * Letter templates in their own tab (0.6.0, Khalat 2026-12-18: templates do
 * not belong in Settings). Three parts, like the letter editor:
 *  - the list (search, For filter, groups that fold, hidden ones last),
 *  - the text on a sheet of paper (or a preview filled with sample or real details),
 *  - the details in folding sections (name and group, kind of letter,
 *    validity and fee, fields, checks, usage).
 */

const SAMPLE: Record<string, string> = {
  'engineer.name': 'هێمن ئەبوبەکر حسێن ئەمین', 'engineer.keu': '20420', 'engineer.rank': 'یاریدەدەر', 'engineer.field': 'کیمیایی',
  'engineer.join_date': '2023/03/14', 'engineer.national_id': '199012345678', 'engineer.branch': 'سلێمانی', 'engineer.university': 'زانکۆی سلێمانی', 'engineer.graduation_year': '2022',
  'bureau.name': 'نووسینگەی ئاسۆ بۆ ڕاوێژکاری ئەندازیاری', 'bureau.keu': '412', 'bureau.type': 'ڕاوێژکاری', 'bureau.fields': 'تەلارسازی، شارستانی، کارەبا، میکانیک', 'bureau.owner': 'ئاراس محەمەد', 'bureau.renewed_year': '2026',
  'letter.recipient': 'بەڕێوەبەرایەتی گشتیی شارەوانییەکانی سلێمانی', 'letter.date': '2026/12/16', 'letter.valid_until': '2027/03/16',
};

const BLANK: LetterTemplate = {
  id: 0, name: '', name_en: null, category: null, description: null, applies_to: 'engineer', language: 'ku', subject: '', layout: 'letter',
  body: '<p></p>', recipient_id: null, valid_days: null, fee: null, active: true, used: 0,
};

type For = 'all' | 'engineer' | 'bureau';
type Mode = 'text' | 'preview';
/** What a click is waiting on while the template has unsaved changes. */
type Pending = { run: () => void } | null;

const forIcon = (a: LetterTemplate['applies_to']) => (a === 'bureau' ? 'building' : a === 'engineer' ? 'user' : 'users');
const usedKeys = (html: string) => [...new Set([...html.matchAll(/\{\{([a-z_.]+)\}\}/g)].map((m) => m[1]))];
const sameGroup = (a: LetterTemplate, b: LetterTemplate) => a.active === b.active && (!a.active || (a.category?.trim() || '') === (b.category?.trim() || ''));
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();

export function TemplatesTab() {
  const l = useLetterText();
  const { t, lang, number } = useI18n();
  const { doc } = useHost();
  const toast = useToast();
  const queryClient = useQueryClient();
  const mayEdit = useAuth().can('letters.templates');
  const mayWrite = useAuth().can('letters.create');
  const openLetter = useLetterDialog();
  const query = useTemplates();
  const list = useMemo(() => query.data ?? [], [query.data]);
  const recipients = useRecipients().data ?? [];
  const styles = useStyles().data ?? [];
  const styleLabel = (x: LetterStyle | null) => (x ? (lang === 'en' ? x.name_en || x.name : x.name) : '');
  const chipLang = lang === 'en' ? 'en' : 'ku';
  const nameOf = (x: LetterTemplate) => (lang === 'en' ? x.name_en || x.name : x.name);

  /* ---- the list ---- */
  const [q, setQ] = useState('');
  const [forFilter, setForFilter] = useState<For>('all');
  const [folded, setFolded] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('keu.tpl.groups') ?? '{}') as Record<string, boolean>; } catch { return {}; }
  });
  const fold = (g: string) => setFolded((f) => { const n = { ...f, [g]: !f[g] }; localStorage.setItem('keu.tpl.groups', JSON.stringify(n)); return n; });
  const shown = list.filter((x) => (forFilter === 'all' || x.applies_to === forFilter || x.applies_to === 'any')
    && (!q.trim() || `${x.name} ${x.name_en ?? ''} ${x.category ?? ''} ${x.subject}`.toLowerCase().includes(q.trim().toLowerCase())));
  const groups = useMemo(() => {
    const out = new Map<string, LetterTemplate[]>();
    for (const x of shown.filter((y) => y.active)) {
      const g = x.category?.trim() || '';
      out.set(g, [...(out.get(g) ?? []), x]);
    }
    // Named groups A–Z, "No group" after them, hidden templates last.
    const named = [...out.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b));
    const rows: [string, string, LetterTemplate[]][] = named.map((g) => [g, g, out.get(g)!]);
    if (out.has('')) rows.push(['', named.length ? l('tpNoGroup') : '', out.get('')!]);
    const hidden = shown.filter((y) => !y.active);
    if (hidden.length) rows.push(['~hidden', l('tpHidden'), hidden]);
    return rows;
  }, [shown, l]); // eslint-disable-line react-hooks/exhaustive-deps
  const categories = [...new Set(list.map((x) => x.category?.trim()).filter(Boolean) as string[])].sort();

  /* ---- the open template ---- */
  const [sel, setSel] = useState<number | null>(null);
  const saved = sel === 0 ? null : list.find((x) => x.id === sel) ?? null;
  const [base, setBase] = useState<LetterTemplate | null>(null);
  const [form, setForm] = useState<LetterTemplate | null>(null);
  const [body, setBody] = useState('');
  const [start, setStart] = useState('');
  const [version, setVersion] = useState(0);
  const [mode, setMode] = useState<Mode>('text');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [deleting, setDeleting] = useState<LetterTemplate | null>(null);

  const load = (tp: LetterTemplate) => {
    const html = markersToChips(tp.body, chipLang);
    setBase(tp); setForm(tp); setBody(html); setStart(html); setVersion((v) => v + 1);
  };
  // The first template once the list loads; a template again after the language changes (chip names).
  useEffect(() => {
    if (sel === null && list.length) { setSel(list[0].id); load(list[0]); }
  }, [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (form) { const html = markersToChips(chipsToMarkers(body), chipLang); setBody(html); setStart(markersToChips(chipsToMarkers(start), chipLang)); setVersion((v) => v + 1); } }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (c: Partial<LetterTemplate>) => form && setForm({ ...form, ...c });
  const dirty = !!form && !!base && (form.id === 0 || body !== start || JSON.stringify({ ...form, body: '' }) !== JSON.stringify({ ...base, body: '' }));
  useDocument(l('tpTab'), 'doc', dirty);

  // Moving away from unsaved changes asks first (Save / Don't save / Cancel).
  const guard = (run: () => void) => (dirty && mayEdit ? setPending({ run }) : run());
  const pick = (x: LetterTemplate) => guard(() => { setSel(x.id); load(x); });
  const makeNew = (from?: LetterTemplate) => guard(() => {
    const tp: LetterTemplate = from
      ? { ...from, id: 0, name: `${from.name} ${l('tpCopyName')}`, name_en: from.name_en ? `${from.name_en} (copy)` : null, used: 0, drafts: 0, last_used: null, updated_at: null, active: true }
      : { ...BLANK, category: forFilter === 'all' ? null : BLANK.category, applies_to: forFilter === 'all' ? 'engineer' : forFilter };
    setSel(0); load(tp); setBase({ ...BLANK, id: -1 }); setMode('text');
  });
  const undo = () => { if (saved) load(saved); else if (list[0]) { setSel(list[0].id); load(list[0]); } };

  const save = async (): Promise<boolean> => {
    if (!form || !mayEdit) return false;
    setBusy(true);
    try {
      const payload = {
        name: form.name, name_en: form.name_en || null, category: form.category || null, description: form.description || null,
        applies_to: form.applies_to, language: form.language, subject: form.subject, layout: form.layout ?? 'letter',
        body: chipsToMarkers(body), recipient_id: form.recipient_id, style_id: form.style_id ?? null, valid_days: form.valid_days,
        fee: form.fee && Number(form.fee) > 0 ? Number(form.fee) : null, active: form.active,
      };
      const id = form.id
        ? (await api.put<Single<{ id: number }>>(`/letter-templates/${form.id}`, payload), form.id)
        : (await api.post<Single<{ id: number }>>('/letter-templates', payload)).data.id;
      const fresh = (await queryClient.fetchQuery({ queryKey: ['letter-templates'], queryFn: () => api.get<Single<LetterTemplate[]>>('/letter-templates').then((r) => r.data), staleTime: 0 }));
      const row = fresh.find((x) => x.id === id);
      setSel(id);
      if (row) load(row);
      toast(l('tpSaved'));
      return true;
    } catch (e) {
      toast(errorOf(e, t('error')), 'bad');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const patch = async (x: LetterTemplate, c: Partial<LetterTemplate>) => {
    const payload = {
      name: x.name, name_en: x.name_en, category: x.category ?? null, description: x.description ?? null, applies_to: x.applies_to, language: x.language,
      subject: x.subject, layout: x.layout ?? 'letter', body: x.body, recipient_id: x.recipient_id, style_id: x.style_id ?? null, valid_days: x.valid_days,
      fee: x.fee && Number(x.fee) > 0 ? Number(x.fee) : null, active: x.active, ...c,
    };
    await api.put(`/letter-templates/${x.id}`, payload);
    await queryClient.invalidateQueries({ queryKey: ['letter-templates'] });
    if (form?.id === x.id) { setForm((f) => (f ? { ...f, ...c } : f)); setBase((b) => (b ? { ...b, ...c } : b)); }
  };
  const move = async (dir: -1 | 1) => {
    if (!saved) return;
    // Moves within its own group (the list shows groups A-Z, templates in their order inside).
    const ids = list.map((x) => x.id);
    const mates = list.filter((x) => sameGroup(x, saved)).map((x) => x.id);
    const k = mates.indexOf(saved.id) + dir;
    if (k < 0 || k >= mates.length) return;
    const i = ids.indexOf(saved.id);
    const j = ids.indexOf(mates[k]);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    queryClient.setQueryData<LetterTemplate[]>(['letter-templates'], ids.map((id) => list.find((x) => x.id === id)!));
    await api.put('/letter-templates/order', { ids });
    await queryClient.invalidateQueries({ queryKey: ['letter-templates'] });
  };
  const remove = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/letter-templates/${deleting.id}`);
      await queryClient.invalidateQueries({ queryKey: ['letter-templates'] });
      const next = list.find((x) => x.id !== deleting.id) ?? null;
      setSel(next?.id ?? null);
      if (next) load(next); else { setForm(null); setBase(null); }
      setDeleting(null);
    } catch (e) {
      toast(errorOf(e, t('error')), 'bad');
    }
  };

  useShortcut(keys.ctrl('n'), () => makeNew(), mayEdit);
  useShortcut(keys.ctrl('s'), () => void save(), mayEdit && dirty);
  useShortcut(keys.ctrl('d'), () => saved && makeNew(saved), mayEdit && !!saved);
  useShortcut(keys.plain('F5'), () => void query.refetch());

  /* ---- checks ---- */
  const markers = form ? usedKeys(chipsToMarkers(body)) : [];
  const wrong = form ? markers.filter((k) => {
    const s = FIELDS.find((f) => f.key === k)?.scope;
    return !s || (s !== 'letter' && form.applies_to !== 'any' && s !== form.applies_to) || (k === 'letter.recipient' && form.layout === 'title');
  }) : [];
  const problems: { tone: 'bad' | 'warn'; text: ReactNode }[] = !form ? [] : [
    !form.name.trim() && { tone: 'bad' as const, text: l('tpChkNoName') },
    !form.subject.trim() && { tone: 'bad' as const, text: form.layout === 'title' ? l('tpChkNoTitle') : l('tpChkNoSubject') },
    !plain(body) && { tone: 'bad' as const, text: l('tpChkEmpty') },
    wrong.length > 0 && { tone: 'warn' as const, text: <>{l('tpChkWrongField')} <b>{wrong.map((k) => fieldLabel(k, chipLang)).join('، ')}</b></> },
    plain(body) && markers.length === 0 && { tone: 'warn' as const, text: l('tpChkNoFields') },
    !form.name_en?.trim() && { tone: 'warn' as const, text: l('tpChkNoEn') },
  ].filter(Boolean) as { tone: 'bad' | 'warn'; text: ReactNode }[];

  const scopes: [FieldScope, LtKey][] = [['engineer', 'ltFieldsEngineer'], ['bureau', 'ltFieldsBureau'], ['letter', 'ltFieldsLetter']];
  const shownScopes = scopes.filter(([s]) => s === 'letter' || !form || form.applies_to === 'any' || form.applies_to === s);
  const [fieldQ, setFieldQ] = useState('');
  const forWord = (a: LetterTemplate['applies_to']) => (a === 'engineer' ? l('ltForEngineers') : a === 'bureau' ? l('ltForBureaus') : l('ltForAnyone'));
  const langWord = (x: LetterTemplate['language']) => (x === 'en' ? l('ltEnglish') : x === 'ar' ? l('ltArabic') : l('ltKurdish'));
  const mates = saved ? list.filter((x) => sameGroup(x, saved)) : [];
  const index = saved ? mates.findIndex((x) => x.id === saved.id) : -1;
  const titleOnly = form?.layout === 'title';
  const ro = !mayEdit;

  return (
    <>
      <Ribbon>
        <RibbonGroup label={l('tpGrTemplate')}>
          <RibbonButton changes icon="plus" label={l('tpRbNew')} onClick={() => makeNew()} disabled={!mayEdit} shortcut="Ctrl+N" />
          <RibbonButton changes icon="save" label={l('tpRbSave')} onClick={() => void save()} disabled={!mayEdit || !dirty || busy} shortcut="Ctrl+S" />
          <RibbonColumn>
            <RibbonSmall changes icon="copy" label={l('tpRbDuplicate')} onClick={() => saved && makeNew(saved)} disabled={!mayEdit || !saved} />
            <RibbonSmall icon="undo" label={l('tpRbUndo')} onClick={undo} disabled={!dirty} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={l('tpGrArrange')}>
          <RibbonColumn>
            <RibbonSmall changes icon="promote" label={l('tpRbUp')} onClick={() => void move(-1)} disabled={!mayEdit || !saved || index <= 0} />
            <RibbonSmall changes icon="demote" label={l('tpRbDown')} onClick={() => void move(1)} disabled={!mayEdit || !saved || index < 0 || index >= mates.length - 1} />
          </RibbonColumn>
          <RibbonColumn>
            {saved?.active === false
              ? <RibbonSmall changes icon="eye" label={l('tpRbShow')} onClick={() => saved && void patch(saved, { active: true })} disabled={!mayEdit} />
              : <RibbonSmall changes icon="void" label={l('tpRbHide')} onClick={() => saved && void patch(saved, { active: false })} disabled={!mayEdit || !saved} />}
            <RibbonSmall changes icon="trash" tone="red" label={l('tpRbDelete')} onClick={() => saved && setDeleting(saved)} disabled={!mayEdit || !saved} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={l('tpGrUse')}>
          <RibbonButton changes icon="letter" label={l('tpRbWrite')} onClick={() => saved && openLetter({ new: true, templateId: saved.id })} disabled={!mayWrite || !saved || !saved.active || dirty} />
        </RibbonGroup>
        <RibbonGroup label={l('tpGrView')}>
          <RibbonColumn>
            <RibbonSmall icon="edit" tone="blue" label={l('tpRbEdit')} pressed={mode === 'text'} onClick={() => setMode('text')} />
            <RibbonSmall icon="eye" tone="blue" label={l('tpRbPreview')} pressed={mode === 'preview'} onClick={() => setMode('preview')} />
          </RibbonColumn>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void query.refetch()} shortcut="F5" />
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(list.length)} {l('tpCount')}{form ? ` · ${form.name || l('ltNewTemplate')}` : ''}{dirty ? ` · ${l('ltUnsaved')}` : ''}</StatusText>

      <div className="tp">
        {/* ---- list ---- */}
        <aside className="tp-list">
          <div className="tp-list-top">
            <div className="tp-search">
              <Icon name="search" size={15} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={l('tpSearchPh')} aria-label={l('tpSearchPh')} />
              {q && <button type="button" aria-label={t('clear')} onClick={() => setQ('')}><Icon name="x" size={13} /></button>}
            </div>
            <Segmented value={forFilter} onValue={setForFilter} options={[{ value: 'all', label: l('tpAll') }, { value: 'engineer', label: l('ltForEngineers') }, { value: 'bureau', label: l('ltForBureaus') }]} />
          </div>
          <div className="tp-list-scroll">
            {sel === 0 && form && (
              <button type="button" className="tp-item on">
                <span className="tp-item-ico new"><Icon name="plus" size={15} /></span>
                <span className="tp-item-text"><b>{form.name || l('ltNewTemplate')}</b><span>{l('ltUnsaved')}</span></span>
              </button>
            )}
            {groups.length === 0 && <div className="empty small">{l('tpNone')}</div>}
            {groups.map(([key, label, rows]) => (
              <div key={key || '-'} className="tp-group">
                {label && (
                  <button type="button" className="tp-group-head" aria-expanded={!folded[key]} onClick={() => fold(key)}>
                    <Icon name="chevd" size={14} />
                    <span className="grow">{label}</span>
                    <span className="tp-count">{number(rows.length)}</span>
                  </button>
                )}
                {!folded[key] && rows.map((x) => (
                  <button key={x.id} type="button" className={`tp-item ${sel === x.id ? 'on' : ''} ${x.active ? '' : 'off'}`} onClick={() => pick(x)} onDoubleClick={() => mayWrite && x.active && openLetter({ new: true, templateId: x.id })}>
                    <span className={`tp-item-ico ${x.applies_to}`}><Icon name={forIcon(x.applies_to)} size={15} /></span>
                    <span className="tp-item-text">
                      <b>{nameOf(x)}{sel === x.id && dirty ? ' •' : ''}</b>
                      <span>{forWord(x.applies_to)} · {langWord(x.language)}{x.layout === 'title' ? ` · ${l('ltLayoutTitle')}` : ''}</span>
                    </span>
                    {x.used > 0 && <span className="tp-used" title={l('tpUsed')}>{number(x.used)}</span>}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </aside>

        {/* ---- the text ---- */}
        <main className="tp-main">
          {!form ? <div className="empty">{l('tpPick')}</div> : (
            <>
              <header className="tp-head">
                <span className={`tp-head-ico ${form.applies_to}`}><Icon name={forIcon(form.applies_to)} size={20} /></span>
                <div className="col grow" style={{ minWidth: 0 }}>
                  <h2>{form.name || l('ltNewTemplate')}</h2>
                  <div className="tp-head-sub">
                    {form.category && <span><Icon name="folder" size={13} /> {form.category}</span>}
                    <span>{forWord(form.applies_to)}</span>
                    <span>{langWord(form.language)}</span>
                    {form.fee && Number(form.fee) > 0 && <span className="ltr">{number(Number(form.fee))} IQD</span>}
                  </div>
                </div>
                {!form.active && <Chip tone="mute">{l('tpHidden')}</Chip>}
                {dirty && <Chip tone="warn">{l('ltUnsaved')}</Chip>}
                <Segmented value={mode} onValue={setMode} options={[{ value: 'text', label: <span className="row" style={{ gap: 6 }}><Icon name="edit" size={14} />{l('tpRbEdit')}</span> }, { value: 'preview', label: <span className="row" style={{ gap: 6 }}><Icon name="eye" size={14} />{l('tpRbPreview')}</span> }]} />
              </header>
              {ro && <div style={{ padding: '0 18px 10px' }}><ReadOnlyBar /></div>}
              {mode === 'text' ? (
                <div className={`tp-editor ${ro ? 'ro' : ''}`}>
                  <RichEditor value={body} version={version} onValue={setBody} dir={form.language === 'en' ? 'ltr' : 'rtl'} minHeight={420}
                    page={(
                      <div className="tp-page-head">
                        {!titleOnly && (
                          <div className="tp-to"><span>{form.language === 'en' ? 'To:' : 'بۆ /'}</span>
                            <i>{recipients.find((r) => r.id === form.recipient_id)?.name ?? l('tpToChosen')}</i>
                          </div>
                        )}
                        <label className={`tp-subject ${titleOnly ? 'title' : ''}`}>
                          {!titleOnly && <span>{form.language === 'en' ? 'Subject:' : 'بابەت /'}</span>}
                          <input value={form.subject} readOnly={ro} onChange={(e) => set({ subject: e.target.value })} placeholder={titleOnly ? l('tpTitlePh') : l('tpSubjectPh')} dir={form.language === 'en' ? 'ltr' : 'rtl'} />
                        </label>
                      </div>
                    )} />
                </div>
              ) : <TemplatePreview form={form} body={chipsToMarkers(body)} />}
            </>
          )}
        </main>

        {/* ---- details ---- */}
        {form && (
          <aside className="tp-side">
            <fieldset disabled={ro} className="tp-side-inner">
              <LtSection id="tp-basics" icon="tag" title={l('tpSecBasics')} defaultOpen summary={[form.name, form.category].filter(Boolean).join(' · ')}>
                <TextField label={l('tpNameKu')} value={form.name} onValue={(v) => set({ name: v })} required />
                <TextField label={l('tpNameEn')} ltr value={form.name_en ?? ''} onValue={(v) => set({ name_en: v })} />
                <TextField label={l('tpCategory')} value={form.category ?? ''} onValue={(v) => set({ category: v })} placeholder={l('tpCategoryPh')} list="tp-categories" />
                <datalist id="tp-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
                <TextArea label={l('tpDescription')} value={form.description ?? ''} onValue={(v) => set({ description: v })} placeholder={l('tpDescriptionPh')} rows={2} />
              </LtSection>
              <LtSection id="tp-letter" icon="letter" title={l('tpSecLetter')} defaultOpen summary={`${forWord(form.applies_to)} · ${langWord(form.language)} · ${titleOnly ? l('ltLayoutTitle') : l('ltLayoutLetter')}`}>
                <div className="field"><label>{l('ltAppliesTo')}</label>
                  <Segmented value={form.applies_to} onValue={(v) => set({ applies_to: v })} options={[{ value: 'engineer', label: l('ltForEngineers') }, { value: 'bureau', label: l('ltForBureaus') }, { value: 'any', label: l('ltForAnyone') }]} />
                </div>
                <div className="field"><label>{l('ltLayout')}</label>
                  <Segmented value={form.layout ?? 'letter'} onValue={(v) => set({ layout: v, ...(v === 'title' ? { recipient_id: null } : {}) })} options={[{ value: 'letter', label: l('ltLayoutLetter') }, { value: 'title', label: l('ltLayoutTitle') }]} />
                </div>
                <SelectField label={l('ltLanguage')} value={form.language} onValue={(v) => set({ language: v as LetterTemplate['language'] })} options={[{ value: 'ku', label: l('ltKurdish') }, { value: 'en', label: l('ltEnglish') }, { value: 'ar', label: l('ltArabic') }]} />
                <SelectField label={l('ltStyle')} value={form.style_id ? String(form.style_id) : ''} onValue={(v) => set({ style_id: v ? Number(v) : null })}
                  options={[{ value: '', label: l('ltStyleUseDefault').replace('{name}', styleLabel(styleOf(styles, null))) }, ...styles.filter((x) => x.active).map((x) => ({ value: String(x.id), label: styleLabel(x) }))]} />
                {!titleOnly && <SelectField label={l('ltDefaultRecipient')} value={form.recipient_id ? String(form.recipient_id) : ''} placeholder="—" onValue={(v) => set({ recipient_id: v ? Number(v) : null })} options={[{ value: '', label: '—' }, ...recipients.map((r) => ({ value: String(r.id), label: r.name }))]} />}
              </LtSection>
              <LtSection id="tp-rules" icon="clock" title={l('tpSecRules')} summary={[form.valid_days ? `${number(form.valid_days)} ${l('tpDays')}` : '', form.fee && Number(form.fee) > 0 ? `${number(Number(form.fee))} IQD` : l('ltNoFee')].filter(Boolean).join(' · ')}>
                <TextField label={l('ltValidDays')} ltr value={form.valid_days ? String(form.valid_days) : ''} onValue={(v) => set({ valid_days: Number(v.replace(/\D/g, '')) || null })} />
                <TextField label={`${l('ltFee')} (IQD)`} ltr value={form.fee ? String(Number(form.fee)) : ''} onValue={(v) => set({ fee: v.replace(/[^\d]/g, '') || null })} placeholder={l('ltNoFee')} />
                <Checkbox label={l('tpActive')} checked={form.active} onValue={(v) => set({ active: v })} />
              </LtSection>
              <LtSection id="tp-fields" icon="list" title={l('tpSecFields')} defaultOpen summary={markers.length ? `${number(markers.length)}` : ''}>
                <span className="muted small">{l('ltFieldsHint')}</span>
                <div className="tp-search small"><Icon name="search" size={14} /><input value={fieldQ} onChange={(e) => setFieldQ(e.target.value)} placeholder={l('tpFieldSearch')} /></div>
                {shownScopes.map(([s, label]) => {
                  const items = FIELDS.filter((x) => x.scope === s && (!fieldQ.trim() || `${x.ku} ${x.en}`.toLowerCase().includes(fieldQ.trim().toLowerCase())));
                  if (!items.length) return null;
                  return (
                    <div key={s} className="col" style={{ gap: 5 }}>
                      <span className="lt-fields-head">{l(label)}</span>
                      <div className="lt-fields-wrap">
                        {items.map((x) => (
                          <button key={x.key} type="button" className={`lt-field ${markers.includes(x.key) ? 'in' : ''}`} disabled={ro || mode !== 'text'}
                            onMouseDown={(e) => { e.preventDefault(); insertHtmlAtCursor(doc, `<span class="lt-field" contenteditable="false" data-f="${x.key}">${lang === 'en' ? x.en : x.ku}</span>&nbsp;`); }}>
                            {markers.includes(x.key) && <Icon name="check" size={11} />}{lang === 'en' ? x.en : x.ku}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </LtSection>
              <LtSection id="tp-checks" icon="check" title={l('tpSecChecks')} defaultOpen alert={problems.some((p) => p.tone === 'bad')} summary={problems.length ? `${number(problems.length)}` : l('tpOk')}>
                {problems.length === 0
                  ? <div className="tp-check ok"><Icon name="check" size={15} /><span>{l('tpOk')}</span></div>
                  : problems.map((p, i) => <div key={i} className={`tp-check ${p.tone}`}><Icon name="alert" size={15} /><span>{p.text}</span></div>)}
              </LtSection>
              {form.id > 0 && (
                <LtSection id="tp-usage" icon="chart" title={l('tpSecUsage')} summary={`${number(form.used)} ${l('tpUsed')}`}>
                  <dl className="tp-facts">
                    <dt>{l('tpUsed')}</dt><dd>{number(form.used)}</dd>
                    <dt>{l('tpDrafts')}</dt><dd>{number(form.drafts ?? 0)}</dd>
                    <dt>{l('tpLastUsed')}</dt><dd className="ltr">{form.last_used?.replace(/-/g, '/') ?? l('tpNever')}</dd>
                    <dt>{l('tpChanged')}</dt><dd className="ltr">{form.updated_at?.slice(0, 16).replace('T', ' ').replace(/-/g, '/') ?? '—'}</dd>
                  </dl>
                  <span className="muted small row" style={{ gap: 6, alignItems: 'flex-start' }}><Icon name="info" size={14} /><span>{l('ltOldVersions')}</span></span>
                </LtSection>
              )}
            </fieldset>
          </aside>
        )}
      </div>

      {pending && (
        <MessageBox kind="question" title={l('tpUnsavedTitle')} onClose={() => setPending(null)} buttons={[
          { label: l('tpRbSave'), primary: true, busy, onClick: () => void save().then((ok) => { if (ok) { const p = pending; setPending(null); p.run(); } }) },
          { label: l('tpDiscard'), onClick: () => { const p = pending; setPending(null); p.run(); } },
          { label: t('cancel'), focus: true, onClick: () => setPending(null) },
        ]}>
          <p>{l('tpUnsavedText')}</p><p><b>{form?.name}</b></p>
        </MessageBox>
      )}
      {deleting && (
        <MessageBox kind="warning" title={l('tpDeleteTitle')} onClose={() => setDeleting(null)}
          buttons={deleting.used + (deleting.drafts ?? 0) > 0
            ? [{ label: l('tpRbHide'), primary: true, onClick: () => { void patch(deleting, { active: false }); setDeleting(null); } }, { label: t('cancel'), focus: true, onClick: () => setDeleting(null) }]
            : [{ label: l('tpRbDelete'), primary: true, onClick: () => void remove() }, { label: t('cancel'), focus: true, onClick: () => setDeleting(null) }]}>
          <p><b>{deleting.name}</b></p>
          <p>{deleting.used + (deleting.drafts ?? 0) > 0 ? l('tpCantDelete') : l('tpDeleteText')}</p>
        </MessageBox>
      )}
    </>
  );
}

/** The template on the letterhead, filled with sample details or a real engineer's or bureau's. */
function TemplatePreview({ form, body }: { form: LetterTemplate; body: string }) {
  const l = useLetterText();
  const { lang } = useI18n();
  const offices = useOffices().data ?? [];
  const recipients = useRecipients().data ?? [];
  const head = offices.find((o) => o.key === 'head') ?? offices[0] ?? null;
  const [who, setWho] = useState<'sample' | 'real'>('sample');
  const [eng, setEng] = useState<(EngineerRef & { id: number }) | null>(null);
  const [bur, setBur] = useState<BureauRef | null>(null);
  const owner = form.applies_to === 'bureau' ? 'bureau' : 'engineer';
  const recipient = recipients.find((r) => r.id === form.recipient_id)?.name ?? SAMPLE['letter.recipient'];
  const today = new Date().toISOString().slice(0, 10);
  const until = form.valid_days ? new Date(Date.now() + form.valid_days * 86400000).toISOString().slice(0, 10) : '';
  const real = useFieldValues(owner, who === 'real' ? eng?.id ?? null : null, who === 'real' ? bur?.id ?? null : null, form.language, { recipient, date: today, valid_until: until });
  const values = who === 'real' && (eng || bur) ? real.values : { ...SAMPLE, 'letter.recipient': recipient };
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = Math.min(1, Math.max(0.4, (width - 48) / 794));
  return (
    <div className="tp-preview">
      <div className="tp-preview-bar">
        <span className="muted small">{l('tpPreviewFor')}</span>
        <Segmented value={who} onValue={setWho} options={[{ value: 'sample', label: l('tpSample') }, { value: 'real', label: l('tpReal') }]} />
        {who === 'real' && (
          <div style={{ width: 300 }}>
            {owner === 'engineer'
              ? <EngineerSearch label="" value={eng?.id ?? null} shown={eng} onValue={(id, e) => setEng(id && e ? { ...e, id } : null)} />
              : <BureauSearch label="" value={bur?.id ?? null} shown={bur} onValue={(_, b) => setBur(b)} />}
          </div>
        )}
      </div>
      <div className="tp-preview-scroll" ref={box}>
        <LetterSheet scale={scale} data={{
          number: '2026/0154', date: today, recipient: form.layout === 'title' ? '' : values['letter.recipient'] ?? recipient, subject: form.subject, layout: form.layout,
          body: fillTemplate(body, values, lang === 'en' ? 'en' : 'ku'), copies_to: [], signer: head?.manager ?? null,
          language: form.language, status: 'issued', verify_code: 'K7Q4-M2XP', verify_url: null, valid_until: until || null, images: true, head, style_id: form.style_id ?? null,
        }} />
      </div>
    </div>
  );
}
