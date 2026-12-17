import { useEffect, useRef, useState } from 'react';
import { latinDigits } from './search';

/**
 * The search box state of a list screen, the same on every list: the typed
 * text, the text after a short pause (what is sent to the server), and where
 * to look ("Search in", remembered on this computer).
 *
 * Shared rules: in "all", "07…" looks in phones only; "590" or "#590" is an
 * exact number that the server puts first, and the list pins and selects it.
 */
export type ListSearch<S extends string> = {
  /** What is typed. */
  q: string;
  setQ: (q: string) => void;
  /** The typed text after a pause, trimmed: send this to the server. */
  text: string;
  scope: S;
  setScope: (s: S) => void;
  /** `q` and `in` for the API. */
  params: { q?: string; in?: string };
  /** The exact number asked for ("590" or "#590"), or null. */
  exact: number | null;
  /** Text to highlight in a column that is searched in these scopes ('' when not). */
  hl: (scopes: S[]) => string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  focus: () => void;
};

type Options<S extends string> = {
  /** localStorage key for the chosen scope. */
  storageKey?: string;
  scopes?: readonly S[];
  /** The scope that means "everything" (default 'all'). */
  all?: S;
  /** The scope of numbers (KEU or bureau number): exact numbers are found in it and in `all`. */
  number?: S;
  /** The scope of phones: "07…" typed in `all` looks there only. */
  phone?: S;
};

export function useListSearch<S extends string = 'all'>(opts: Options<S> = {}): ListSearch<S> {
  const all = (opts.all ?? 'all') as S;
  const scopes = opts.scopes ?? [all];
  // The last search of each section comes back when its tab is opened again
  // (until the app is closed), so closing a tab by mistake loses nothing.
  const qKey = opts.storageKey ? `${opts.storageKey}.q` : null;
  const [q, setQ] = useState(() => (qKey ? sessionStorage.getItem(qKey) ?? '' : ''));
  const [text, setText] = useState(() => q.trim());
  const [scope, setScopeState] = useState<S>(() => {
    const saved = opts.storageKey ? localStorage.getItem(opts.storageKey) : null;
    return saved && (scopes as readonly string[]).includes(saved) ? (saved as S) : all;
  });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (qKey) { if (q) sessionStorage.setItem(qKey, q); else sessionStorage.removeItem(qKey); }
    const id = setTimeout(() => setText(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);

  const setScope = (s: S) => {
    setScopeState(s);
    if (opts.storageKey) localStorage.setItem(opts.storageKey, s);
    inputRef.current?.focus();
  };

  const digits = latinDigits(text).replace(/\s+/g, '');
  const phoneOnly = !!opts.phone && scope === all && /^07\d{2,}$/.test(digits);
  const params = text ? { q: text, in: phoneOnly ? opts.phone : scope === all ? undefined : scope } : {};
  const numberish = scope === all || (opts.number !== undefined && scope === opts.number);
  const n = digits.replace(/^#/, '');
  const exact = opts.number !== undefined && numberish && /^[1-9]\d{0,8}$/.test(n) ? Number(n) : null;

  return {
    q, setQ, text, scope, setScope, params, exact, inputRef,
    hl: (s) => (s.includes(scope) ? text : ''),
    focus: () => { inputRef.current?.focus(); inputRef.current?.select(); },
  };
}
