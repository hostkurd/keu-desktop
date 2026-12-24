import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import { latinDigits } from '../../lib/search';
import type { LookupEntry, LookupType, Lookups } from '../../lib/types';
import { keys, useShortcut } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonGroup } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Checkbox, Chip, SearchBox, SelectField, Spinner, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle, Toolbar } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';
import { useFieldsDialog } from '../FieldsDialog';
import { DocTypesDialog } from '../documents/DocTypesDialog';
import { PaymentTypesDialog } from '../payments/PaymentTypesDialog';
import { useAdminText, type AdKey } from './text';
import { useAuth } from '../../lib/auth';
import { LIST_PERMISSIONS } from '../../lib/listPermissions';
import { OfficeDialog } from '../letters/Offices';
import { useOffices } from '../letters/letters';
import { useLetterText } from '../letters/text';

type Special = 'fields' | 'payment-types' | 'document-categories';
const LISTS: { group: AdKey; items: { type: LookupType; label: AdKey; icon: IconName }[] }[] = [
  { group: 'lgPeople', items: [
    { type: 'branches', label: 'ltBranches', icon: 'home' },
    { type: 'cities', label: 'ltCities', icon: 'globe' },
    { type: 'nationalities', label: 'ltNationalities', icon: 'idcard' },
    { type: 'universities', label: 'ltUniversities', icon: 'grad' },
    { type: 'education-levels', label: 'ltLevels', icon: 'grad' },
    { type: 'fields', label: 'ltFields', icon: 'tag' },
    { type: 'engineer-ranks', label: 'ltRanks', icon: 'star' },
    { type: 'work-types', label: 'ltWorkTypes', icon: 'building' },
    { type: 'work-times', label: 'ltWorkTimes', icon: 'clock' },
    { type: 'id-types', label: 'ltIdTypes', icon: 'idcard' },
    { type: 'languages', label: 'ltLanguages', icon: 'globe' },
    { type: 'organizations', label: 'ltOrganizations', icon: 'building' },
  ] },
  { group: 'lgBureaus', items: [
    { type: 'bureau-types', label: 'ltBureauTypes', icon: 'building' },
    { type: 'bureau-statuses', label: 'ltBureauStatuses', icon: 'check' },
    { type: 'bureau-member-roles', label: 'ltMemberRoles', icon: 'crown' },
    { type: 'subscription-plans', label: 'ltPlans', icon: 'calendar' },
  ] },
  { group: 'lgProjects', items: [
    { type: 'project-types', label: 'ltProjectTypes', icon: 'project' },
    { type: 'project-statuses', label: 'ltProjectStatuses', icon: 'check' },
    { type: 'project-staff-roles', label: 'ltStaffRoles', icon: 'users' },
  ] },
  { group: 'lgMoney', items: [
    { type: 'payment-types', label: 'ltPaymentTypes', icon: 'money' },
    { type: 'document-categories', label: 'ltDocTypes', icon: 'folder' },
  ] },
];
const ITEMS = LISTS.flatMap((g) => g.items);
/** What a bureau status does to the yearly fee. Hold and Closed have their own rule. */
const feeRule = (e: LookupEntry): AdKey => (e.kind === 'hold' ? 'adFeeHold' : e.kind === 'closed' ? 'adFeeClosed' : e.must_renew ? 'adFeeCounted' : 'adFeeNone');
const SPECIAL: Special[] = ['fields', 'payment-types', 'document-categories'];
/** Kurdish/Arabic letter forms and digits matched alike, case ignored. */
const normalize = (s: string) => latinDigits(s).toLowerCase().replace(/ك/g, 'ک').replace(/[يى]/g, 'ی').replace(/ة/g, 'ە').replace(/ه(?=\s|$)/g, 'ە');
const missingEn = (e: LookupEntry) => !e.name_en || e.name_en.trim() === '';

/**
 * Every lookup list the user may change (one lists.* permission per list): names in Kurdish and
 * English, order, on/off. "Type English names" turns the English column into
 * text boxes, to fill in the names English reports need. Lists with more to
 * them (fields with specialisations, payment and document types) add new
 * entries in their own managers.
 */
