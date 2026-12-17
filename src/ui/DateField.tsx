import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../lib/i18n';
import { Field } from './controls';
import { Icon } from './Icon';
import { useDropdownPlacement } from './LookupPicker';
import { useEscapeLayer, useHost } from './popups';

/*
 * A date field like a Windows date box (Khalat, 2026-12-17): type the date
 * (dashes are put in for you), paste it in almost any common form, or pick it
 * from a calendar. Up/Down change the part under the cursor. Saved as
 * YYYY-MM-DD, the way the union writes dates.
 */

const MONTHS = {
  ku: ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەممووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
/** The week starts on Saturday, as in Kurdistan. */
const WEEKDAYS = { ku: ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'هـ'], en: ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr'] };
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
export const todayIso = () => { const n = new Date(); return iso(n.getFullYear(), n.getMonth() + 1, n.getDate()); };

/** Kurdish/Arabic and Persian digits as 0-9. */
function westernDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0));
}

export type DateProblem = 'format' | 'year' | 'month' | 'day';
type Parsed = { ok: true; value: string } | { ok: false; problem: DateProblem; month?: number; days?: number };

/**
 * Reads a typed or pasted date: 2009-12-01, 2009/12/1, 20091201, and
 * day-first 1/12/2009, 01.12.2009, 01122009 (year last = day first, as
 * written in Kurdistan).
 */
export function parseDate(text: string): Parsed {
  const s = westernDigits(text).trim();
  let y: number, m: number, d: number;
  let parts = s.split(/[\s\-/.\\,]+/).filter(Boolean);
  if (parts.length === 1 && /^\d{8}$/.test(parts[0])) {
    const t = parts[0];
    parts = Number(t.slice(0, 4)) >= MIN_YEAR ? [t.slice(0, 4), t.slice(4, 6), t.slice(6)] : [t.slice(0, 2), t.slice(2, 4), t.slice(4)];
  }
  if (parts.length !== 3 || !parts.every((p) => /^\d+$/.test(p))) return { ok: false, problem: 'format' };
  if (parts[0].length === 4) [y, m, d] = parts.map(Number);
  else if (parts[2].length === 4) [d, m, y] = parts.map(Number);
  else return { ok: false, problem: 'format' };
  if (y < MIN_YEAR || y > MAX_YEAR) return { ok: false, problem: 'year' };
  if (m < 1 || m > 12) return { ok: false, problem: 'month' };
  const days = daysIn(y, m);
  if (d < 1 || d > days) return { ok: false, problem: 'day', month: m, days };
  return { ok: true, value: iso(y, m, d) };
}

/**
 * While typing, the dashes go in by themselves: 2009 → 2009-, 2009-12 → 2009-12-.
 * Anything else (day first, slashes, a dash the person typed after a one-digit
 * month) is left as typed and read when the field is left.
 */
function shape(raw: string): string {
  const s = westernDigits(raw).replace(/[^\d\-/.]/g, '').slice(0, 10);
  const parts = s.split('-');
  const regular = /^\d*$/.test(parts.join('')) && (parts.length === 1 || (parts[0].length === 4 && parts.slice(1, -1).every((p) => p.length === 2)));
  if (!regular) return s;
  const d = parts.join('').slice(0, 8);
  const year = Number(d.slice(0, 4));
  if (d.length < 4 || year < MIN_YEAR || year > MAX_YEAR) return s;
  return d.slice(0, 4) + '-' + d.slice(4, 6) + (d.length >= 6 ? '-' + d.slice(6) : '');
}

