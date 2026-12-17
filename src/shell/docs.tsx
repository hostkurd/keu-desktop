import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { IconName } from '../ui/Icon';
import { moduleOf } from './modules';

/**
 * Document tabs, like the old app: every list or record opened gets a tab
 * under the ribbon and stays open (with its unsaved typing, filters and
 * scroll) until closed. The address (#/engineers/12) says which tab shows.
 */
export type Doc = { path: string; title: string; icon: IconName; dirty: boolean };

type Docs = {
  docs: Doc[];
  active: string;
  open: (path: string) => void;
  close: (path: string, force?: boolean) => void;
  /** Closes every tab except Home and `keep`; tabs with unsaved changes stay open. */
  closeMany: (keep?: string) => void;
  update: (path: string, meta: Partial<Omit<Doc, 'path'>>) => void;
  /** A tab asked to close with unsaved changes. */
  pendingClose: string | null;
  cancelClose: () => void;
};

const DocsContext = createContext<Docs | null>(null);
const HOME = '/';

export function DocsProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const path = location.pathname || HOME;
  const [docs, setDocs] = useState<Doc[]>([{ path: HOME, title: '', icon: 'home', dirty: false }]);
  const [pendingClose, setPendingClose] = useState<string | null>(null);
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const pathRef = useRef(path);
  pathRef.current = path;

  useEffect(() => {
    setDocs((all) => {
      if (all.some((d) => d.path === path)) return all;
      const m = moduleOf(path);
      return [...all, { path, title: '', icon: m.icon, dirty: false }];
    });
  }, [path]);

  const open = useCallback((to: string) => navigate(to), [navigate]);

  const close = useCallback((target: string, force = false) => {
    if (target === HOME) return;
    const doc = docsRef.current.find((d) => d.path === target);
    if (doc?.dirty && !force) {
      setPendingClose(target);
      return;
    }
    setPendingClose(null);
    const all = docsRef.current;
    const i = all.findIndex((d) => d.path === target);
    const rest = all.filter((d) => d.path !== target);
    setDocs(rest);
    if (target === pathRef.current) navigate(rest[Math.max(0, i - 1)]?.path ?? HOME, { replace: true });
  }, [navigate]);

  const closeMany = useCallback((keep?: string) => {
    const rest = docsRef.current.filter((d) => d.path === HOME || d.path === keep || d.dirty);
    setDocs(rest);
    if (!rest.some((d) => d.path === pathRef.current)) navigate(keep ?? rest[rest.length - 1]?.path ?? HOME, { replace: true });
    else if (keep && keep !== pathRef.current) navigate(keep);
  }, [navigate]);

  const update = useCallback((target: string, meta: Partial<Omit<Doc, 'path'>>) => {
    setDocs((all) => all.map((d) => (d.path === target ? { ...d, ...meta } : d)));
  }, []);

  const value = useMemo<Docs>(() => ({ docs, active: path, open, close, closeMany, update, pendingClose, cancelClose: () => setPendingClose(null) }), [docs, path, open, close, closeMany, update, pendingClose]);
  return <DocsContext.Provider value={value}>{children}</DocsContext.Provider>;
}

export function useDocs(): Docs {
  const value = useContext(DocsContext);
  if (!value) throw new Error('useDocs outside DocsProvider');
  return value;
}

/** Which tab a screen is drawn in, and whether that tab is showing. */
export const DocContext = createContext<{ path: string; active: boolean }>({ path: HOME, active: true });

export function useDoc() {
  return useContext(DocContext);
}

/** A screen names its tab: useDocument('20214 · Karim', 'user', dirty). */
export function useDocument(title: string, icon?: IconName, dirty = false) {
  const { path } = useDoc();
  const { update } = useDocs();
  useEffect(() => {
    update(path, { title, ...(icon ? { icon } : {}), dirty });
  }, [path, title, icon, dirty, update]);
}

/** A keyboard shortcut that works only while this screen's tab is showing. */
export function useShortcut(match: (e: KeyboardEvent) => boolean, run: () => void, enabled = true) {
  const { active } = useDoc();
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    if (!active || !enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.overlay')) return;
      if (match(e)) {
        e.preventDefault();
        runRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, enabled, match]);
}

const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

export const keys = {
  ctrl: (k: string) => (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === k,
  /** A key without Ctrl/Alt. Ignored while typing in a text box (Delete there deletes text), except F1-F12. */
  plain: (k: string) => (e: KeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && e.key === k && (/^F\d+$/.test(k) || !typing(e)),
};
