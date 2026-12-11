import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/** This computer's own preferences, kept in local storage. Language lives in i18n. */
export type Settings = {
  /** Ribbon folded to its tabs. */
  ribbonCollapsed: boolean;
  /** Rows per page in lists. */
  pageSize: number;
  /** Ask before closing a tab or dialog with unsaved changes. */
  confirmUnsaved: boolean;
};

const DEFAULTS: Settings = { ribbonCollapsed: false, pageSize: 50, confirmUnsaved: true };
export const PAGE_SIZES = [25, 50, 100, 200];

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem('keu.settings') ?? '{}') as Partial<Settings>;
    // The ribbon state used to have its own key.
    if (saved.ribbonCollapsed === undefined) saved.ribbonCollapsed = localStorage.getItem('keu.ribbon') === 'collapsed';
    const out = { ...DEFAULTS, ...saved };
    if (!PAGE_SIZES.includes(out.pageSize)) out.pageSize = DEFAULTS.pageSize;
    return out;
  } catch {
    return DEFAULTS;
  }
}

type Ctx = Settings & { update: (patch: Partial<Settings>) => void; reset: () => void };
const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(load);
  const save = (next: Settings) => {
    localStorage.setItem('keu.settings', JSON.stringify(next));
    localStorage.removeItem('keu.ribbon');
    return next;
  };
  const update = useCallback((patch: Partial<Settings>) => setSettings((s) => save({ ...s, ...patch })), []);
  const reset = useCallback(() => setSettings(save(DEFAULTS)), []);
  const value = useMemo(() => ({ ...settings, update, reset }), [settings, update, reset]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Ctx {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings outside SettingsProvider');
  return value;
}
