import { useQuery, useQueryClient } from '@tanstack/react-query';
import { invoke } from '@tauri-apps/api/core';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { PDFDocument, degrees } from 'pdf-lib';
import { api, inTauri, type Page, type Single } from '../../lib/api';
import type { DocumentRow } from '../../lib/types';
import type { IconName } from '../../ui/Icon';

/**
 * Documents on the private S3 bucket. The API hands out signed links only:
 * the app sends files straight to S3 (PUT) and reads them from there, through
 * the Rust side in the Tauri app so the bucket needs no CORS settings.
 */

export type Owner = 'bureau' | 'engineer' | 'project';
/** What a file can be sent to: a record with a file manager, or a pre-registration form. */
export type UploadOwner = { owner: Owner | 'registration'; id: number };
export type OwnerRef = { owner: Owner; id: number; name: string; no: number };

/** Document permissions are per owner: documents.engineers.view, documents.bureaus.delete, ... */
export const docPermission = (owner: Owner, action: 'view' | 'upload' | 'delete') => `documents.${owner}s.${action}`;

export const ownerFolder = (o: OwnerRef) => `${o.owner === 'bureau' ? 'Bureaus' : o.owner === 'engineer' ? 'Engs' : 'Projects'}/${o.owner === 'project' ? o.id : o.no}/`;

export const isImage = (d: Pick<DocumentRow, 'mime_type'>) => !!d.mime_type?.startsWith('image/');
export const isPdf = (d: Pick<DocumentRow, 'mime_type' | 'original_name'>) => d.mime_type === 'application/pdf' || d.original_name.toLowerCase().endsWith('.pdf');

export function docIcon(d: DocumentRow): { icon: IconName; tone: string } {
  if (isPdf(d)) return { icon: 'pdf', tone: 'c-red' };
  if (isImage(d)) return { icon: 'image', tone: 'c-blue' };
  if (/\.(xlsx?|csv)$/i.test(d.original_name)) return { icon: 'excel', tone: 'c-green' };
  return { icon: 'doc', tone: 'c-gray' };
}

export const fileType = (d: DocumentRow) => (d.original_name.split('.').pop() ?? '').toUpperCase();

