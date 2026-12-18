import { useCallback, useRef } from 'react';
import { api, ApiError, type Single } from '../../lib/api';
import { latinDigits } from '../../lib/search';
import { useDocs } from '../../shell/docs';
import { useToast } from '../../ui/popups';
import { useQrText } from './PersonalQr';

/**
 * The check code in a scanned personal QR code or membership card (Khalat,
 * 2026-12-18): a USB barcode scanner types the QR's address and Enter into
 * whatever search box has the focus. Accepts the address (…/m/K7QM4H2P), the
 * code with a dash (K7QM-4H2P), or the bare code when it has both letters and
 * digits (so names and KEU numbers are never taken for a code). Else null.
 */
export function qrCodeIn(text: string): string | null {
  const t = latinDigits(text.trim());
  const url = t.match(/\/m\/([A-Za-z0-9]{8})\/?(?:[?#].*)?$/);
  if (url) return url[1].toUpperCase();
  if (/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/.test(t)) return t.replace('-', '').toUpperCase();
  if (/^[A-Z2-9]{8}$/.test(t) && /[A-Z]/.test(t) && /\d/.test(t)) return t;
  return null;
}

/** True when the text looks like a scanned QR address (it can be acted on without Enter). */
export const isQrAddress = (text: string) => /^https?:\/\/\S+\/m\/[A-Za-z0-9]{8}\/?$/i.test(text.trim());

/**
 * Opens the profile of the engineer a scanned code belongs to. Returns true
 * when the text was a code (found or not), so the caller skips its own search.
 */
export function useQrScan() {
  const { open } = useDocs();
  const toast = useToast();
  const q = useQrText();
  // The address alone and then its Enter both ask: the same code within 2 seconds counts once.
  const last = useRef({ code: '', at: 0 });
  return useCallback(async (text: string): Promise<boolean> => {
    const code = qrCodeIn(text);
    if (!code) return false;
    if (last.current.code === code && Date.now() - last.current.at < 2000) return true;
    last.current = { code, at: Date.now() };
    try {
      const r = await api.get<Single<{ id: number; keu_id: number; full_name: string }>>(`/engineers/by-code/${code}`);
      open(`/engineers/${r.data.id}`);
    } catch (e) {
      toast(e instanceof ApiError && e.status === 404 ? q('notFound') : e instanceof Error ? e.message : String(e), 'bad');
    }
    return true;
  }, [open, toast, q]);
}
