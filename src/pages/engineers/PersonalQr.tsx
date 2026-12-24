import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import { api, ApiError, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { copyText } from '../../lib/clipboard';
import { saveBinary } from '../../lib/files';
import { useI18n } from '../../lib/i18n';
import type { Engineer } from '../../lib/types';
import { activeWindow } from '../../ui/popout';
import { Button, Checkbox, Segmented, Spinner } from '../../ui/controls';
import { Dialog, Menu, MessageBox, useMenu, useToast } from '../../ui/popups';
import { Icon } from '../../ui/Icon';
import { pdfOf, printPages } from '../reports/output';

/**
 * An engineer's personal QR code (Khalat, 2026-12-18). It is the same random
 * code as the membership card, so one code belongs to one engineer; it opens
 * the public member check page (KEU_VERIFY_URL + m/ + code). Shown on the
 * profile, printed as an A6 slip or a sheet of stickers, saved as PNG or PDF.
 * "New code" replaces it when a card or QR code is lost: every old printout
 * then shows "not found".
 */

export type PersonalQr = { engineer_id: number; code: string; verify_url: string; made_at: string | null };

/** K7QM4H2P -> K7QM-4H2P, easier to read out and type. */
export const prettyCode = (c: string) => (c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);

const WORDS = {
  qrTitle: ['کۆدی QR ی کەسی', 'Personal QR code'],
  qrShort: ['QR', 'QR code'],
  scanHint: ['سکانی بکە بۆ پشکنینی ئەندامێتی', 'Scan to check membership'],
  print: ['چاپکردن', 'Print'],
  savePng: ['پاشەکەوت PNG', 'Save PNG'],
  copy: ['کۆپی وێنە', 'Copy image'],
  copyLink: ['کۆپی بەستەر', 'Copy link'],
  copied: ['کۆپی کرا', 'Copied'],
  saved: ['پاشەکەوت کرا', 'Saved'],
  newCode: ['کۆدی نوێ…', 'New code…'],
  showLarge: ['پیشاندانی گەورە', 'Show large'],
  slip: ['پەڕەی بچووک', 'Slip'],
  sticker: ['ستیکەر', 'Sticker'],
  layout: ['شێوە', 'Layout'],
  size: ['قەبارە', 'Size'],
  withPhoto: ['وێنەی ئەندازیار', 'Engineer photo'],
  withNames: ['ناو بە کوردی و ئینگلیزی', 'Name in Kurdish and English'],
  slipHint: ['کاغەزی A6 (١٠٥ × ١٤٨ ملم).', 'A6 paper (105 × 148 mm).'],
  stickerHint: ['پەڕەیەکی A4 پڕ لە ستیکەر، ژمارەی ئەندامێتی و کۆد لە ژێر هەریەکەیان.', 'An A4 sheet full of stickers, KEU no. and code under each.'],
  code: ['کۆد', 'Code'],
  link: ['بەستەر', 'Link'],
  made: ['دروستکراوە', 'Made'],
  info: ['هەمان کۆدی سەر کارتی ئەندامێتییە. کە سکان دەکرێت، لاپەڕەی پشکنین دەکاتەوە و پیشان دەدات ئایا ئەندامێکی بەرکارە.',
    'The same code as on the membership card. Scanning it opens the check page and shows whether this is an active member.'],
  newTitle: ['کۆدی نوێ', 'New code'],
  newHead: ['کۆدێکی نوێ بۆ ئەم ئەندازیارە دروست بکرێت؟', 'Make a new QR code for this engineer?'],
  newBody: ['کۆدی ئێستا ({code}) لە کار دەکەوێت: هەر QR ێکی چاپکراو و هەر کارتێکی ئەندامێتی کە ئەم کۆدەی لەسەرە، لە پشکنیندا "نەدۆزرایەوە" پیشان دەدات. ئەمە بەکاربهێنە ئەگەر کارتەکە یان QR ەکە ون بوو یان دزرا.',
    'The current code ({code}) stops working: every printed QR code and membership card that carries it will show "not found" when checked. Use this when the card or QR code was lost or stolen.'],
  newYes: ['کۆدی نوێ', 'Make new code'],
  newDone: ['کۆدی نوێ دروست کرا: {code}', 'New code made: {code}'],
  cancel: ['پاشگەزبوونەوە', 'Cancel'],
  notFound: ['هیچ ئەندازیارێک ئەم کۆدە QR ـەی نییە', 'No engineer has this QR code'],
} as const;

export function useQrText() {
  const { lang } = useI18n();
  return (k: keyof typeof WORDS, vars: Record<string, string> = {}) =>
    (WORDS[k][lang === 'en' ? 1 : 0] as string).replace(/\{(\w+)\}/g, (_, v: string) => vars[v] ?? '');
}

export function usePersonalQr(id: number, enabled = true) {
  return useQuery({
    queryKey: ['engineer', id, 'qr'],
    queryFn: () => api.get<Single<PersonalQr>>(`/engineers/${id}/qr`).then((r) => r.data),
    enabled, staleTime: Infinity, retry: false,
  });
}

function makeQr(text: string) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr;
}

