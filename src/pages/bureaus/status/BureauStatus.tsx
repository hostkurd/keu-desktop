import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { useI18n } from '../../../lib/i18n';
import { useLookups } from '../../../lib/lookups';
import { Button, Checkbox, Chip, DateField, SelectField, Spinner, TextArea, TextField } from '../../../ui/controls';
import { DataTable, type Column } from '../../../ui/DataTable';
import { Icon, type IconName } from '../../../ui/Icon';
import { LoadFailed } from '../../../ui/connection';
import { GroupBox } from '../../../ui/layout';
import { Dialog, useToast } from '../../../ui/popups';
import { useReportViewer } from '../../reports/ReportViewer';
import { Framed } from '../BureauParts';
import { KINDS, cash, feeOf, fetchAccount, holdEnd, owes, refreshStatus, spanOf, unpriced, useAccount, useStatusKinds, type Kind, type LedgerRow, type LedgerYear, type Period, type YearState } from './data';

const useW = () => { const { lang } = useI18n(); return useCallback((ku: string, en: string) => (lang === 'ku' ? ku : en), [lang]); };
const KIND_ICON: Record<Kind, IconName> = { active: 'check', hold: 'pause', frozen: 'lock', suspended: 'alert', closed: 'x' };
const KIND_TONE: Record<Kind, 'ok' | 'info' | 'warn' | 'bad'> = { active: 'ok', hold: 'info', frozen: 'warn', suspended: 'warn', closed: 'bad' };

/** The status of a bureau, in its colour. */
export function StatusChip({ id }: { id: number | null | undefined }) {
  const kind = useStatusKinds().kindOf(id);
  const lookups = useLookups();
  return id ? <Chip tone={kind ? KIND_TONE[kind] : 'mute'}>{lookups.label('bureau-statuses', id)}</Chip> : null;
}

/** Opens the "Change status" window of a bureau. */
type Open = (id: number, onSaved?: () => void) => void;
const Ctx = createContext<Open>(() => {});
export const useBureauStatus = () => useContext(Ctx);
export function BureauStatusProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ id: number; onSaved?: () => void; n: number } | null>(null);
  const show = useCallback<Open>((id, onSaved) => setOpen((o) => ({ id, onSaved, n: (o?.n ?? 0) + 1 })), []);
  return <Ctx.Provider value={show}>{children}{open && <StatusDialog key={open.n} id={open.id} onSaved={open.onSaved} onClose={() => setOpen(null)} />}</Ctx.Provider>;
}

/** Who may change a bureau's status: closed bureaus are opened again only with `bureaus.reopen` (Khalat, 2026-12-24). */
export function useMayChangeStatus() {
  const { can } = useAuth(); const kinds = useStatusKinds();
  return (statusId: number | null | undefined) => can(kinds.kindOf(statusId) === 'closed' ? 'bureaus.reopen' : 'bureaus.edit');
}

type Box = { year: number; state: YearState | 'next' };
/** The bureau's years as small boxes: paid, partly paid, owed, no fee. */
function YearStrip({ years }: { years: Box[] }) {
  const w = useW();
  const text: Record<Box['state'], string> = { paid: w('دراوە', 'Paid'), partly_paid: w('بەشێکی ماوە', 'Partly paid'), unpaid: w('قەرزارە', 'Owes'), hold: w('لێخۆشبوو', 'No fee'), none: w('پارەی لەسەر نییە', 'No fee due'), next: w('ئەژمار دەکرێت', 'Counted') };
  return <div className="ystrip">{years.map((y) => <div key={y.year} className={`ybox ${y.state}`}><b className="ltr">{y.year}</b><span>{text[y.state]}</span></div>)}</div>;
}