export function DateField({ label, value, onValue, error, required, fieldClass, disabled }: {
  label: ReactNode; value: string; onValue: (v: string) => void; error?: string; required?: boolean; fieldClass?: string; disabled?: boolean;
}) {
  const { t, lang } = useI18n();
  const [problem, setProblem] = useState<Parsed | null>(null);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const backspace = useRef(false);

  const message = (p: Parsed | null) => {
    if (!p || p.ok) return undefined;
    if (p.problem === 'year') return t('dtBadYear');
    if (p.problem === 'month') return t('dtBadMonth');
    if (p.problem === 'day') return t('dtBadDay').replace('{month}', MONTHS[lang][p.month! - 1]).replace('{days}', String(p.days));
    return t('dtBadFormat');
  };

  const commit = (text: string) => {
    if (text.trim() === '') { setProblem(null); if (text !== '') onValue(''); return; }
    const p = parseDate(text);
    setProblem(p.ok ? null : p);
    if (p.ok && p.value !== value) onValue(p.value);
  };
  // A value set from outside (a record loaded) clears an old complaint.
  useEffect(() => { if (document.activeElement !== input.current) setProblem(null); }, [value]);

  /** Up/Down: one day, month or year more or less, by where the cursor is. */
  const step = (by: number) => {
    const el = input.current!;
    const p = parseDate(el.value || todayIso());
    if (!p.ok) return;
    const [y, m, d] = p.value.split('-').map(Number);
    const at = el.selectionStart ?? 10;
    let next: Date;
    if (at <= 4) next = new Date(Date.UTC(y + by, m - 1, Math.min(d, daysIn(y + by, m))));
    else if (at <= 7) { const nm = new Date(Date.UTC(y, m - 1 + by, 1)); next = new Date(Date.UTC(nm.getUTCFullYear(), nm.getUTCMonth(), Math.min(d, daysIn(nm.getUTCFullYear(), nm.getUTCMonth() + 1)))); }
    else next = new Date(Date.UTC(y, m - 1, d + by));
    const v = iso(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
    if (next.getUTCFullYear() < MIN_YEAR || next.getUTCFullYear() > MAX_YEAR) return;
    onValue(v);
    setProblem(null);
    requestAnimationFrame(() => el.setSelectionRange(at, at));
  };

  const shown = error ?? message(problem);
  return (
    <Field label={label} required={required} error={shown} className={fieldClass}>
      {(id) => (
        <span ref={wrap} className={`datefield ${disabled ? 'off' : ''}`}>
          <input
            ref={input}
            id={id}
            className={`input ${shown ? 'invalid' : ''}`}
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            placeholder={t('dtPlaceholder')}
            title={t('dtHint')}
            value={value}
            maxLength={10}
            disabled={disabled}
            onKeyDown={(e) => {
              backspace.current = e.key === 'Backspace' || e.key === 'Delete';
              if (e.key === 'ArrowUp') { e.preventDefault(); step(1); }
              else if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); setOpen(true); }
              else if (e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
              else if (e.key === 'F4') { e.preventDefault(); setOpen(true); }
              else if (e.key === 'Enter') commit(e.currentTarget.value);
            }}
            onChange={(e) => {
              const el = e.target;
              const atEnd = (el.selectionStart ?? 0) >= el.value.length;
              // Deleting, or typing in the middle, is left alone.
              const next = backspace.current || !atEnd ? westernDigits(el.value).replace(/[^\d\-/.]/g, '') : shape(el.value);
              onValue(next);
              if (problem) setProblem(null);
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text');
              const p = parseDate(text);
              if (p.ok) { e.preventDefault(); onValue(p.value); setProblem(null); }
            }}
            onBlur={(e) => commit(e.target.value)}
          />
          <button type="button" className="datefield-btn" tabIndex={-1} title={`${t('dtPick')} (F4)`} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}>
            <Icon name="calendar" size={16} />
          </button>
          {open && wrap.current && (
            <Calendar anchor={wrap.current} value={value} onPick={(v) => { onValue(v); setProblem(null); setOpen(false); input.current?.focus(); }} onClose={() => setOpen(false)} />
          )}
        </span>
      )}
    </Field>
  );
}