export function sizeText(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const docsKey = (o: { owner: Owner; id: number }) => [o.owner, o.id, 'documents'];

/** Every document of one owner (newest first). Bureaus have up to a few thousand; the list is light. */
export function useDocs(o: { owner: Owner; id: number }) {
  return useQuery({
    queryKey: docsKey(o),
    queryFn: () => api.get<Page<DocumentRow>>('/documents', { [`${o.owner}_id`]: o.id, per_page: 5000 }),
    // view_url lasts 30 minutes: fetch again well before.
    staleTime: 60_000,
    refetchInterval: 20 * 60_000,
  });
}

export function useRefreshDocs() {
  const queryClient = useQueryClient();
  return (o: { owner: Owner; id: number }) => queryClient.invalidateQueries({ queryKey: docsKey(o) });
}

/* ---- Upload -------------------------------------------------------------- */

export type UploadFile = { name: string; type: string; data: Blob; pages?: number };

type Started = { upload_url: string; method: 'PUT'; headers: Record<string, string>; upload_token: string; thumb_upload_url?: string; thumb_headers?: Record<string, string> };

const httpFetch = (url: string, init: RequestInit) => (inTauri ? tauriFetch(url, init) : fetch(url, init));

/**
 * A signed PUT link from the API, then the file and its small thumbnail
 * straight to S3. Returns the upload token and whether the thumbnail arrived.
 */
async function sendFile(o: UploadOwner, file: UploadFile): Promise<{ token: string; thumb: boolean }> {
  const type = file.type || guessType(file.name);
  const started = await api.post<Single<Started>>('/documents/uploads', {
    [`${o.owner}_id`]: o.id, file_name: file.name, mime_type: type, size_bytes: file.data.size,
  });
  const body = new Uint8Array(await file.data.arrayBuffer());
  const put = await httpFetch(started.data.upload_url, { method: 'PUT', headers: started.data.headers, body });
  if (!put.ok) throw new Error(`Server ${put.status}`);
  let thumb = false;
  const small = started.data.thumb_upload_url ? await makeThumb(file.data, type) : null;
  if (small && started.data.thumb_upload_url) {
    // A missing thumbnail is not worth failing the upload for: the grid shows the file instead.
    const sent = await httpFetch(started.data.thumb_upload_url, { method: 'PUT', headers: started.data.thumb_headers ?? { 'Content-Type': 'image/jpeg' }, body: new Uint8Array(await small.arrayBuffer()) }).catch(() => null);
    thumb = !!sent?.ok;
  }
  return { token: started.data.upload_token, thumb };
}

/** file_date (old files): the document's date instead of today; guess_type: the server picks the type from the title. */
export type UploadMeta = { title: string | null; category_id: number | null; note: string | null; file_date?: string | null; guess_type?: boolean };

/** Send one file and save it as a document. */
export async function uploadOne(o: UploadOwner, file: UploadFile, meta: UploadMeta): Promise<DocumentRow> {
  const sent = await sendFile(o, file);
  const saved = await api.post<Single<DocumentRow>>('/documents', {
    upload_token: sent.token, thumb: sent.thumb, title: meta.title, category_id: meta.category_id, note: meta.note, page_count: file.pages ?? null,
    ...(meta.file_date ? { file_date: meta.file_date } : {}), ...(meta.guess_type ? { guess_type: true } : {}),
  });
  return saved.data;
}

export function ownerOf(d: DocumentRow): { owner: Owner; id: number } {
  if (d.engineer_id) return { owner: 'engineer', id: d.engineer_id };
  if (d.bureau_id) return { owner: 'bureau', id: d.bureau_id };
  return { owner: 'project', id: d.project_id ?? 0 };
}

/** An edited image takes the place of the document's file; the server keeps the original. */
export async function replaceImage(d: DocumentRow, image: Blob): Promise<DocumentRow> {
  const name = d.original_name.replace(/\.[^.]+$/, '') + '.jpg';
  const sent = await sendFile(ownerOf(d), { name, type: 'image/jpeg', data: image });
  return (await api.put<Single<DocumentRow>>(`/documents/${d.id}/file`, { upload_token: sent.token, thumb: sent.thumb })).data;
}

export async function restoreOriginal(d: DocumentRow): Promise<DocumentRow> {
  return (await api.post<Single<DocumentRow>>(`/documents/${d.id}/restore`, {})).data;
}

/* ---- Thumbnails ---------------------------------------------------------- */

/** The longest side of a thumbnail (the grid's large icons are about 260 x 290). */
export const THUMB_SIDE = 400;

function drawThumb(source: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const scale = Math.min(1, THUMB_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvasJpeg(canvas, 0.75);
}

/**
 * A small JPEG of an image, or of a PDF's first page; null for other files
 * or when the file cannot be read (the grid then shows the full file or an icon).
 */
export async function makeThumb(data: Blob, type: string): Promise<Blob | null> {
  try {
    if (/^image\/(jpeg|png|webp|bmp|gif)$/.test(type)) {
      const url = URL.createObjectURL(data);
      try {
        const img = await loadImage(url);
        return await drawThumb(img, img.naturalWidth, img.naturalHeight);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (type === 'application/pdf') {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer())}).promise;
      try {
        const page = await doc.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2, THUMB_SIDE / Math.max(base.width, base.height)) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
        return await canvasJpeg(canvas, 0.75);
      } finally {
        await doc.destroy();
      }
    }
  } catch {
    /* no thumbnail */
  }
  return null;
}

export function guessType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return ({
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff',
    pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', txt: 'text/plain',
  } as Record<string, string>)[ext] ?? 'application/octet-stream';
}

/* ---- Images and PDFs ----------------------------------------------------- */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

/**
 * A photo made smaller: the long side at most `maxSide` pixels, as JPEG.
 * Small photos, and other image types than JPEG/PNG/WebP/BMP, stay as they are.
 */