const RULES: Record<Kind, { by: [string, string]; fee: [string, string] }> = {
  active: { by: ['کارکردنی ئاسایی', 'Working normally'], fee: ['کرێی ساڵانە ئەژمار دەکرێت', 'Yearly fee is counted'] },
  hold: { by: ['بە داواکاری خاوەن', 'Asked by the owner'], fee: ['لەو ساڵانەدا پارە نادات', 'No fee for those years'] },
  frozen: { by: ['بە بڕیاری KEU', 'Decided by KEU'], fee: ['کرێی ساڵانە ئەژمار دەکرێت', 'Yearly fee is counted'] },
  suspended: { by: ['لە کارکردن ڕاگیراوە', 'Stopped from work'], fee: ['کرێی ساڵانە ئەژمار دەکرێت', 'Yearly fee is counted'] },
  closed: { by: ['تەنها بە مۆڵەتی تایبەت دەکرێتەوە', 'Reopened only with permission'], fee: ['دوای داخستن ئەژمار ناکرێت', 'No fee after closing'] },
};

function StatusDialog({ id, onSaved, onClose }: { id: number; onSaved?: () => void; onClose: () => void }) {
  const w = useW();
  // Read again each time the window opens (another PC may have changed it), and never while it is open.
  const account = useQuery({ queryKey: ['bureau-status', id], queryFn: () => fetchAccount(id), staleTime: Infinity, gcTime: 0 });
  if (!account.data) {
    return (
      <Dialog title={w('گۆڕینی دۆخی نووسینگە', 'Change bureau status')} icon="building" iconTone="violet" width={920} onClose={onClose}>
        {account.error ? <LoadFailed error={account.error} onRetry={() => void account.refetch()} onClose={onClose} /> : <Spinner />}
      </Dialog>
    );
  }
  return account.data.row.kind === 'closed' ? <ReopenForm {...account.data} onSaved={onSaved} onClose={onClose} /> : <StatusForm {...account.data} onSaved={onSaved} onClose={onClose} />;
}

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/** Saves a status change: the toast, the lists behind the window, or the server's message. */
function useSave(row: LedgerRow, onSaved: (() => void) | undefined, onClose: () => void) {
  const { t } = useI18n(); const toast = useToast(); const qc = useQueryClient(); const [busy, setBusy] = useState(false);
  const save = async (path: 'status' | 'reopen', body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api.post(`/bureaus/${row.bureau.id}/${path}`, body);
      toast(`${t('saved')}: ${row.bureau.keu_id} · ${row.bureau.name}`);
      onClose();
      void refreshStatus(qc, row.bureau.id);
      onSaved?.();
    } catch (e) {
      setBusy(false);
      toast(e instanceof ApiError ? Object.keys(e.errors).map((k) => e.field(k)).find(Boolean) ?? e.message : t('error'), 'bad');
    }
  };
  return { busy, save };
}

/** What the bureau owes after the change. */
function StillOwes({ years }: { years: LedgerYear[] }) {
  const w = useW(); const { number } = useI18n();
  return (
    <div className={`row small ${years.length ? 'c-red' : 'c-green'}`} style={{ gap: 6 }}><Icon name={years.length ? 'alert' : 'check'} size={14} />
      <span>{years.length ? <>{w('قەرزی دەمێنێتەوە', 'Still owes')}: <b className="ltr">{years.map((y) => y.year).join(' - ')}</b>{!unpriced(years) && <> · <b className="ltr">{cash(years, 'remaining', number)}</b></>}</> : w('هیچ قەرزێکی نامێنێت', 'Owes nothing')}</span></div>
  );
}

