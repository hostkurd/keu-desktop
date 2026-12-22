import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { saveBinary } from '../../lib/files';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { fetchDoc } from '../documents/docs';
import { pdfOf, printPages } from '../reports/output';
import { Button, Spinner } from '../../ui/controls';
import { LoadFailed } from '../../ui/connection';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { useFormNames, useRefreshRegistrations, useRegistration, type Registration } from './api';
import { FormSheet } from './FormSheet';
import { useRgText } from './text';

/** The photo as part of the page: a link to S3 is not allowed inside a printed or PDF page. */
function usePhotoData(r: Registration | undefined) {
  const id = r?.photo_document_id ?? null;
  return useQuery({
    queryKey: ['registration-photo', id], enabled: id !== null, staleTime: Infinity, gcTime: 60_000,
    queryFn: async () => {
      const blob = await fetchDoc({ id: id!, view_url: r!.photo_url, mime_type: 'image/jpeg' });
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    },
  });
}

/** The filled paper form on screen: print it (which sends it on to "Waiting for approval") or keep it as a PDF. */
export function PrintForm({ id, onClose }: { id: number; onClose: () => void }) {
  const w = useRgText();
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const lookups = useLookups();
  const refresh = useRefreshRegistrations();
  const query = useRegistration(id);
  const names = useFormNames();
  const r = query.data;
  const photo = usePhotoData(r);
  const paper = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);
  const ready = !!r && lookups.ready && !names.isLoading && !query.isFetching && (r.photo_document_id === null || !photo.isLoading);
  const open = r?.status === 'new' || r?.status === 'waiting';

  const run = async (kind: 'print' | 'pdf') => {
    if (!ready || !paper.current || busy) return;
    setBusy(kind);
    try {
      if (kind === 'pdf') {
        await saveBinary(`${r.form_no}.pdf`, 'PDF', 'pdf', await pdfOf(paper.current, undefined, '.rf', `${r.form_no} ${r.full_name}`));
      } else {
        // A hair under A4: at the exact height a second, empty sheet comes out.
        await printPages(paper.current, { orientation: 'portrait', margins: 'normal' }, ' .rf { height: 1118px !important; box-shadow: none !important; }');
        if (open && (can('registrations.create') || can('registrations.complete'))) {
          await api.post(`/registrations/${id}/printed`);
          await refresh();
          toast(w('printed'));
        }
        onClose();
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog icon="print" title={w('previewTitle')} subtitle={<span><bdi dir="ltr">{r?.form_no}</bdi> · {w('previewSub')}</span>} width={760} height={860} bare onClose={onClose}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); void run('print'); } }}
      footer={<>
        {photo.isError && <span className="row small c-amber"><Icon name="alert" size={15} />{w('photoFailed')}</span>}
        <span className="grow" />
        <Button onClick={onClose}>{w('close')}</Button>
        <Button icon="pdf" busy={busy === 'pdf'} disabled={!ready} onClick={() => void run('pdf')}>PDF</Button>
        <Button variant="primary" icon="print" shortcut="Ctrl+P" busy={busy === 'print'} disabled={!ready} onClick={() => void run('print')}>{w('printBtn')}</Button>
      </>}>
      <div className="rg-paper">
        {query.isError && !r ? <LoadFailed error={query.error} onRetry={() => void query.refetch()} onClose={onClose} /> : !ready ? <Spinner size={22} /> : (
          <div style={{ zoom: 0.82 }}><div ref={paper}><FormSheet r={r} photo={photo.data ?? null} names={names.data} /></div></div>
        )}
      </div>
    </Dialog>
  );
}
