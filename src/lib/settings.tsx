import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/** This computer's own preferences, kept in local storage. Language lives in i18n. */
export type Settings = {
  /** Ribbon folded to its tabs. */
  ribbonCollapsed: boolean;
  /** Rows per page in lists. */
  pageSize: number;
  /** Ask before closing a tab or dialog with unsaved changes. */
  confirmUnsaved: boolean;
  /** Text and controls size, in percent. */
  textSize: number;
  /** Sign out after this many minutes without use; 0 = never. */
  idleLock: number;
  /** A scan or photo set of several pages is saved as one PDF (off: an image per page). */
  onePdf: boolean;
  /** The person set onePdf themselves (else the default applies, which was "on" before 0.5.0). */
  onePdfChosen: boolean;
  /** Scanner (WIA device id) and camera (device id) chosen last; '' = the first one. */
  scannerId: string;
  cameraId: string;
  scanSource: 'feeder' | 'glass';
  scanColor: 'color' | 'gray' | 'bw';
  scanDpi: number;
  /** Photos are made smaller to this long side before upload, in pixels; 0 = original size. */
  photoMaxSide: number;
  /** Dialogs open as their own Windows windows (off: inside the main window). */
  separateWindows: boolean;
};

const DEFAULTS: Settings = {
  ribbonCollapsed: false, pageSize: 50, confirmUnsaved: true, textSize: 100, idleLock: 30,
  onePdf: false, onePdfChosen: false, scannerId: '', cameraId: '', scanSource: 'feeder', scanColor: 'gray', scanDpi: 200, photoMaxSide: 2000,
  separateWindows: true,
};
export const PAGE_SIZES = [25, 50, 100, 200];
export const TEXT_SIZES = [90, 100, 110, 125];
export const IDLE_LOCKS = [0, 15, 30, 60, 120];
export const SCAN_DPIS = [150, 200, 300];
export const PHOTO_SIDES = [0, 2500, 2000, 1600];

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem('keu.settings') ?? '{}') as Partial<Settings>;
    // The ribbon state used to have its own key.
    if (saved.ribbonCollapsed === undefined) saved.ribbonCollapsed = localStorage.getItem('keu.ribbon') === 'collapsed';
    // Before 0.5.0 one PDF was the default and saved with everything: only a choice made in Settings is kept.
    if (!saved.onePdfChosen) delete saved.onePdf;
    const out = { ...DEFAULTS, ...saved };
    if (!PAGE_SIZES.includes(out.pageSize)) out.pageSize = DEFAULTS.pageSize;
    if (!TEXT_SIZES.includes(out.textSize)) out.textSize = DEFAULTS.textSize;
    if (!IDLE_LOCKS.includes(out.idleLock)) out.idleLock = DEFAULTS.idleLock;
    if (!SCAN_DPIS.includes(out.scanDpi)) out.scanDpi = DEFAULTS.scanDpi;
    if (!PHOTO_SIDES.includes(out.photoMaxSide)) out.photoMaxSide = DEFAULTS.photoMaxSide;
    if (!['feeder', 'glass'].includes(out.scanSource)) out.scanSource = DEFAULTS.scanSource;
    if (!['color', 'gray', 'bw'].includes(out.scanColor)) out.scanColor = DEFAULTS.scanColor;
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
  // Text size: zoom the whole window (WebView2 / Chromium), so every screen scales the same.
  useEffect(() => {
    const root = document.documentElement.style as CSSStyleDeclaration & { zoom: string };
    root.zoom = settings.textSize === 100 ? '' : `${settings.textSize}%`;
    // Viewport units (100vw, 100vh) are not shrunk by zoom: a window-sized box
    // came out 25% too big at 125% and its far side was cut off. CSS divides by this.
    if (settings.textSize === 100) root.removeProperty('--zoom'); else root.setProperty('--zoom', String(settings.textSize / 100));
  }, [settings.textSize]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

/** The settings, or null outside the provider (shared UI parts that also show before sign-in). */
export const useSettingsIfAny = () => useContext(SettingsContext);

export function useSettings(): Ctx {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings outside SettingsProvider');
  return value;
}