export async function shrinkImage(file: File | Blob, name: string, maxSide: number): Promise<UploadFile> {
  const type = file.type || guessType(name);
  if (!maxSide || !/^image\/(jpeg|png|webp|bmp)$/.test(type)) return { name, type, data: file };
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    if (scale === 1 && type === 'image/jpeg') return { name, type, data: file };
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; // PNG transparency becomes white paper
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await canvasJpeg(canvas);
    // Keep the original when the "smaller" copy is not smaller.
    if (blob.size >= file.size && type === 'image/jpeg') return { name, type, data: file };
    return { name: name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', data: blob };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function canvasJpeg(canvas: HTMLCanvasElement, quality = 0.85): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('jpeg'))), 'image/jpeg', quality));
}

const isJpegBytes = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
const isPngBytes = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50;

/** Any image drawn to a JPEG (white behind see-through parts). */
async function redrawJpeg(blob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0);
    return await canvasJpeg(c, 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Image bytes a PDF can hold: JPEG or PNG as they are, anything else (BMP,
 * WebP, a BMP named .jpg from a scanner...) drawn to JPEG first. Checks the
 * bytes, not the name or type, which can be wrong.
 */
async function pdfImageBytes(blob: Blob): Promise<{ data: Uint8Array; png: boolean }> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (isPngBytes(bytes)) return { data: bytes, png: true };
  if (isJpegBytes(bytes)) return { data: bytes, png: false };
  return { data: new Uint8Array(await (await redrawJpeg(blob)).arrayBuffer()), png: false };
}

/** A scanned page as a real JPEG, whatever type the scanner sent. */
export async function asJpeg(blob: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  if (isJpegBytes(bytes)) return new Blob([blob], { type: 'image/jpeg' });
  return redrawJpeg(blob);
}

/** A page for a new PDF: JPEG or PNG bytes, and how it is turned. */
export type PdfPage = { data: Blob; rotation?: number };

/** One PDF from images, a page each, at the image's own size (scans keep their paper size). */
export async function imagesToPdf(pages: PdfPage[], title: string | null): Promise<Blob> {
  const pdf = await PDFDocument.create();
  if (title) pdf.setTitle(title);
  pdf.setCreator('KEU staff app');
  for (const page of pages) {
    const { data, png } = await pdfImageBytes(page.data);
    const img = png ? await pdf.embedPng(data) : await pdf.embedJpg(data);
    const p = pdf.addPage([img.width, img.height]);
    p.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    if (page.rotation) p.setRotation(degrees(page.rotation));
  }
  const out = await pdf.save();
  return new Blob([out as BlobPart], { type: 'application/pdf' });
}

/** The bytes of a document (through its signed view link), e.g. to join it into a PDF. */
export async function fetchDoc(d: Pick<DocumentRow, 'id' | 'view_url' | 'mime_type'>): Promise<Blob> {
  const url = d.view_url ?? (await downloadUrl(d));
  const r = await httpFetch(url, { method: 'GET' });
  if (!r.ok) throw new Error(`Server ${r.status}`);
  return new Blob([await r.arrayBuffer()], { type: d.mime_type ?? 'application/octet-stream' });
}

/** Joins image documents into one PDF (each image keeps its rotation). PDFs in the selection are added page by page. */
export async function joinToPdf(docs: DocumentRow[], title: string | null): Promise<{ data: Blob; pages: number }> {
  const pdf = await PDFDocument.create();
  if (title) pdf.setTitle(title);
  for (const d of docs) {
    const blob = await fetchDoc(d);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (isPdf(d)) {
      const src = await PDFDocument.load(bytes);
      for (const p of await pdf.copyPages(src, src.getPageIndices())) pdf.addPage(p);
      continue;
    }
    const { data, png } = await pdfImageBytes(blob);
    const img = png ? await pdf.embedPng(data) : await pdf.embedJpg(data);
    const p = pdf.addPage([img.width, img.height]);
    p.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    if (d.rotation) p.setRotation(degrees(d.rotation));
  }
  const out = await pdf.save();
  return { data: new Blob([out as BlobPart], { type: 'application/pdf' }), pages: pdf.getPageCount() };
}

/** Pages of a PDF file the person picked (for page_count). */
export async function pdfPages(file: Blob): Promise<number | undefined> {
  try {
    const pdf = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    return pdf.getPageCount();
  } catch {
    return undefined;
  }
}

export function blobFromBase64(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/* ---- Open, download, print ---------------------------------------------- */

/** A signed download link (attachment); `expires` in seconds, up to a day. */
export async function downloadUrl(d: Pick<DocumentRow, 'id'>, expires?: number): Promise<string> {
  const r = await api.get<Single<{ url: string }>>(`/documents/${d.id}/download`, expires ? { expires } : undefined);
  return r.data.url;
}

const saveName = (d: DocumentRow) => {
  const ext = d.original_name.includes('.') ? '.' + d.original_name.split('.').pop() : '';
  const base = (d.title || d.original_name.replace(/\.[^.]+$/, '')).replace(/[\\/:*?"<>|]+/g, '_').trim();
  return base.endsWith(ext) ? base : base + ext;
};

/** Save one file where the person picks ("Save as"). Returns false when they cancel. */
export async function saveDoc(d: DocumentRow): Promise<boolean> {
  const url = await downloadUrl(d);
  if (!inTauri) { window.open(url, '_blank'); return true; }
  return (await invoke<string | null>('save_url', { url, fileName: saveName(d) })) !== null;
}

/** Save several files into one folder the person picks. */
export async function saveDocs(docs: DocumentRow[]): Promise<boolean> {
  const files: [string, string][] = [];
  for (const d of docs) files.push([await downloadUrl(d), saveName(d)]);
  if (!inTauri) { files.forEach(([u]) => window.open(u, '_blank')); return true; }
  return (await invoke<string | null>('save_urls', { files })) !== null;
}

/** Open in the default viewer (browser): images and PDFs show, other files download. */
export async function openDoc(d: Pick<DocumentRow, 'id' | 'view_url'>): Promise<void> {
  const url = d.view_url ?? (await downloadUrl(d));
  if (inTauri) {
    const { openUrl } = await import('../../lib/open');
    await openUrl(url);
  } else window.open(url, '_blank');
}

/**
 * Print images (turned as shown) through a hidden frame; a PDF prints from
 * its own copy in the frame. Other files open in their viewer to print there.
 */
export async function printDocs(docs: DocumentRow[]): Promise<void> {
  const images = docs.filter(isImage);
  const pdfs = docs.filter(isPdf);
  if (images.length === 0 && pdfs.length === 1) {
    const blob = await fetchDoc(pdfs[0]);
    return printFrame(URL.createObjectURL(blob), true);
  }
  if (images.length === 0) { await openDoc(docs[0]); return; }
  const parts = await Promise.all(images.map(async (d) => ({ src: URL.createObjectURL(await fetchDoc(d)), rotation: d.rotation })));
  const html = `<!doctype html><html><head><style>
    @page { margin: 8mm; } html, body { margin: 0; }
    .p { page-break-after: always; height: 100vh; display: flex; align-items: center; justify-content: center; }
    .p:last-child { page-break-after: auto; }
    img { max-width: 100%; max-height: 100%; }
    .r90 img, .r270 img { max-width: 100vh; max-height: 100vw; }
    .r90 img { transform: rotate(90deg); } .r180 img { transform: rotate(180deg); } .r270 img { transform: rotate(270deg); }
  </style></head><body>${parts.map((p) => `<div class="p r${p.rotation}"><img src="${p.src}"></div>`).join('')}</body></html>`;
  await printFrame(URL.createObjectURL(new Blob([html], { type: 'text/html' })), false);
  setTimeout(() => parts.forEach((p) => URL.revokeObjectURL(p.src)), 60_000);
}

function printFrame(src: string, pdf: boolean): Promise<void> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    frame.onload = () => {
      // Images in the page need a moment to decode; a PDF viewer to start.
      setTimeout(() => {
        try { frame.contentWindow?.focus(); frame.contentWindow?.print(); } finally {
          setTimeout(() => { frame.remove(); URL.revokeObjectURL(src); }, 60_000);
          resolve();
        }
      }, pdf ? 800 : 300);
    };
    frame.src = src;
    document.body.appendChild(frame);
  });
}

/* ---- Scanner (Tauri, Windows WIA) ----------------------------------------- */

export type Scanner = { id: string; name: string };
export type ScanOptions = { scannerId: string; source: 'feeder' | 'glass'; color: 'color' | 'gray' | 'bw'; dpi: number; bothSides: boolean };

export const canScan = inTauri;
export const listScanners = () => (inTauri ? invoke<Scanner[]>('list_scanners') : Promise.resolve([] as Scanner[]));
export const scanPages = async (options: ScanOptions): Promise<Blob[]> =>
  Promise.all((await invoke<string[]>('scan_pages', { options })).map((b64) => asJpeg(blobFromBase64(b64, 'application/octet-stream'))));