/** Opens a closed bureau again and asks from which year the yearly fee is counted. */
function ReopenForm({ row, thisYear, onSaved, onClose }: { row: LedgerRow; thisYear: number; onSaved?: () => void; onClose: () => void }) {
  const w = useW(); const { t } = useI18n(); const { can } = useAuth(); const { busy, save } = useSave(row, onSaved, onClose);
  const today = day(new Date()); const closing = row.current; const lastYear = closing?.last_year ?? null;
  const registered = row.bureau.registered ? Number(row.bureau.registered.slice(0, 4)) : null;
  const first = row.years[0]?.year ?? thisYear;
  // The first year that can be counted again: after the last one counted, or after the registration year.
  const least = lastYear !== null ? lastYear + 1 : registered !== null ? registered + 1 : first;
  const [from, setFrom] = useState(today); const [counted, setCounted] = useState(String(Math.max(thisYear, least)));
  const [doc, setDoc] = useState(''); const [reason, setReason] = useState('');

  const start = Number(counted); const at = (y: number) => row.years.find((x) => x.year === y);
  const strip: Box[] = range(first, Math.max(thisYear + 1, start)).map((year) => {
    const state = at(year)?.state ?? 'none';
    return { year, state: state !== 'none' || year < start ? state : year <= thisYear ? 'unpaid' : 'next' };
  });
  const debts = row.years.map((y) => (y.state === 'none' && y.year >= start ? { ...y, state: 'unpaid' as const, due: row.price, remaining: row.price, currency: row.currency } : y)).filter(owes);
  const skipped = strip.filter((y) => y.state === 'none' && y.year >= least).map((y) => y.year);
  const problem = !from || from > today ? w('بەروارەکە نابێت لە داهاتوودا بێت', 'The date can’t be in the future')
    : closing?.starts_on && from < closing.starts_on ? w('بەروارەکە نابێت پێش داخستنەکە بێت', 'The date can’t be before the bureau was closed')
    : !reason.trim() ? w('هۆکار بنووسە', 'Type the reason') : '';

  const may = can('bureaus.reopen');
  return (
    <Dialog title={w('کردنەوەی نووسینگەی داخراو', 'Open a closed bureau again')} icon="building" iconTone="violet" width={may ? 920 : 560} closeOnOverlay={false} onClose={onClose}
      subtitle={<span className="row" style={{ gap: 6 }}><span>{row.bureau.keu_id} · {row.bureau.name}</span><StatusChip id={row.bureau.status_id} /></span>}
      footer={!may ? <><span className="grow" /><Button onClick={onClose}>{t('close')}</Button></>
        : <><span className="muted small">{problem}</span><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" icon="check" busy={busy} disabled={!!problem} onClick={() => void save('reopen', { from, counted_from: start, doc_no: doc.trim() || null, reason: reason.trim() })}>{w('نووسینگەکە بکەرەوە', 'Open the bureau')}</Button></>}>
      {!may ? (
        <div className="note-box st-bad"><Icon name="lock" size={16} /><span>{w('ئەم نووسینگەیە داخراوە. تەنها ئەو ڕۆڵانە دەتوانن بیکەنەوە کە مۆڵەتیان هەیە.', 'This bureau is closed. Only roles with permission can open it again.')}</span></div>
      ) : (
        <div className="st-body">
          <GroupBox title={w('وردەکاری', 'Details')} icon="edit" columns={2}>
            <DateField label={w('بەرواری کردنەوە', 'Opened on')} required value={from} onValue={setFrom} />
            <SelectField label={w('کرێی ساڵانە لە ساڵی', 'Fee counted from year')} value={counted} onValue={setCounted} options={range(least, Math.max(thisYear + 1, least)).reverse().map((y) => ({ value: String(y), label: String(y) }))} />
            <TextField label={w('ژمارەی فەرمان', 'Decision no.')} value={doc} onValue={setDoc} ltr fieldClass="span-2" />
            <TextArea label={w('هۆکار', 'Reason')} required value={reason} onValue={setReason} fieldClass="span-2" />
          </GroupBox>
          <GroupBox title={w('کرێی ساڵانە دوای ئەم گۆڕانکارییە', 'Yearly fee after this change')} icon="money" columns={0}>
            <YearStrip years={strip} />
            <StillOwes years={debts} />
            <span className="muted small">{skipped.length
              ? <>{w('بەبێ کرێ دەمێنێتەوە', 'Stays without a fee')}: <span className="ltr">{skipped.join(', ')}</span>. {w('ئەگەر بە هەڵە داخرابوو، ساڵێکی کۆنتر هەڵبژێرە.', 'If it was closed by mistake, choose an earlier year.')}</>
              : w('هیچ ساڵێک بەبێ کرێ نامێنێتەوە.', 'No year stays without a fee.')}</span>
          </GroupBox>
        </div>
      )}
    </Dialog>
  );
}

function StatusForm({ row, thisYear, holdAhead, onSaved, onClose }: { row: LedgerRow; thisYear: number; holdAhead: number; onSaved?: () => void; onClose: () => void }) {
  const w = useW(); const { t } = useI18n(); const kinds = useStatusKinds(); const { busy, save } = useSave(row, onSaved, onClose);
  const now = row.kind; const today = day(new Date()); const held = row.hold_years;
  const openHold = row.periods.find((p) => p.kind === 'hold' && !p.ended_on);
  const [kind, setKind] = useState<Kind | null>(null);
  const [from, setFrom] = useState(today); const [until, setUntil] = useState('');
  const [free, setFree] = useState<number[]>(held); const [again, setAgain] = useState(String(thisYear)); const [last, setLast] = useState(String(thisYear));
  const [doc, setDoc] = useState(''); const [reason, setReason] = useState(''); const [sure, setSure] = useState(false);
  const choose = (k: Kind) => {
    setKind(k); setFree(held); setSure(false);
    // Changing the years of a hold keeps its request number and reason.
    setDoc(k === 'hold' ? openHold?.doc_no ?? '' : ''); setReason(k === 'hold' ? openHold?.reason ?? '' : '');
  };

  const at = (y: number): LedgerYear | undefined => row.years.find((x) => x.year === y);
  const first = row.years[0]?.year ?? thisYear;
  // The years that can be put on hold: with a fee and nothing paid, up to two years ahead.
  const holdable = range(first, Math.max(thisYear + holdAhead, ...held)).filter((y) => { const s = at(y)?.state; return s === undefined || s === 'unpaid' || s === 'hold'; });

  // A year taken off hold is owed again at the bureau's price.
  const back = kind === 'hold' ? held.filter((y) => !free.includes(y)) : kind === 'active' && now === 'hold' ? held.filter((y) => y >= Number(again)) : [];
  const debts = row.years.map((y) => (back.includes(y.year) && y.year <= thisYear ? { ...y, state: 'unpaid' as const, due: row.price, remaining: row.price, currency: row.currency } : y)).filter(owes);
  const after = kind === 'hold' ? debts.filter((y) => !free.includes(y.year)) : kind === 'closed' ? debts.filter((y) => y.year <= Number(last) || y.state === 'partly_paid') : debts;
  const strip: Box[] = range(first, Math.max(thisYear + 1, ...held, ...(kind === 'hold' ? free : []))).map((year) => {
    const state = at(year)?.state ?? (held.includes(year) ? 'hold' : 'next');
    if (kind === 'hold' && free.includes(year)) return { year, state: 'hold' };
    if (back.includes(year)) return { year, state: year <= thisYear ? 'unpaid' : 'next' };
    if (kind === 'closed' && year > Number(last) && state !== 'paid' && state !== 'partly_paid') return { year, state: 'none' };
    return { year, state };
  });

  const adds = free.some((y) => !held.includes(y));
  const problem = !kind ? w('دۆخی نوێ هەڵبژێرە', 'Choose the new status')
    : kind === 'hold' && !free.length && !held.length ? w('لانیکەم یەک ساڵ هەڵبژێرە', 'Choose at least one year')
    : kind !== 'hold' && (!from || from > today) ? w('بەروارەکە نابێت لە داهاتوودا بێت', 'The date can’t be in the future')
    : (kind === 'frozen' || kind === 'suspended') && until && until < today ? w('بەرواری کۆتایی تێپەڕیوە', 'The end date has passed')
    : (kind === 'hold' ? adds : kind !== 'active') && !reason.trim() ? w('هۆکار بنووسە', 'Type the reason')
    : kind === 'closed' && !sure ? w('پشتڕاستی بکەرەوە کە دادەخرێت', 'Confirm that it is closed') : '';

  const submit = () => save('status', {
    kind, doc_no: doc.trim() || null, reason: reason.trim() || null,
    ...(kind === 'hold' ? { years: free } : { from }),
    ...(kind === 'frozen' || kind === 'suspended' ? { until: until || null } : {}),
    ...(kind === 'active' && now === 'hold' ? { counted_from: Number(again) } : {}),
    ...(kind === 'closed' ? { last_year: Number(last), confirm: sure } : {}),
  });

  const choices = KINDS.filter((k) => kinds.idOf(k) !== undefined && (k !== now || k === 'hold'));
  const next = free.find((y) => y > thisYear);
  const holdNote = !free.length ? row.hold_years.length > 0 && w('هەڵپەساردنەکە لادەبرێت و کرێی ئەو ساڵانە ئەژمار دەکرێتەوە.', 'The hold is taken off, and the fee of those years counts again.')
    : free.includes(thisYear) ? w(`نووسینگەکە لە 1ی کانوونی دووەمی ${holdEnd(free, thisYear) + 1} خۆکارانە دەبێتەوە بە کارا.`, `It becomes active again by itself on 1 January ${holdEnd(free, thisYear) + 1}.`)
    : next ? w(`ئێستا هەڵنەپەسێردراوە و لە 1ی کانوونی دووەمی ${next} هەڵدەپەسێردرێت.`, `It is not on hold now and goes on hold on 1 January ${next}.`)
    : w('دۆخی ئێستای ناگۆڕێت، تەنها کرێی ئەو ساڵانە ناگیرێت.', 'Its status now does not change. Only those years have no fee.');

  return (
    <Dialog title={w('گۆڕینی دۆخی نووسینگە', 'Change bureau status')} icon="building" iconTone="violet" width={920} closeOnOverlay={false} onClose={onClose}
      subtitle={<span className="row" style={{ gap: 6 }}><span>{row.bureau.keu_id} · {row.bureau.name}</span><StatusChip id={row.bureau.status_id} /></span>}
      footer={<><span className="muted small">{problem}</span><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant={kind === 'closed' ? 'danger' : 'primary'} icon={kind === 'closed' ? 'lock' : 'check'} busy={busy} disabled={!!problem} onClick={() => void submit()}>{kind === 'closed' ? w('داخستنی نووسینگە', 'Close the bureau') : t('save')}</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <div className="st-kinds" style={{ gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label={w('دۆخی نوێ', 'New status')}>
          {choices.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={`st-kind ${k} ${kind === k ? 'on' : ''}`} onClick={() => choose(k)}>
              <span className="row" style={{ gap: 7 }}><Icon name={KIND_ICON[k]} size={16} /><b>{kinds.label(k)}</b></span>
              <span>{k === now ? w('گۆڕینی ساڵەکانی', 'Change its years') : w(...RULES[k].by)}</span><span className="fee">{w(...RULES[k].fee)}</span>
            </button>
          ))}
        </div>
        {kind && (
          <div className="st-body">
            <GroupBox title={w('وردەکاری', 'Details')} icon="edit" columns={2}>
              {kind === 'hold' ? (
                <div className="field span-2"><label>{w('ساڵانی هەڵپەساردن', 'Years on hold')} <span className="req">*</span></label>
                  <div className="st-years" role="group" aria-label={w('ساڵانی هەڵپەساردن', 'Years on hold')}>
                    {holdable.map((y) => (
                      <button key={y} type="button" role="checkbox" aria-checked={free.includes(y)} className={`st-year ${free.includes(y) ? 'on' : ''}`} onClick={() => setFree(free.includes(y) ? free.filter((x) => x !== y) : [...free, y].sort())}>
                        <span className="box">{free.includes(y) && <Icon name="check" size={12} />}</span><b className="ltr">{y}</b>
                      </button>
                    ))}
                  </div>
                  <span className="hint">{w('هەر ساڵێک لە 1ی کانوونی دووەم تا 31ی کانوونی یەکەمە. ساڵی پارەدراو هەڵناپەسێردرێت.', 'Each year runs from 1 January to 31 December. A paid year can’t be put on hold.')}</span>
                </div>
              ) : <>
                <DateField label={kind === 'closed' ? w('بەرواری داخستن', 'Closed on') : w('لە بەرواری', 'From')} required value={from} onValue={setFrom} />
                {kind === 'closed' ? (
                  <SelectField label={w('دوایین ساڵ کە ئەژمار دەکرێت', 'Last year the fee is counted')} value={last} onValue={setLast} options={[thisYear, thisYear - 1, thisYear - 2].map((y) => ({ value: String(y), label: String(y) }))} />
                ) : kind !== 'active' ? (
                  <DateField label={w('تا بەرواری (ئارەزوومەندانە)', 'Until (optional)')} value={until} onValue={setUntil} />
                ) : now === 'hold' ? (
                  <SelectField label={w('کرێی ساڵانە لە ساڵی', 'Fee counted from year')} value={again} onValue={setAgain} options={[thisYear, thisYear + 1].map((y) => ({ value: String(y), label: String(y) }))} />
                ) : <span />}
              </>}
              <TextField label={kind === 'hold' ? w('ژمارەی داواکاری', 'Request no.') : w('ژمارەی فەرمان', 'Decision no.')} value={doc} onValue={setDoc} ltr fieldClass="span-2" />
              <TextArea label={w('هۆکار', 'Reason')} required={kind !== 'active'} value={reason} onValue={setReason} fieldClass="span-2" />
            </GroupBox>
            <div className="col" style={{ gap: 12, minWidth: 0 }}>
              <GroupBox title={w('کرێی ساڵانە دوای ئەم گۆڕانکارییە', 'Yearly fee after this change')} icon="money" columns={0}>
                <YearStrip years={strip} />
                <StillOwes years={after} />
                {kind === 'hold' && holdNote && <span className="muted small">{holdNote}</span>}
                {(kind === 'frozen' || kind === 'suspended') && <span className="muted small">{w('ساڵەکانی ئەم ماوەیە لە ڕاپۆرتی قەرزدا دەردەکەون.', 'The years of this period show in the owed report.')}</span>}
              </GroupBox>
              {kind === 'closed' && (
                <div className="note-box st-bad"><Icon name="alert" size={16} /><div className="col" style={{ gap: 8 }}>
                  <span>{w('دوای پاشەکەوتکردن، تەنها ئەو ڕۆڵانە دەتوانن ئەم نووسینگەیە بکەنەوە کە مۆڵەتیان هەیە. قەرزە کۆنەکانی لە ڕاپۆرتەکاندا دەمێننەوە.', 'After saving, only roles with permission can open this bureau again. Its old debts stay in the reports.')}</span>
                  <Checkbox label={<b>{w('دڵنیام، نووسینگەکە دابخە', 'I am sure, close the bureau')}</b>} checked={sure} onValue={setSure} />
                </div></div>
              )}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Bureau window > Status: the status now, the years it pays or not, and every status period. */
export function BureauStatusSection({ bureauId }: { bureauId: number }) {
  const w = useW(); const { t, number } = useI18n(); const { can } = useAuth(); const lookups = useLookups(); const kinds = useStatusKinds(); const may = useMayChangeStatus(); const change = useBureauStatus(); const report = useReportViewer();
  const account = useAccount(bureauId);
  if (!account.data) return account.error ? <LoadFailed error={account.error} onRetry={() => void account.refetch()} /> : <Spinner />;
  const { row, thisYear } = account.data;
  const now = row.kind; const cur = row.current; const debts = row.years.filter(owes);
  const planned = now === 'hold' ? [] : row.hold_years.filter((y) => y > thisYear);
  const columns: Column<Period>[] = [
    { key: 'kind', label: t('status'), width: '16%', render: (p) => <Chip tone={KIND_TONE[p.kind]}><Icon name={KIND_ICON[p.kind]} size={12} />{kinds.label(p.kind)}</Chip> },
    { key: 'from', label: w('لە', 'From'), width: '12%', ltr: true, render: (p) => spanOf(p)[0] },
    { key: 'until', label: w('تا', 'Until'), width: '12%', ltr: true, render: (p) => spanOf(p)[1] },
    { key: 'fee', label: w('کرێی ساڵانە', 'Yearly fee'), width: '22%', render: (p) => feeOf(p, w) },
    { key: 'doc', label: w('ژ. نووسراو', 'Doc no.'), width: '10%', ltr: true, render: (p) => [p.doc_no, p.end_doc_no].filter(Boolean).join(' / ') || '—' },
    { key: 'why', label: w('هۆکار', 'Reason'), width: '28%', render: (p) => {
      const opened = p.end_reason && `${w('کرایەوە', 'Opened again')}: ${p.end_reason}`;
      return <span title={[p.reason, p.created_by_name, opened, p.ended_by_name].filter(Boolean).join(' · ')}>{[p.reason, opened].filter(Boolean).join(' · ') || '—'}</span>;
    } },
  ];
  return (
    <>
      <div className={`st-now ${now ?? ''}`}>
        <span className="st-ico"><Icon name={now ? KIND_ICON[now] : 'building'} size={22} /></span>
        <div className="col grow" style={{ gap: 2 }}>
          <b style={{ fontSize: 16 }}>{lookups.label('bureau-statuses', row.bureau.status_id)}</b>
          {now && <span className="small">
            {cur?.kind === 'hold' ? <><span className="ltr">{cur.years.join(', ')}</span> · </> : cur?.starts_on ? <><span className="ltr">{cur.starts_on}</span>{cur.ends_on && <> {w('تا', 'to')} <span className="ltr">{cur.ends_on}</span></>} · </> : ''}
            {w(...RULES[now].by)} · {w(...RULES[now].fee)}{planned.length > 0 && <> · {w('هەڵدەپەسێردرێت لە', 'On hold in')} <span className="ltr">{planned.join(', ')}</span></>}
          </span>}
        </div>
        {can('reports.view') && <Button icon="print" onClick={() => report('bureau-statement', { bureau: String(bureauId), bureau__label: row.bureau.name, bureau__no: String(row.bureau.keu_id) })}>{w('کەشفی حساب', 'Statement')}</Button>}
        {may(row.bureau.status_id) && <Button variant="primary" icon="edit" onClick={() => change(bureauId)}>{now === 'closed' ? w('کردنەوەی نووسینگە', 'Open again') : w('گۆڕینی دۆخ', 'Change status')}</Button>}
      </div>
      <div className="row" style={{ justifyContent: 'space-between', margin: '14px 0 6px' }}><b>{w('کرێی ساڵانە', 'Yearly fee')}</b>
        {debts.length > 0 ? <span className="c-red small"><b>{w('قەرز', 'Owes')}: <span className="ltr">{!unpriced(debts) ? cash(debts, 'remaining', number) : debts.map((y) => y.year).join(' - ')}</span></b></span> : <span className="c-green small"><b>{w('هیچ قەرزی نییە', 'Owes nothing')}</b></span>}</div>
      <YearStrip years={row.years} />
      <b style={{ margin: '16px 0 6px' }}>{w('مێژووی دۆخەکان', 'Status history')}</b>
      {row.periods.length === 0 ? <div className="empty" style={{ padding: 18 }}>{w('هەمیشە کارا بووە', 'Always active')}</div>
        : <Framed minHeight={120}><DataTable columns={columns} rows={row.periods} rowKey={(p) => p.id} label={w('مێژووی دۆخەکان', 'Status history')} dim={(p) => !!p.ended_on} /></Framed>}
    </>
  );
}
