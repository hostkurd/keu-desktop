import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { copyText } from '../../lib/clipboard';
import { saveBinary } from '../../lib/files';
import { useI18n } from '../../lib/i18n';
import { openUrl } from '../../lib/open';
import type { ProjectQr } from '../../lib/types';
import { Button, Segmented, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, MessageBox, useToast } from '../../ui/popups';
import { prettyCode, qrPng, QrSvg } from '../engineers/PersonalQr';
import { pdfOf, printPages } from '../reports/output';
import { Code } from './common';
import { useProjectText } from './projectText';

/**
 * The QR code of a project: the owner scans it and sees which bureaus and
 * engineers officially work on it (KEU_VERIFY_URL + p/ + check code). Printed
 * as an A6 sheet for the owner or an A5 sticker for the site. The check code
 * is random, so nobody can open other projects by counting; the project code
 * under the QR never changes.
 */
export function useProjectQr(id: number) {
  return useQuery({ queryKey: ['project', id, 'qr'], queryFn: () => api.get<Single<ProjectQr>>(`/projects/${id}/qr`).then((r) => r.data), staleTime: 5 * 60_000 });
}

type Layout = 'sheet' | 'site';
type Shown = { id: number; code: string; name: string; owner_name: string; location: string | null };
const PAPER: Record<Layout, string> = { sheet: '105mm 148mm', site: '148mm 210mm' };

function QrPage({ layout, qr, project }: { layout: Layout; qr: ProjectQr; project: Shown }) {
  if (layout === 'site') {
    return (
      <div className="pq-page pq-a5 p-site" dir="rtl">
        <div><img src="/logo.svg" alt="" /><b>پرۆژەی تۆمارکراو لە یەکێتی ئەندازیاران</b><span dir="ltr">Registered with the Kurdistan Engineers Union</span></div>
        <span className="pq-fit" style={{ width: '92mm', height: '92mm' }}><QrSvg text={qr.verify_url} size={348} /></span>
        <b className="p-site-code" dir="ltr">{project.code}</b>
        <span className="p-site-hint">بۆ پشکنین سکان بکە · <span dir="ltr">Scan to check</span></span>
      </div>
    );
  }
  return (
    <div className="pq-page pq-a6 p-sheet" dir="rtl">
      <div className="pq-slip-head"><img src="/logo.svg" alt="" /><div className="col"><b>یەکێتی ئەندازیارانی کوردستان</b><span dir="ltr">Kurdistan Engineers Union</span></div></div>
      <b className="p-sheet-code" dir="ltr">{project.code}</b>
      <div className="pq-slip-qr"><span className="pq-fit" style={{ width: '52mm', height: '52mm' }}><QrSvg text={qr.verify_url} size={197} /></span></div>
      <span className="pq-slip-code" dir="ltr">{prettyCode(qr.check_code)}</span>
      <div className="p-sheet-rows">
        <span>پرۆژە · Project</span><b>{project.name}</b>
        <span>خاوەن · Owner</span><b>{project.owner_name}</b>
        {project.location && <><span>شوێن · Location</span><b>{project.location}</b></>}
      </div>
      <span className="pq-slip-hint">بۆ بینینی نووسینگە و ئەندازیارە سەرپەرشتیارەکان سکان بکە<br /><span dir="ltr">Scan to see the bureaus and supervising engineers</span></span>
    </div>
  );
}

/** Opens the check page in the computer's own browser. */
const openPage = (url: string) => ('__TAURI_INTERNALS__' in window ? openUrl(url) : Promise.resolve(void window.open(url, '_blank', 'noopener')));