export function QrSvg({ text, size }: { text: string; size: number }) {
  const svg = useMemo(() => {
    const qr = makeQr(text);
    return qr.createSvgTag({ cellSize: size / qr.getModuleCount(), margin: 0, scalable: true });
  }, [text, size]);
  return <span className="pq-svg" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** The QR code as a PNG picture: the code with a quiet border, the KEU number and code under it. */
export async function qrPng(url: string, caption: string): Promise<Blob> {
  const code = makeQr(url);
  const n = code.getModuleCount();
  const cell = Math.max(8, Math.floor(640 / n));
  const quiet = cell * 4;
  const side = n * cell + quiet * 2;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side + 70;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (code.isDark(r, c)) ctx.fillRect(quiet + c * cell, quiet + r * cell, cell, cell);
  ctx.font = 'bold 40px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(caption, side / 2, side + 30);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG failed'))), 'image/png'));
}

const engineerPng = (qr: PersonalQr, keuId: number) => qrPng(qr.verify_url, `KEU ${keuId} · ${prettyCode(qr.code)}`);

async function copyPng(qr: PersonalQr, keuId: number): Promise<void> {
  const win = activeWindow();
  const blob = await engineerPng(qr, keuId);
  await win.navigator.clipboard.write([new ((win as unknown as { ClipboardItem: typeof ClipboardItem }).ClipboardItem ?? ClipboardItem)({ 'image/png': blob })]);
}

async function savePng(qr: PersonalQr, keuId: number): Promise<boolean> {
  const bytes = new Uint8Array(await (await engineerPng(qr, keuId)).arrayBuffer());
  return (await saveBinary(`qr-${keuId}.png`, 'PNG', 'png', bytes)) !== null;
}

type Layout = 'slip' | 'sticker';
type Size = '3' | '4' | '5';

/** How many stickers fit on one A4 page (10 mm margins): a QR of `cm` with a line of text under it. */
function stickerCount(cm: number): number {
  return Math.floor(190 / (cm * 10 + 6)) * Math.floor(277 / (cm * 10 + 12));
}

const PRINT_CSS: Record<Layout, string> = {
  slip: '@page { size: 105mm 148mm; margin: 0; } .pq-print { display: block !important; } .pq-page { box-shadow: none !important; }',
  sticker: '@page { size: A4 portrait; margin: 0; } .pq-print { display: block !important; } .pq-page { box-shadow: none !important; }',
};

