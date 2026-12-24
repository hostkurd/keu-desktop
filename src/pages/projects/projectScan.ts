import { useCallback, useRef } from 'react';
import { api, ApiError, type Single } from '../../lib/api';
import { latinDigits } from '../../lib/search';
import { useToast } from '../../ui/popups';
import { useProjectText } from './projectText';

/**
 * The project a scanned QR address (…/p/K7QM4H2P) or a typed code (PROJ-0125,
 * proj 125) stands for, or null. `bare`: also the check code printed under the
 * QR (K7QM-4H2P); only where the box is about projects, because an engineer's
 * code looks the same.
 */
export function projectCodeIn(text: string, bare = false): string | null {
  const t = latinDigits(text.trim());
  const url = t.match(/\/p\/([A-Za-z0-9]{8})\/?(?:[?#].*)?$/);
  if (url) return url[1].toUpperCase();
  const code = t.match(/^proj[\s-]*0*(\d{1,9})$/i);
  if (code) return `PROJ-${code[1].padStart(4, '0')}`;
  if (bare && /^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/.test(t) && /[A-Za-z]/.test(t) && /\d/.test(t)) return t.replace('-', '').toUpperCase();
  return null;
}

/** True when the text is a scanned QR address: it can be acted on without Enter. */
export const isProjectAddress = (text: string) => /^https?:\/\/\S+\/p\/[A-Za-z0-9]{8}\/?$/i.test(text.trim());

/**
 * Finds the project of a scanned or typed code and hands it to `onFound`.
 * Returns true when the text was a code (found or not), so the caller skips
 * its own search.
 */
export function useProjectScan(onFound: (project: { id: number; code: string; name: string }) => void, bare = false) {
  const toast = useToast();
  const p = useProjectText();
  // The address alone and then its Enter both ask: the same code within 2 seconds counts once.
  const last = useRef({ code: '', at: 0 });
  return useCallback(async (text: string): Promise<boolean> => {
    const code = projectCodeIn(text, bare);
    if (!code) return false;
    if (last.current.code === code && Date.now() - last.current.at < 2000) return true;
    last.current = { code, at: Date.now() };
    try {
      onFound((await api.get<Single<{ id: number; code: string; name: string }>>('/projects/find', { code })).data);
    } catch (e) {
      toast(e instanceof ApiError && e.status === 404 ? `${p('notFound')}: ${code}` : e instanceof Error ? e.message : String(e), 'bad');
    }
    return true;
  }, [onFound, bare, toast, p]);
}