export function ProjectQrDialog({ project, onClose }: { project: Shown; onClose: () => void }) {
  const p = useProjectText();
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useProjectQr(project.id);
  const qr = query.data;
  const [layout, setLayout] = useState<Layout>('sheet');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<'print' | 'pdf' | 'png' | 'new' | null>(null);
  const holder = useRef<HTMLDivElement>(null);

  const run = async (what: NonNullable<typeof busy>, work: () => Promise<unknown>) => {
    setBusy(what);
    try { await work(); } catch (e) { toast(e instanceof ApiError ? e.message : t('error'), 'bad'); } finally { setBusy(null); }
  };
  const print = () => run('print', async () => {
    if (holder.current) await printPages(holder.current, { orientation: 'portrait', margins: 'normal' }, `@page { size: ${PAPER[layout]}; margin: 0; } .pq-print { display: block !important; position: static !important; } .pq-page { box-shadow: none !important; }`);
  });
  const pdf = () => run('pdf', async () => { if (holder.current) await saveBinary(`${project.code}-qr.pdf`, 'PDF', 'pdf', await pdfOf(holder.current, undefined, '.pq-page', `${p('qrTitle')} ${project.code}`)); });
  const png = () => run('png', async () => { if (qr) await saveBinary(`${project.code}-qr.png`, 'PNG', 'png', new Uint8Array(await (await qrPng(qr.verify_url, project.code)).arrayBuffer())); });
  const renew = () => run('new', async () => {
    const r = await api.post<Single<ProjectQr>>(`/projects/${project.id}/qr/renew`);
    queryClient.setQueryData(['project', project.id, 'qr'], r.data);
    setAsking(false);
    toast(t('saved'));
  });

  return (
    <Dialog title={p('qrTitle')} subtitle={<><Code c={project.code} /> · {project.name}</>} icon="qr" iconTone="violet" width={820} onClose={onClose}
      onKeyDown={(e) => { if (e.ctrlKey && e.key.toLowerCase() === 'p') { e.preventDefault(); e.stopPropagation(); void print(); } }}
      footer={
        <>
          {can('supervision.edit') && <Button icon="refresh" disabled={!qr} onClick={() => setAsking(true)}>{p('newCode')}</Button>}
          <span className="grow" />
          <Button onClick={onClose}>{p('close')}</Button>
          <Button icon="image" disabled={!qr} busy={busy === 'png'} onClick={() => void png()}>PNG</Button>
          <Button icon="pdf" disabled={!qr} busy={busy === 'pdf'} onClick={() => void pdf()}>PDF</Button>
          <Button variant="primary" icon="print" shortcut="Ctrl+P" disabled={!qr} busy={busy === 'print'} onClick={() => void print()}>{p('print')}</Button>
        </>
      }>
      <div className="pq-dialog">
        <div className="pq-preview">{qr ? <div className={`pq-zoom ${layout === 'sheet' ? 'slip' : 'site'}`}><QrPage layout={layout} qr={qr} project={project} /></div> : query.isLoading ? <Spinner /> : <span className="muted">{t('error')}</span>}</div>
        <div className="pq-side">
          <Segmented<Layout> value={layout} label={p('layout')} onValue={setLayout} options={[{ value: 'sheet', label: p('sheet') }, { value: 'site', label: p('sticker') }]} />
          <span className="muted small">{p(layout === 'sheet' ? 'sheetHint' : 'stickerHint')}</span>
          <div className="pq-info"><Icon name="info" size={16} /><span>{p('qrInfo')}</span></div>
          {qr && (
            <div className="pq-facts col" style={{ gap: 8 }}>
              <span className="muted small">{p('link')}</span>
              <span className="ltr pq-link small">{qr.verify_url}</span>
              <div className="row" style={{ gap: 8 }}>
                <Button icon="eye" onClick={() => void openPage(qr.verify_url).catch(() => toast(t('error'), 'bad'))}>{p('seePage')}</Button>
                <Button icon="copy" onClick={() => void copyText(qr.verify_url).then(() => toast(t('copied')))}>{p('copyLink')}</Button>
              </div>
            </div>
          )}
        </div>
      </div>
      {/* Full size, off screen: what is printed or saved as PDF. */}
      {qr && <div ref={holder} className="pq-print" aria-hidden><QrPage layout={layout} qr={qr} project={project} /></div>}
      {asking && (
        <MessageBox kind="warning" title={p('newCodeTitle')} heading={p('newCodeHead')} width={480} onClose={() => setAsking(false)}
          buttons={[{ label: p('newCodeYes'), primary: true, busy: busy === 'new', onClick: () => void renew() }, { label: t('cancel'), focus: true, onClick: () => setAsking(false) }]}>
          {p('newCodeText', { code: project.code })}
        </MessageBox>
      )}
    </Dialog>
  );
}