export function ListsView({ nav }: { nav: ReactNode }) {
  const { t, number, name } = useI18n();
  const a = useAdminText();
  const lt = useLetterText();
  const toast = useToast();
  const menu = useMenu();
  const queryClient = useQueryClient();
  const openFields = useFieldsDialog();
  const { can } = useAuth();
  // Only the lists this user may change (LIST_PERMISSIONS).
  const groups = LISTS.map((g) => ({ ...g, items: g.items.filter((i) => can(LIST_PERMISSIONS[i.type])) })).filter((g) => g.items.length > 0);
  const [type, setType] = useState<LookupType>(() => (groups.flatMap((g) => g.items).find((i) => i.type === 'cities') ?? groups[0]?.items[0])?.type ?? 'cities');
  const [q, setQ] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [showOff, setShowOff] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ entry: LookupEntry | null } | null>(null);
  const [fill, setFill] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  // Suggested English names put in the empty boxes (round C): shown in violet until staff save them.
  const [suggested, setSuggested] = useState<Set<number>>(new Set());
  const [suggesting, setSuggesting] = useState(false);
  const [manager, setManager] = useState<Special | null>(null);
  // Branches: the manager who signs the branch's letters and its letterhead.
  const [office, setOffice] = useState<number | null>(null);
  const offices = useOffices({ enabled: type === 'branches' && can('letters.view') });
  const mayOffice = type === 'branches' && can('letters.view');
  const item = ITEMS.find((i) => i.type === type)!;
  const special = (SPECIAL as string[]).includes(type) ? (type as Special) : null;

  // Counts for the side list: active entries from the app's lookups.
  const counts = useQuery({ queryKey: ['lookups'], queryFn: () => api.get<Single<Lookups>>('/lookups').then((r) => r.data), staleTime: 30 * 60 * 1000 });
  const data = useQuery({
    queryKey: ['lookup-admin', type],
    queryFn: () => api.get<Single<LookupEntry[]>>(`/lookups/${type}`, { include_inactive: 1 }).then((r) => r.data),
  });
  const all = data.data ?? [];
  const parents = type === 'fields' ? all.filter((e) => !e.parent_id) : [];
  const branches = counts.data?.branches ?? [];

  const rows = useMemo(() => {
    const words = normalize(q).split(/\s+/).filter(Boolean);
    return all.filter((e) => (showOff || e.is_active) && (!onlyMissing || missingEn(e))
      && words.every((w) => normalize(`${e.name_ku} ${e.name_en ?? ''}`).includes(w)));
  }, [all, q, showOff, onlyMissing]);
  const chosen = rows.find((r) => r.id === selected) ?? null;
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);
  useEffect(() => { setDrafts({}); setQ(''); setSuggested(new Set()); }, [type]);

  const suggest = async () => {
    setSuggesting(true);
    try {
      const r = await api.get<Single<Record<string, string>>>(`/lookups/${type}/english`);
      const ids = Object.keys(r.data).map(Number).filter((id) => !(drafts[id] ?? '').trim());
      setDrafts((d) => ({ ...d, ...Object.fromEntries(ids.map((id) => [id, r.data[String(id)]])) }));
      setSuggested(new Set(ids));
      setFill(true);
      toast(ids.length ? a('adSuggested').replace('{n}', number(ids.length)) : a('adNoSuggestions'), ids.length ? 'ok' : 'bad');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally { setSuggesting(false); }
  };

  const missing = (lt: LookupType) => (counts.data?.[lt] ?? []).filter(missingEn).length;
  const changed = Object.entries(drafts).filter(([id, v]) => (all.find((e) => e.id === Number(id))?.name_en ?? '') !== v.trim());

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['lookup-admin'] }),
    queryClient.invalidateQueries({ queryKey: ['lookups'] }),
  ]);
  const toggle = async (e: LookupEntry) => {
    try {
      await api.put(`/lookups/${type}/${e.id}`, { is_active: !e.is_active });
      await refresh();
      toast(e.is_active ? t('switchOff') : t('switchOn'));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    }
  };
  const saveDrafts = async () => {
    setSaving(true);
    let done = 0;
    try {
      for (const [id, v] of changed) {
        await api.put(`/lookups/${type}/${id}`, { name_en: v.trim() || null });
        done++;
      }
      setDrafts({});
      setSuggested(new Set());
      toast(`${t('saved')} · ${number(done)}`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setSaving(false);
      await refresh();
    }
  };
  const addNew = () => {
    if (type === 'fields') openFields();
    else if (special) setManager(special);
    else setEditing({ entry: null });
  };

  const columns: Column<LookupEntry>[] = [
    { key: 'id', label: '#', width: '7%', ltr: true, render: (e) => <span className="muted">{e.id}</span> },
    { key: 'ku', label: t('nameKu'), width: fill ? '36%' : '34%', render: (e) => (
      <span className="row" style={{ gap: 8 }}>
        <Icon name={item.icon} size={14} className="c-blue" />
        <span>{e.name_ku}</span>
        {e.system_key && <Chip tone="info">{t('paySystemType')}</Chip>}
      </span>
    ) },
    { key: 'en', label: t('nameEn'), width: fill ? '45%' : '30%', ltr: true, render: (e) => (fill
      ? <input className={`input ${missingEn(e) && !(drafts[e.id] ?? '').trim() ? 'missing' : ''} ${suggested.has(e.id) && drafts[e.id] !== undefined ? 'suggested' : ''}`}
          title={suggested.has(e.id) ? a('adSuggestedHint') : undefined} dir="ltr" spellCheck={false} style={{ height: 26, width: '100%', textAlign: 'left' }}
          value={drafts[e.id] ?? e.name_en ?? ''} placeholder={e.name_ku}
          onClick={(ev) => ev.stopPropagation()} onDoubleClick={(ev) => ev.stopPropagation()} onKeyDown={(ev) => ev.stopPropagation()}
          onChange={(ev) => setDrafts({ ...drafts, [e.id]: ev.target.value })} />
      : missingEn(e) ? <Chip tone="warn">{a('adMissingEn')}</Chip> : e.name_en) },
    ...(type === 'fields' && !fill ? [{ key: 'parent', label: a('adPartOf'), width: '15%', render: (e: LookupEntry) => name(all.find((p) => p.id === e.parent_id)) || <span className="muted">—</span> }] : []),
    ...(type === 'bureau-types' && !fill ? [{ key: 'head', label: t('headOfDept'), width: '18%', render: (e: LookupEntry) => (e.needs_head ? <Chip tone="head"><Icon name="crown" size={12} />{t('required')}</Chip> : <span className="muted">—</span>) }] : []),
    ...(type === 'bureau-statuses' && !fill ? [{ key: 'renew', label: a('adFee'), width: '24%', render: (e: LookupEntry) => <Chip tone={e.kind === 'hold' ? 'info' : e.kind !== 'closed' && e.must_renew ? 'warn' : 'mute'}>{a(feeRule(e))}</Chip> }] : []),
    ...(type === 'project-statuses' && !fill ? [{ key: 'finished', label: a('adFinished'), width: '18%', render: (e: LookupEntry) => (e.is_finished ? <Chip tone="info"><Icon name="check" size={12} />{a('adFinished')}</Chip> : <span className="muted">—</span>) }] : []),
    ...(mayOffice && !fill ? [{ key: 'manager', label: lt('ltBranchManager'), width: '18%', render: (e: LookupEntry) => {
      const o = offices.data?.find((x) => x.branch_id === e.id);
      return o?.manager ? <span className="row" style={{ gap: 6 }}><Icon name="stamp" size={13} />{o.manager.name}</span> : <Chip tone="warn">{lt('ltNoManager')}</Chip>;
    } }] : []),
    ...(type === 'cities' && !fill ? [{ key: 'branch', label: t('branch'), width: '15%', render: (e: LookupEntry) => name(branches.find((b) => b.id === e.branch_id)) || <span className="muted">—</span> }] : []),
    ...(fill ? [] : [
      { key: 'sort', label: t('sortOrder'), width: '9%', ltr: true, render: (e: LookupEntry) => number(e.sort_order) },
      { key: 'state', label: t('status'), width: '10%', render: (e: LookupEntry) => (e.is_active ? <Chip tone="ok">{t('active')}</Chip> : <Chip tone="mute">{t('inactiveEntry')}</Chip>) },
    ]),
  ];
  // The two optional columns share the room of the Kurdish and English names.
  if (columns.length === 6 && !fill) { columns[1].width = '27%'; columns[2].width = '24%'; }

  useShortcut(keys.ctrl('n'), addNew);
  useShortcut(keys.plain('F5'), () => void data.refetch());
  useShortcut(keys.plain('F2'), () => chosen && setEditing({ entry: chosen }), !!chosen && !fill);
  useShortcut(keys.ctrl('s'), () => void saveDrafts(), fill && changed.length > 0);

  const rowMenu = (e: LookupEntry, x: number, y: number) => menu.open({
    x, y, head: name(e),
    items: [
      { label: t('edit'), icon: 'edit', shortcut: 'F2', onSelect: () => setEditing({ entry: e }) },
      { label: e.is_active ? t('switchOff') : t('switchOn'), icon: e.is_active ? 'pause' : 'check', disabled: !!e.system_key || !!e.kind, onSelect: () => void toggle(e) },
      ...(special ? [{ separator: true } as const, { label: a('adOpenManager'), icon: 'gear' as IconName, onSelect: () => (type === 'fields' ? openFields(e.id) : setManager(special)) }] : []),
      ...(mayOffice ? [{ separator: true } as const, { label: lt('ltEditOffice'), icon: 'stamp' as IconName, shortcut: 'Ctrl+M', onSelect: () => setOffice(e.id) }] : []),
    ],
  });
  useShortcut(keys.ctrl('m'), () => chosen && setOffice(chosen.id), mayOffice && !!chosen);

  return (
    <>
      <Ribbon>
        <RibbonGroup label={a('adLists')}>
          <RibbonButton icon="plus" label={t('rbAdd')} onClick={addNew} shortcut="Ctrl+N" />
          <RibbonButton icon="edit" label={t('rbEdit')} onClick={() => chosen && setEditing({ entry: chosen })} disabled={!chosen || fill} shortcut="F2" />
          <RibbonButton icon={chosen && !chosen.is_active ? 'check' : 'pause'} tone={chosen && !chosen.is_active ? 'green' : 'gray'} label={chosen && !chosen.is_active ? t('switchOn') : t('switchOff')}
            onClick={() => chosen && void toggle(chosen)} disabled={!chosen || !!chosen.system_key || !!chosen.kind || fill} />
          {special && <RibbonButton icon="gear" label={a('adOpenManager')} onClick={() => (type === 'fields' ? openFields() : setManager(special))} />}
          {mayOffice && <RibbonButton icon="stamp" tone="blue" label={lt('ltEditOffice')} onClick={() => chosen && setOffice(chosen.id)} disabled={!chosen || fill} shortcut="Ctrl+M" />}
        </RibbonGroup>
        <RibbonGroup label={t('nameEn')}>
          <RibbonButton icon="globe" tone="violet" label={a('adMissingEn')} pressed={onlyMissing} onClick={() => setOnlyMissing(!onlyMissing)} />
          <RibbonButton icon="edit" tone="violet" label={a('adTypeEn')} pressed={fill} onClick={() => setFill(!fill)} />
          <RibbonButton icon="wand" tone="violet" label={a('adSuggest')} onClick={() => void suggest()} disabled={missing(type) === 0 || suggesting} />
          <RibbonButton icon="save" tone="green" label={t('save')} onClick={() => void saveDrafts()} disabled={!fill || changed.length === 0} shortcut="Ctrl+S" />
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void data.refetch()} shortcut="F5" />
        </RibbonGroup>
        <RibbonGroup label={t('view')}>
          <RibbonButton icon="eye" label={a('adSwitchedOff')} pressed={showOff} onClick={() => setShowOff(!showOff)} />
        </RibbonGroup>
      </Ribbon>
      <StatusText>{a(item.label)} · {number(rows.length)} {a('adEntries')}</StatusText>

      <Pane width={250}>
        {nav}
        {groups.map((g) => (
          <div key={g.group}>
            <PaneTitle>{a(g.group)}</PaneTitle>
            <div style={{ padding: '0 6px' }} className="col">
              {g.items.map((i) => {
                const gaps = missing(i.type);
                return (
                  <NavItem key={i.type} icon={i.icon} active={type === i.type} onClick={() => setType(i.type)}
                    label={a(i.label)}
                    count={gaps > 0 ? <span className="c-amber" title={a('adMissingEnLong')}>{number(gaps)} <Icon name="globe" size={11} /></span> : number(counts.data?.[i.type]?.length ?? 0)} />
                );
              })}
            </div>
          </div>
        ))}
        <div style={{ height: 12 }} />
      </Pane>

      <div className="col grow">
        <Toolbar>
          <SearchBox value={q} onValue={setQ} placeholder={a('adSearchList')} width={300} />
          {onlyMissing && (
            <button type="button" className="chip info" onClick={() => setOnlyMissing(false)}>{a('adMissingEnLong')} <Icon name="x" size={11} /></button>
          )}
          <span className="grow" />
          {fill && changed.length > 0 && (
            <>
              <span className="small c-amber">{number(changed.length)} {a('adUnsaved')}</span>
              <Button size="sm" onClick={() => setDrafts({})}>{t('cancel')}</Button>
              <Button size="sm" variant="primary" icon="save" busy={saving} onClick={() => void saveDrafts()}>{t('save')}</Button>
            </>
          )}
          {data.isFetching && <Spinner size={16} />}
          <span className="muted small">{number(rows.length)} {a('adEntries')}</span>
        </Toolbar>
        {(fill || missing(type) > 0) && (
          <div className="row small" style={{ gap: 8, padding: '7px 14px', background: '#f4f0fd', borderBottom: '1px solid var(--line-2)' }}>
            <Icon name="globe" size={15} className="c-violet" />
            <span className="grow">{fill ? (suggested.size ? a('adSuggestedBar').replace('{n}', number(suggested.size)) : a('adTypeEnHint')) : `${number(missing(type))} ${a('adMissingEnLong')}. ${a('adMissingEnHint')}`}</span>
            {!fill && <Button size="sm" icon="edit" onClick={() => { setFill(true); setOnlyMissing(true); }}>{a('adTypeEn')}</Button>}
            {missing(type) > 0 && suggested.size === 0 && <Button size="sm" icon="wand" busy={suggesting} onClick={() => void suggest()}>{a('adSuggest')}</Button>}
          </div>
        )}
        <DataTable label={a(item.label)} columns={columns} rows={rows} rowKey={(e) => e.id} selected={selected}
          onSelect={(e) => setSelected(e.id)} onOpen={(e) => !fill && setEditing({ entry: e })} onContextMenu={rowMenu}
          dim={(e) => !e.is_active} loading={data.isLoading} empty={t('noResults')} />
        <div className="pager"><span className="muted small row" style={{ gap: 6 }}><Icon name="info" size={13} />{special ? a('adOwnManager') : a('adOffHint')}</span></div>
      </div>

      <Menu state={menu.state} onClose={menu.close} />
      {editing && <EntryDialog type={type} title={a(item.label)} entry={editing.entry} parents={parents} branches={branches} onSaved={refresh} onClose={() => setEditing(null)} />}
      {office !== null && <OfficeDialog officeKey={String(office)} onClose={() => setOffice(null)} />}
      {manager === 'payment-types' && <PaymentTypesDialog onClose={() => { setManager(null); void refresh(); }} />}
      {manager === 'document-categories' && <DocTypesDialog onClose={() => { setManager(null); void refresh(); }} />}
    </>
  );
}

