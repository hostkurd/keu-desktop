import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import type { LookupEntry } from '../../lib/types';
import { Button, Chip, Empty, Field, Spinner, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem } from '../../ui/layout';
import { Dialog, Menu, SectionTitle, useMenu, useToast } from '../../ui/popups';
import { useMoney } from './common';
import { formatAmount } from './amount';
import { useTaxText } from '../projects/taxText';

/**
 * Payment types: what engineers, bureaus and supervision projects pay. A type
 * can carry a default amount that the New payment form fills in. Types are
 * never deleted (old payments point at them): they are switched off.
 * Changing needs lists.payment-types; everyone else sees the list read-only.
 */

type Side = NonNullable<LookupEntry['applies_to']>;
const SIDES: { side: Side; icon: IconName }[] = [
  { side: 'engineer', icon: 'user' },
  { side: 'bureau', icon: 'building' },
  { side: 'project', icon: 'home' },
];

export function PaymentTypesDialog({ first = 'engineer', onClose }: { first?: Side; onClose: () => void }) {
  const { t, name, number } = useI18n();
  const w = useTaxText();
  const { can } = useAuth();
  const money = useMoney();
  const menu = useMenu();
  const toast = useToast();
  const queryClient = useQueryClient();
  const manage = can('lists.payment-types');
  const [side, setSide] = useState<Side>(first);
  const [showOff, setShowOff] = useState(false);
  const [editing, setEditing] = useState<{ entry: LookupEntry | null } | null>(null);

  const data = useQuery({
    queryKey: ['lookup-admin', 'payment-types'],
    queryFn: () => api.get<Single<LookupEntry[]>>('/lookups/payment-types', { include_inactive: 1 }).then((r) => r.data),
  });
  const all = data.data ?? [];
  const count = (s: Side) => all.filter((e) => e.applies_to === s && e.is_active).length;
  const rows = all.filter((e) => e.applies_to === side && (showOff || e.is_active));
  const sideLabel = (s: Side) => (s === 'engineer' ? t('engineers') : s === 'bureau' ? t('bureaus') : t('projects'));

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['lookup-admin', 'payment-types'] }),
      queryClient.invalidateQueries({ queryKey: ['lookups'] }),
    ]);
  };
  const toggle = async (e: LookupEntry) => {
    try {
      await api.put(`/lookups/payment-types/${e.id}`, { is_active: !e.is_active });
      await refresh();
      toast(e.is_active ? t('switchOff') : t('switchOn'));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    }
  };

  const columns: Column<LookupEntry>[] = [
    { key: 'name', label: t('payType'), width: '46%', render: (e) => (
      <span className="row" style={{ gap: 8, minWidth: 0 }}>
        <Icon name="tag" size={14} className="c-blue" />
        <span>{name(e)}</span>
        {e.system_key && <Chip tone="info">{t('paySystemType')}</Chip>}
      </span>
    ) },
    { key: 'amount', label: t('payDefaultAmount'), width: '30%', render: (e) => (e.system_key ? <span className="muted">{e.system_key.startsWith('tax_') ? (e.system_key === 'tax_supervision' ? '—' : w('byArea')) : t('feeByRank')}</span> : e.default_amount ? <b className="ltr">{money(e.default_amount, e.default_currency ?? undefined)}</b> : <span className="muted">{t('payNoDefault')}</span>) },
    { key: 'state', label: t('status'), width: '24%', render: (e) => (e.is_active ? <Chip tone="ok">{t('active')}</Chip> : <Chip tone="mute">{t('inactiveEntry')}</Chip>) },
  ];

  return (
    <Dialog title={t('payTypesTitle')} subtitle={t('payTypesHint')} icon="money" iconTone="green" width={900} height={580} bare onClose={onClose}
      footer={<>
        <label className="row small muted" style={{ gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} />{t('showInactive')}
        </label>
        <span className="grow" />
        {!manage && <Chip tone="info">{t('readOnly')}</Chip>}
        <Button variant="primary" onClick={onClose}>{t('close')}</Button>
      </>}>
      <nav className="side-nav" style={{ width: 230, gap: 2 }}>
        <div className="pane-title" style={{ padding: '2px 4px 6px' }}>{t('payWhoPays')}</div>
        {SIDES.map(({ side: s, icon }) => (
          <NavItem key={s} icon={icon} label={sideLabel(s)} active={side === s} onClick={() => setSide(s)} count={number(count(s))} />
        ))}
      </nav>
      <div className="side-main fill">
        <SectionTitle icon={SIDES.find((x) => x.side === side)!.icon} title={sideLabel(side)} hint={side === 'project' ? t('payProjectTypeHint') : undefined} />
        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          <Button icon="plus" variant="primary" disabled={!manage} onClick={() => setEditing({ entry: null })}>{t('payTypeNew')}</Button>
          <span className="grow" />
          <span className="muted small">{number(rows.length)} {rows.length === 1 ? t('payTypeCountOne') : t('payTypesCount')}</span>
        </div>
        {data.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>{t('payNoTypes')}</Empty> : (
          <div style={{ display: 'flex', flex: '1 1 auto', minHeight: 120, border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden' }}>
            <DataTable columns={columns} rows={rows} rowKey={(e) => e.id} label={t('payTypesTitle')} dim={(e) => !e.is_active}
              onOpen={(e) => manage && setEditing({ entry: e })}
              onContextMenu={(e, x, y) => menu.open({ x, y, head: name(e), items: [
                { label: t('edit'), icon: 'edit', disabled: !manage, onSelect: () => setEditing({ entry: e }) },
                { label: e.is_active ? t('switchOff') : t('switchOn'), icon: e.is_active ? 'pause' : 'check', disabled: !manage || !!e.system_key, onSelect: () => void toggle(e) },
              ] })} />
          </div>
        )}
      </div>
      <Menu state={menu.state} onClose={menu.close} />
      {editing && <TypeDialog entry={editing.entry} side={side} onSaved={refresh} onClose={() => setEditing(null)} />}
    </Dialog>
  );
}

function TypeDialog({ entry, side, onSaved, onClose }: { entry: LookupEntry | null; side: Side; onSaved: () => Promise<void>; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [ku, setKu] = useState(entry?.name_ku ?? '');
  const [en, setEn] = useState(entry?.name_en ?? '');
  const [appliesTo, setAppliesTo] = useState<Side>(entry?.applies_to ?? side);
  const [amount, setAmount] = useState(entry?.default_amount ? formatAmount(String(Number(entry.default_amount))) : '');
  const [currency, setCurrency] = useState<'IQD' | 'USD'>(entry?.default_currency ?? 'IQD');
  const [sort, setSort] = useState(String(entry?.sort_order ?? 0));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const value = amount.replace(/,/g, '');
      const body = {
        name_ku: ku, name_en: en || null, applies_to: appliesTo, sort_order: Number(sort) || 0,
        default_amount: value ? Number(value) : null, default_currency: value ? currency : null,
      };
      if (entry) await api.put(`/lookups/payment-types/${entry.id}`, body);
      else await api.post('/lookups/payment-types', body);
      await onSaved();
      toast(t('saved'));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(err.errors)) found[key] = fieldError(err.field(key) ?? '', t);
        setErrors(found);
      } else if (err instanceof ApiError && err.status === 409) setErrors({ name_ku: err.message });
      else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const seg = <T extends string>(label: string, value: T, options: { value: T; label: ReactNode }[], onValue: (v: T) => void) => (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onValue(o.value)}>{o.label}</button>
      ))}
    </div>
  );

  return (
    <Dialog title={entry ? t('payTypeEdit') : t('payTypeNew')} icon="tag" width={560} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && ku.trim()) void save(); }}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} disabled={!ku.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="form-grid cols-2">
        <TextField label={t('nameKu')} required value={ku} onValue={setKu} error={errors.name_ku} fieldClass="span-2" />
        <TextField label={t('nameEn')} value={en} onValue={setEn} error={errors.name_en} ltr fieldClass="span-2" />
        <Field label={t('payWhoPays')} error={errors.applies_to} className="span-2">
          {() => seg(t('payWhoPays'), appliesTo, [
            { value: 'engineer', label: <><Icon name="user" size={15} />{t('engineer')}</> },
            { value: 'bureau', label: <><Icon name="building" size={15} />{t('bureau')}</> },
            { value: 'project', label: <><Icon name="home" size={15} />{t('payProjectType')}</> },
          ], setAppliesTo)}
        </Field>
{!entry?.system_key && <>
        <TextField label={t('payDefaultAmount')} ltr className="amount-input" inputMode="decimal" value={amount} error={errors.default_amount}
          placeholder={t('payNoDefault')} onValue={(x) => setAmount(formatAmount(x))} />
        <Field label={t('currency')} error={errors.default_currency}>
          {() => seg(t('currency'), currency, [{ value: 'IQD', label: 'IQD' }, { value: 'USD', label: 'USD' }], setCurrency)}
        </Field>
        <div className="span-2 muted small" style={{ marginTop: -6 }}>{t('payDefaultHint')}</div>
</>}
        <TextField label={t('sortOrder')} value={sort} onValue={(v) => setSort(v.replace(/[^\d-]/g, ''))} error={errors.sort_order} ltr />
      </div>
    </Dialog>
  );
}
