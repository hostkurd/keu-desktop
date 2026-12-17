import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n';
import { Button } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { useToast } from '../ui/popups';

/**
 * A settings page that saves with its window's Save button registers here.
 * The window shows "Changes are not saved", Undo and Save in its footer, so
 * every page saves the same way (no Save buttons lost at the end of a long form).
 */
export type Saver = { dirty: boolean; valid?: boolean; save: () => Promise<void>; undo?: () => void } | null;
type Register = (s: Saver) => void;

const Ctx = createContext<Register>(() => {});

/** In a page: `useSaver({ dirty, save, undo })`; the latest values are always used. */
export function useSaver(s: Saver) {
  const register = useContext(Ctx);
  const latest = useRef(s);
  latest.current = s;
  const on = !!s;
  const dirty = !!s?.dirty;
  const valid = s?.valid !== false;
  useEffect(() => {
    register(on ? { dirty, valid, save: () => latest.current!.save(), undo: () => latest.current?.undo?.() } : null);
  }, [on, dirty, valid, register]);
  useEffect(() => () => register(null), [register]);
}

/** The window side: wraps the pages and gives the footer buttons. */
export function useSaverHost(savedText: string, errorText: (e: unknown) => string) {
  const [saver, setSaver] = useState<Saver>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const register = useCallback<Register>((s) => setSaver(s), []);
  const save = async () => {
    if (!saver) return;
    setBusy(true);
    try { await saver.save(); toast(savedText); } catch (e) { toast(errorText(e), 'bad'); } finally { setBusy(false); }
  };
  const Provider = useCallback(({ children }: { children: ReactNode }) => <Ctx.Provider value={register}>{children}</Ctx.Provider>, [register]);
  return { saver, busy, save, Provider, clear: () => setSaver(null) };
}

/** Footer part: unsaved note + Undo + Save (only when the page has a saver). */
export function SaveButtons({ saver, busy, onSave, unsavedText }: { saver: Saver; busy: boolean; onSave: () => void; unsavedText: string }) {
  const { t } = useI18n();
  if (!saver) return null;
  return (
    <>
      {saver.dirty && <span className="muted small row" style={{ gap: 6 }}><Icon name="info" size={14} />{unsavedText}</span>}
      <span className="grow" />
      {saver.undo && <Button disabled={!saver.dirty || busy} onClick={() => saver.undo?.()}>{t('cancel')}</Button>}
      <Button variant="primary" icon="save" busy={busy} disabled={!saver.dirty || saver.valid === false} onClick={onSave}>{t('save')}</Button>
    </>
  );
}
