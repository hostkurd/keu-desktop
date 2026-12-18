import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { useLetterText } from './text';

/* ---- Folding sections of the letter sidebar ---------------------------- */

const OPEN_KEY = 'keu.letter.sections';
const readOpen = (): Record<string, boolean> => {
  try { return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') as Record<string, boolean>; } catch { return {}; }
};

/**
 * One section of the sidebar: a header that folds it, with a one-line
 * summary of what is chosen so a folded section still says what it holds.
 * Each PC remembers which sections were left open.
 */
export function LtSection({ id, icon, title, summary, alert, defaultOpen = false, reveal, part, children }: {
  id: string; icon: IconName; title: string; summary?: ReactNode; alert?: boolean; defaultOpen?: boolean;
  /**
   * Changes when a part of the letter is clicked in a preview: the section
   * opens, scrolls into view, flashes, and the field named by `focus` (a
   * `lt-f-…` class) gets the cursor.
   */
  reveal?: { n: number; focus?: string } | null;
  /** The letter part this section sets (outlined in the preview while you work here). */
  part?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => readOpen()[id] ?? defaultOpen);
  const [flash, setFlash] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!reveal) return;
    setOpen(true);
    setFlash(true);
    const t1 = window.setTimeout(() => {
      const el = box.current;
      if (!el) return;
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      const target = reveal.focus ? el.querySelector<HTMLElement>(`.${reveal.focus} input, .${reveal.focus} select, .${reveal.focus} textarea`) : null;
      (target ?? el.querySelector<HTMLElement>('.lt-sec-body input, .lt-sec-body select, .lt-sec-body textarea'))?.focus({ preventScroll: true });
    }, 30);
    const t2 = window.setTimeout(() => setFlash(false), 1300);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [reveal?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => {
    setOpen((v) => {
      localStorage.setItem(OPEN_KEY, JSON.stringify({ ...readOpen(), [id]: !v }));
      return !v;
    });
  };
  return (
    <section ref={box} className={`lt-sec ${open ? 'open' : ''} ${flash ? 'flash' : ''}`} data-part={part}>
      <button type="button" className="lt-sec-head" aria-expanded={open} onClick={toggle}>
        <span className="lt-sec-icon"><Icon name={icon} size={15} /></span>
        <span className="lt-sec-text">
          <b>{title}{alert && <i className="lt-sec-dot" />}</b>
          {!open && summary && <span className="lt-sec-sum">{summary}</span>}
        </span>
        <Icon name="chevd" size={15} />
      </button>
      {open && <div className="lt-sec-body">{children}</div>}
    </section>
  );
}

/* ---- Copies to (وێنەیەک بۆ) ------------------------------------------- */

/**
 * The parties that get a copy, in the order they are printed: a numbered
 * list (move up/down, remove), a box to type any name (Enter adds) and
 * suggestions that filter as you type.
 */
export function CopiesEditor({ value, onValue, suggestions }: { value: string[]; onValue: (v: string[]) => void; suggestions: string[] }) {
  const l = useLetterText();
  const [text, setText] = useState('');
  const add = (name: string) => {
    const v = name.trim();
    if (v && !value.includes(v)) onValue([...value, v]);
    setText('');
  };
  const move = (i: number, by: number) => {
    const next = [...value];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onValue(next);
  };
  const q = text.trim().toLowerCase();
  const left = [...new Set(suggestions)].filter((s) => s && !value.includes(s) && (!q || s.toLowerCase().includes(q))).slice(0, 8);

  return (
    <div className="lt-copies-ed">
      {value.length === 0
        ? <div className="lt-copies-none">{l('ltCopiesNone')}</div>
        : (
          <ol className="lt-copies-list">
            {value.map((c, i) => (
              <li key={c}>
                <span className="lt-copy-n">{i + 1}</span>
                <span className="lt-copy-t" title={c}>{c}</span>
                <span className="lt-copy-act">
                  <button type="button" title={l('ltMoveUp')} aria-label={l('ltMoveUp')} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chevd" size={13} className="flip-v" /></button>
                  <button type="button" title={l('ltMoveDown')} aria-label={l('ltMoveDown')} disabled={i === value.length - 1} onClick={() => move(i, 1)}><Icon name="chevd" size={13} /></button>
                  <button type="button" className="bad" title={l('ltRemove')} aria-label={l('ltRemove')} onClick={() => onValue(value.filter((_, j) => j !== i))}><Icon name="x" size={13} /></button>
                </span>
              </li>
            ))}
          </ol>
        )}
      <div className="lt-copy-add">
        <input className="input" value={text} placeholder={l('ltCopyPh')} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(left.length === 1 && q ? left[0] : text); } }} />
        <Button icon="plus" onClick={() => add(text)} disabled={!text.trim()}>{l('ltAddCopy')}</Button>
      </div>
      {left.length > 0 && (
        <div className="lt-copy-sug">
          <span className="muted small">{l('ltCopySuggest')}</span>
          <div>{left.map((s) => <button key={s} type="button" className="lt-sug" onClick={() => add(s)}><Icon name="plus" size={11} />{s}</button>)}</div>
        </div>
      )}
    </div>
  );
}