function Calendar({ anchor, value, onPick, onClose }: { anchor: HTMLElement; value: string; onPick: (v: string) => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const { doc } = useHost();
  const box = useRef<HTMLDivElement>(null);
  const pos = useDropdownPlacement(anchor, box, onClose, 288);
  useEscapeLayer(onClose);
  const current = parseDate(value);
  const today = todayIso();
  const start = current.ok ? current.value : today;
  const [focus, setFocus] = useState(start);
  const [fy, fm] = focus.split('-').map(Number);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { grid.current?.focus(); }, [pos !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (days: number, months = 0) => {
    const [y, m, d] = focus.split('-').map(Number);
    let next: Date;
    if (months) { const nm = new Date(Date.UTC(y, m - 1 + months, 1)); next = new Date(Date.UTC(nm.getUTCFullYear(), nm.getUTCMonth(), Math.min(d, daysIn(nm.getUTCFullYear(), nm.getUTCMonth() + 1)))); }
    else next = new Date(Date.UTC(y, m - 1, d + days));
    if (next.getUTCFullYear() < MIN_YEAR || next.getUTCFullYear() > MAX_YEAR) return;
    setFocus(iso(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()));
  };
  const setYM = (y: number, m: number) => { const [, , d] = focus.split('-').map(Number); setFocus(iso(y, m, Math.min(d, daysIn(y, m)))); };

  // Cells: Saturday-first weeks covering the month.
  const first = new Date(Date.UTC(fy, fm - 1, 1)).getUTCDay(); // 0 Sunday … 6 Saturday
  const lead = (first + 1) % 7;
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysIn(fy, fm) }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const rtl = doc.documentElement.dir === 'rtl';
  const years = Array.from({ length: MAX_YEAR - MIN_YEAR + 1 }, (_, i) => MAX_YEAR - i);

  if (!pos) return createPortal(<div ref={box} className="dropdown" style={{ visibility: 'hidden' }} />, doc.body);
  return createPortal(
    <div ref={box} className="dropdown calendar" style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width }} role="dialog" aria-label={t('dtPick')}>
      <div className="cal-head">
        <button type="button" className="icon-btn" title={t('dtPrevMonth')} onClick={() => move(0, -1)}><Icon name={rtl ? 'chevr' : 'chevl'} size={16} /></button>
        <select className="input cal-sel" value={fm} aria-label={t('dtMonth')} onChange={(e) => setYM(fy, Number(e.target.value))}>
          {MONTHS[lang].map((name, i) => <option key={i} value={i + 1}>{name}</option>)}
        </select>
        <select className="input cal-sel ltr" value={fy} aria-label={t('dtYear')} onChange={(e) => setYM(Number(e.target.value), fm)}>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <button type="button" className="icon-btn" title={t('dtNextMonth')} onClick={() => move(0, 1)}><Icon name={rtl ? 'chevl' : 'chevr'} size={16} /></button>
      </div>
      <div
        ref={grid}
        className="cal-grid"
        role="grid"
        tabIndex={0}
        onKeyDown={(e) => {
          const side = rtl ? -1 : 1;
          if (e.key === 'ArrowRight') { e.preventDefault(); move(side); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); move(-side); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); move(7); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); move(-7); }
          else if (e.key === 'PageDown') { e.preventDefault(); move(0, e.shiftKey ? 12 : 1); }
          else if (e.key === 'PageUp') { e.preventDefault(); move(0, e.shiftKey ? -12 : -1); }
          else if (e.key === 'Home') { e.preventDefault(); setFocus(today); }
          else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(focus); }
        }}
      >
        {WEEKDAYS[lang].map((w, i) => <span key={i} className={`cal-wd ${i === 6 ? 'off' : ''}`}>{w}</span>)}
        {cells.map((d, i) => {
          if (d === null) return <span key={i} />;
          const v = iso(fy, fm, d);
          return (
            <button key={i} type="button" tabIndex={-1}
              className={`cal-day ${v === focus ? 'focus' : ''} ${current.ok && v === current.value ? 'sel' : ''} ${v === today ? 'today' : ''} ${i % 7 === 6 ? 'off' : ''}`}
              onClick={() => onPick(v)}>{d}</button>
          );
        })}
      </div>
      <div className="cal-foot">
        <button type="button" className="link-btn" onClick={() => onPick(today)}>{t('dtToday')} <span className="muted ltr">{today}</span></button>
        <span className="grow" />
        {value && <button type="button" className="link-btn" onClick={() => onPick('')}>{t('clear')}</button>}
      </div>
    </div>,
    doc.body,
  );
}