/** One printed page: an A6 slip, or an A4 sheet of stickers. Sizes in mm, so print and PDF match the paper. */
function QrPage({ layout, qr, e, withPhoto, names, size }: {
  layout: Layout; qr: PersonalQr; e: Engineer; withPhoto: boolean; names: boolean; size: Size;
}) {
  if (layout === 'sticker') {
    const cm = Number(size);
    return (
      <div className="pq-page pq-a4" dir="ltr">
        {Array.from({ length: stickerCount(cm) }, (_, i) => (
          <div key={i} className="pq-sticker" style={{ width: `${cm * 10 + 6}mm`, height: `${cm * 10 + 12}mm` }}>
            <span className="pq-fit" style={{ width: `${cm * 10}mm`, height: `${cm * 10}mm` }}><QrSvg text={qr.verify_url} size={cm * 38} /></span>
            <b>{e.keu_id} · {prettyCode(qr.code)}</b>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="pq-page pq-a6" dir="rtl">
      <div className="pq-slip-head"><img src="/logo.svg" alt="" /><div className="col"><b>یەکێتی ئەندازیارانی کوردستان</b><span dir="ltr">Kurdistan Engineers Union</span></div></div>
      <div className="pq-slip-body">
        {withPhoto && e.photo_url && <div className="pq-slip-photo"><img src={e.photo_url} alt="" /></div>}
        <div className="col" style={{ gap: '1mm', minWidth: 0 }}>
          <b className="pq-slip-name">{e.full_name}</b>
          {names && e.name_en && <span dir="ltr" className="pq-slip-en">{e.name_en}</span>}
          <span className="pq-slip-no">ژمارەی ئەندامێتی · <span dir="ltr">KEU no.</span> <b dir="ltr">{e.keu_id}</b></span>
        </div>
      </div>
      <div className="pq-slip-qr"><span className="pq-fit" style={{ width: '56mm', height: '56mm' }}><QrSvg text={qr.verify_url} size={212} /></span></div>
      <div className="pq-slip-code" dir="ltr">{prettyCode(qr.code)}</div>
      <div className="pq-slip-hint">سکانی بکە بۆ پشکنینی ئەندامێتی<br /><span dir="ltr">Scan to check membership</span></div>
    </div>
  );
}

/** The "Personal QR code" window: preview, then print, PDF, PNG or copy. */
function QrDialog({ e, qr, onClose, onNewCode }: { e: Engineer; qr: PersonalQr; onClose: () => void; onNewCode?: () => void }) {
  const q = useQrText();
  const { t } = useI18n();
  const toast = useToast();
  const [layout, setLayout] = useState<Layout>('slip');
  const [size, setSize] = useState<Size>('4');
  const [withPhoto, setWithPhoto] = useState(!!e.photo_url);
  const [names, setNames] = useState(true);
  const [busy, setBusy] = useState<'print' | 'pdf' | 'png' | 'copy' | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const page = <QrPage layout={layout} qr={qr} e={e} withPhoto={withPhoto} names={names} size={size} />;

  const run = async (what: NonNullable<typeof busy>, work: () => Promise<void>) => {
    setBusy(what);
    try { await work(); } catch { toast(t('error'), 'bad'); } finally { setBusy(null); }
  };
  const print = () => run('print', async () => { if (holder.current) await printPages(holder.current, { orientation: 'portrait', margins: 'normal' }, PRINT_CSS[layout]); });
  const pdf = () => run('pdf', async () => {
    if (!holder.current) return;
    const bytes = await pdfOf(holder.current, undefined, '.pq-page', q('qrTitle'));
    await saveBinary(`qr-${e.keu_id}.pdf`, 'PDF', 'pdf', bytes);
  });
  const png = () => run('png', async () => { if (await savePng(qr, e.keu_id)) toast(q('saved')); });
  const copy = () => run('copy', async () => { await copyPng(qr, e.keu_id); toast(q('copied')); });

  return (
    <Dialog title={q('qrTitle')} subtitle={`${e.keu_id} · ${e.full_name}`} icon="qr" iconTone="violet" width={820} onClose={onClose}
      onKeyDown={(ev) => { if (ev.ctrlKey && ev.key.toLowerCase() === 'p') { ev.preventDefault(); void print(); } }}
      footer={<>
        {onNewCode && <Button icon="refresh" onClick={onNewCode}>{q('newCode')}</Button>}
        <span className="grow" />
        <Button icon="copy" busy={busy === 'copy'} onClick={() => void copy()}>{q('copy')}</Button>
        <Button icon="image" busy={busy === 'png'} onClick={() => void png()}>{q('savePng')}</Button>
        <Button icon="pdf" busy={busy === 'pdf'} onClick={() => void pdf()}>PDF</Button>
        <Button variant="primary" icon="print" shortcut="Ctrl+P" busy={busy === 'print'} onClick={() => void print()}>{q('print')}</Button>
      </>}>
      <div className="pq-dialog">
        <div className="pq-preview"><div className={`pq-zoom ${layout}`}>{page}</div></div>
        <div className="pq-side">
          <Segmented<Layout> label={q('layout')} value={layout} onValue={setLayout} options={[{ value: 'slip', label: q('slip') }, { value: 'sticker', label: q('sticker') }]} />
          {layout === 'slip' ? (
            <div className="col" style={{ gap: 8 }}>
              <Checkbox label={q('withPhoto')} checked={withPhoto} onValue={setWithPhoto} disabled={!e.photo_url} />
              <Checkbox label={q('withNames')} checked={names} onValue={setNames} />
              <span className="muted small">{q('slipHint')}</span>
            </div>
          ) : (
            <div className="col" style={{ gap: 8 }}>
              <Segmented<Size> label={q('size')} value={size} onValue={setSize} options={(['3', '4', '5'] as Size[]).map((s) => ({ value: s, label: `${s} cm` }))} />
              <span className="muted small">{q('stickerHint')}</span>
            </div>
          )}
          <dl className="pf-facts pq-facts">
            <dt>{q('code')}</dt><dd><b className="ltr">{prettyCode(qr.code)}</b></dd>
            <dt>{q('link')}</dt><dd><span className="ltr small pq-link">{qr.verify_url.replace(/^https?:\/\//, '')}</span></dd>
            <dt>{q('made')}</dt><dd>{qr.made_at ? <span className="ltr">{qr.made_at.slice(0, 10).replace(/-/g, '/')}</span> : <span className="muted">—</span>}</dd>
          </dl>
          <div className="pq-info"><Icon name="info" size={16} /><span>{q('info')}</span></div>
        </div>
      </div>
      {/* Full size, off screen: what is printed or saved as PDF. */}
      <div ref={holder} className="pq-print" aria-hidden>{page}</div>
    </Dialog>
  );
}

/**
 * Everything the profile needs for the QR code: the tile for the header, an
 * opener for the ribbon button, and the windows and menu to render.
 */
export function usePersonalQrTools(e: Engineer | undefined) {
  const q = useQrText();
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const menu = useMenu();
  const id = e?.id ?? 0;
  const query = usePersonalQr(id, !!e);
  const qr = query.data;
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const canRenew = can('engineers.cards');
  const fail = () => toast(t('error'), 'bad');

  const renew = async () => {
    setRenewing(true);
    try {
      const r = await api.post<Single<PersonalQr>>(`/engineers/${id}/qr/renew`);
      qc.setQueryData(['engineer', id, 'qr'], r.data);
      void qc.invalidateQueries({ queryKey: ['engineer-card-codes'] });
      setAsking(false);
      toast(q('newDone', { code: prettyCode(r.data.code) }));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally { setRenewing(false); }
  };

  const showMenu = (x: number, y: number) => {
    if (!qr || !e) return;
    menu.open({ x, y, items: [
      { label: q('showLarge'), icon: 'qr', tone: 'violet', onSelect: () => setOpen(true) },
      { label: q('print'), icon: 'print', onSelect: () => setOpen(true) },
      { separator: true },
      { label: q('copy'), icon: 'copy', onSelect: () => void copyPng(qr, e.keu_id).then(() => toast(q('copied')), fail) },
      { label: q('copyLink'), icon: 'link', onSelect: () => void copyText(qr.verify_url).then(() => toast(q('copied')), fail) },
      { label: q('savePng'), icon: 'image', onSelect: () => void savePng(qr, e.keu_id).then((ok) => ok && toast(q('saved')), fail) },
      ...(canRenew ? [{ separator: true as const }, { label: q('newCode'), icon: 'refresh' as const, danger: true, onSelect: () => setAsking(true) }] : []),
    ] });
  };

  const tile: ReactNode = (
    <button type="button" className="pq-tile" title={q('scanHint')} disabled={!qr} onClick={() => setOpen(true)}
      onContextMenu={(ev) => { ev.preventDefault(); showMenu(ev.clientX, ev.clientY); }}>
      {qr ? <QrSvg text={qr.verify_url} size={92} /> : <span className="pq-svg pq-wait" style={{ width: 92, height: 92 }}>{query.isLoading ? <Spinner size={16} /> : <Icon name="qr" size={28} />}</span>}
      <b className="ltr">{qr ? prettyCode(qr.code) : '—'}</b>
      <span>{q('qrTitle')}</span>
    </button>
  );

  const windows: ReactNode = (
    <>
      <Menu state={menu.state} onClose={menu.close} />
      {open && e && qr && <QrDialog e={e} qr={qr} onClose={() => setOpen(false)} onNewCode={canRenew ? () => setAsking(true) : undefined} />}
      {asking && qr && (
        <MessageBox kind="warning" title={q('newTitle')} heading={q('newHead')} width={480} onClose={() => setAsking(false)}
          buttons={[{ label: q('newYes'), primary: true, busy: renewing, onClick: () => void renew() }, { label: q('cancel'), focus: true, onClick: () => setAsking(false) }]}>
          {q('newBody', { code: prettyCode(qr.code) })}
        </MessageBox>
      )}
    </>
  );

  return { tile, windows, open: () => { if (qr) setOpen(true); }, ready: !!qr, label: q('qrShort') };
}