/** Add or change one entry: Kurdish and English names, order, on/off (+ branch of a city). */
function EntryDialog({ type, title, entry, parents, branches, onSaved, onClose }: {
  type: LookupType; title: string; entry: LookupEntry | null; parents: LookupEntry[]; branches: LookupEntry[]; onSaved: () => Promise<unknown>; onClose: () => void;
}) {
  const { t, name } = useI18n();
  const a = useAdminText();
  const toast = useToast();
  const [ku, setKu] = useState(entry?.name_ku ?? '');
  const [en, setEn] = useState(entry?.name_en ?? '');
  const [sort, setSort] = useState(String(entry?.sort_order ?? 0));
  const [active, setActive] = useState(entry?.is_active ?? true);
  const [branch, setBranch] = useState(entry?.branch_id ? String(entry.branch_id) : '');
  const [parent, setParent] = useState(entry?.parent_id ? String(entry.parent_id) : '');
  const [needsHead, setNeedsHead] = useState(entry?.needs_head ?? false);
  const [finished, setFinished] = useState(entry?.is_finished ?? false);
  const [mustRenew, setMustRenew] = useState(entry?.must_renew ?? false);
  /** Active, On hold and Closed keep their fee rule; the app's own statuses stay on. */
  const fixedFee = entry?.kind === 'active' || entry?.kind === 'hold' || entry?.kind === 'closed';
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = { name_ku: ku, name_en: en.trim() || null, sort_order: Number(sort) || 0 };
      if (!entry?.system_key && !entry?.kind) body.is_active = active;
      if (type === 'cities') body.branch_id = branch ? Number(branch) : null;
      if (type === 'fields') body.parent_id = parent ? Number(parent) : null;
      if (type === 'bureau-types') body.needs_head = needsHead;
      if (type === 'bureau-statuses') body.must_renew = fixedFee ? entry?.must_renew : mustRenew;
      if (type === 'project-statuses') body.is_finished = finished;
      if (type === 'subscription-plans' && !entry) Object.assign(body, { yearly_amount: 0, currency: 'IQD' });
      if (entry) await api.put(`/lookups/${type}/${entry.id}`, body);
      else await api.post(`/lookups/${type}`, body);
      await onSaved();
      toast(t('saved'));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(err.errors)) found[key] = fieldError(err.field(key) ?? '', t);
        setErrors(found);
      } else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={entry ? a('adEditEntry') : a('adNewEntry')} subtitle={title} icon="list" width={540} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && ku.trim()) void save(); }}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} disabled={!ku.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="form-grid cols-2" style={{ padding: 0 }}>
        <TextField label={t('nameKu')} required value={ku} onValue={setKu} error={errors.name_ku} fieldClass="span-2" autoFocus />
        <TextField label={t('nameEn')} ltr value={en} onValue={setEn} error={errors.name_en} fieldClass="span-2" hint={en.trim() ? undefined : a('adMissingEnHint')} />
        {type === 'cities' && (
          <SelectField label={t('branch')} value={branch} onValue={setBranch} placeholder={a('adNone')} fieldClass="span-2"
            options={branches.map((b) => ({ value: String(b.id), label: name(b) }))} />
        )}
        {type === 'fields' && (
          <SelectField label={a('adPartOf')} value={parent} onValue={setParent} placeholder={a('adNone')} fieldClass="span-2"
            options={parents.filter((p) => p.id !== entry?.id).map((p) => ({ value: String(p.id), label: name(p) }))} />
        )}
        {type === 'bureau-types' && (
          <div className="span-2 col" style={{ gap: 2 }}>
            <Checkbox label={a('adNeedsHead')} checked={needsHead} onValue={setNeedsHead} />
            <span className="muted small">{a('adNeedsHeadHint')}</span>
          </div>
        )}
        {type === 'project-statuses' && (
          <div className="span-2 col" style={{ gap: 2 }}>
            <Checkbox label={a('adFinishes')} checked={finished} onValue={setFinished} />
            <span className="muted small">{a('adFinishesHint')}</span>
          </div>
        )}
        {type === 'bureau-statuses' && (
          <div className="span-2 col" style={{ gap: 2 }}><SelectField label={a('adFee')} value={fixedFee ? 'fixed' : mustRenew ? '1' : '0'} onValue={(v) => setMustRenew(v === '1')} disabled={fixedFee}
            options={fixedFee ? [{ value: 'fixed', label: a(feeRule(entry!)) }] : [{ value: '1', label: a('adFeeCounted') }, { value: '0', label: a('adFeeNone') }]} />
            <span className="muted small">{fixedFee ? a('adFeeFixed') : a('adFeeHint')}</span></div>
        )}
        <TextField label={t('sortOrder')} value={sort} onValue={(v) => setSort(v.replace(/[^\d-]/g, ''))} error={errors.sort_order} ltr />
        <div style={{ alignSelf: 'end', paddingBottom: 8 }}>
          <Checkbox label={t('active')} checked={active} onValue={setActive} disabled={!!entry?.system_key || !!entry?.kind} />
        </div>
      </div>
    </Dialog>
  );
}
