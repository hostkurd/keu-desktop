import { PDFDocument } from 'pdf-lib';
import { buildXlsx, type XlsxSheet } from '../../lib/xlsx';
import { cellValue, type ReportDoc } from './model';
import type { PageSetup } from './Pages';

/** Every CSS rule the page uses, as text. */
function cssText(doc: Document): string {
  let out = '';
  for (const sheet of [...doc.styleSheets]) {
    try { for (const rule of [...sheet.cssRules]) out += rule.cssText + '\n'; } catch { /* another origin */ }
  }
  return out;
}

/**
 * Print the pages on A4 through a hidden frame in the window the report is in
 * (Windows shows its print dialog). Each page is one sheet of paper.
 * Colours print exactly as on screen: by default the browser drops background
 * colours when printing, which lost the letter style's side band and red rule
 * (Khalat, 2026-12-21).
 */
export async function printPages(pages: HTMLElement, setup: PageSetup, extraCss = ''): Promise<void> {
  const doc = pages.ownerDocument;
  const frame = doc.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0;visibility:hidden';
  doc.body.appendChild(frame);
  const html = `<!doctype html><html lang="${doc.documentElement.lang}" dir="${doc.documentElement.dir}"><head><meta charset="utf-8"><style>${cssText(doc)}</style>
<style>@page { size: A4 ${setup.orientation}; margin: 0; }
*, *::before, *::after { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } html, body { margin: 0 !important; background: #fff !important; overflow: visible !important; height: auto !important; }
.rp-pages { zoom: 1 !important; gap: 0 !important; padding: 0 !important; display: block !important; }
.rp-page { box-shadow: none !important; margin: 0 !important; break-after: page; content-visibility: visible !important; }
.rp-page:last-child { break-after: auto; } mark.rp-hit { background: none !important; color: inherit !important; }${extraCss}</style></head><body>${pages.outerHTML}</body></html>`;
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    frame.srcdoc = html;
  });
  const w = frame.contentWindow!;
  await w.document.fonts.ready;
  await Promise.all([...w.document.images].map((im) => (im.complete ? null : im.decode().catch(() => null))));
  w.focus();
  w.print();
  setTimeout(() => frame.remove(), 60_000);
}

/**
 * Pages far from the screen are drawn as empty sheets. Print and PDF ask the
 * pages to draw all of them while they work, then let them go back.
 */
export async function withAllPages<T>(pages: HTMLElement, work: () => Promise<T>): Promise<T> {
  pages.dispatchEvent(new CustomEvent('rp-all', { detail: true }));
  const win = pages.ownerDocument.defaultView ?? window;
  for (let i = 0; i < 600 && pages.dataset.all !== '1'; i++) await new Promise((r) => win.setTimeout(r, 25));
  await new Promise((r) => win.requestAnimationFrame(() => r(null)));
  try { return await work(); } finally { pages.dispatchEvent(new CustomEvent('rp-all', { detail: false })); }
}

/* ---- PDF -------------------------------------------------------------------- */

const dataUrls = new Map<string, Promise<string>>();
function toDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return Promise.resolve(url);
  let p = dataUrls.get(url);
  if (!p) {
    p = fetch(url).then((r) => r.blob()).then((b) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(b);
    }));
    dataUrls.set(url, p);
  }
  return p;
}

/** The app's CSS with its fonts written in, so a page drawn as a picture keeps the Kurdish font. */
async function embeddedCss(doc: Document): Promise<string> {
  let css = '';
  for (const sheet of [...doc.styleSheets]) {
    let rules: CSSRule[];
    try { rules = [...sheet.cssRules]; } catch { continue; }
    const base = sheet.href ?? doc.baseURI;
    for (const rule of rules) {
      let text = rule.cssText;
      if (rule instanceof CSSFontFaceRule) {
        const urls = [...text.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1]);
        for (const u of urls) {
          try { text = text.split(u).join(await toDataUrl(new URL(u, base).href)); } catch { /* keep the link */ }
        }
      }
      css += text + '\n';
    }
  }
  return css;
}

function drawPage(page: HTMLElement, css: string, scale: number, font: string): Promise<Blob> {
  const w = page.offsetWidth;
  const h = page.offsetHeight;
  const clone = page.cloneNode(true) as HTMLElement;
  clone.style.margin = '0';
  clone.style.boxShadow = 'none';
  clone.querySelectorAll('mark.rp-hit').forEach((m) => m.replaceWith(m.textContent ?? ''));
  const body = new XMLSerializer().serializeToString(clone);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" lang="${page.ownerDocument.documentElement.lang}" dir="${page.ownerDocument.documentElement.dir}" style="width:${w}px;height:${h}px;background:#fff;font-family:${font.replace(/"/g, "'")}"><style><![CDATA[${css}]]></style>${body}</div></foreignObject></svg>`;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PDF page failed'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => reject(new Error('PDF page failed'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

/**
 * The pages as a PDF file, one A4 page each, drawn at print quality
 * (about 190 dots per inch) so Kurdish text looks exactly as on screen.
 */
export async function pdfOf(pages: HTMLElement, onProgress?: (done: number, total: number) => void, selector = '.rp-page', title?: string): Promise<Uint8Array> {
  const doc = pages.ownerDocument;
  const list = [...pages.querySelectorAll<HTMLElement>(selector)];
  // Pictures (logo, photos) go into the page itself.
  const holder = pages.cloneNode(true) as HTMLElement;
  holder.style.cssText = 'position:fixed;left:-99999px;top:0;zoom:1';
  doc.body.appendChild(holder);
  try {
    await Promise.all([...holder.querySelectorAll('img')].map(async (im) => { im.src = await toDataUrl(im.src).catch(() => im.src); }));
    const css = await embeddedCss(doc);
    // The page's font comes from <body>, which a page drawn on its own does not have.
    const font = getComputedStyle(list[0] ?? doc.body).fontFamily;
    const pdf = await PDFDocument.create();
    const clones = [...holder.querySelectorAll<HTMLElement>(selector)];
    for (let i = 0; i < clones.length; i++) {
      const page = clones[i];
      const jpg = await pdf.embedJpg(await (await drawPage(page, css, 2, font)).arrayBuffer());
      const p = pdf.addPage([page.offsetWidth * 0.75, page.offsetHeight * 0.75]);
      p.drawImage(jpg, { x: 0, y: 0, width: p.getWidth(), height: p.getHeight() });
      onProgress?.(i + 1, list.length);
    }
    pdf.setTitle(title ?? list[0]?.querySelector('.rp-title h2')?.textContent ?? 'KEU');
    pdf.setProducer('KEU');
    return await pdf.save();
  } finally {
    holder.remove();
  }
}

/* ---- Excel ------------------------------------------------------------------ */

/** Every table becomes a sheet; facts and totals go on a first "details" sheet. */
export function excelOf(doc: ReportDoc, rtl: boolean, detailsName: string): Uint8Array {
  const sheets: XlsxSheet[] = [];
  const facts: (string | number | null)[][] = [];
  for (const b of doc.blocks) {
    if (b.kind === 'project') facts.push([b.code, null]);
    if (b.kind === 'kv' || b.kind === 'project') b.items.forEach(([k, v]) => facts.push([k, cellValue(v)]));
    if (b.kind === 'cards') b.items.forEach((c) => facts.push([c.label, c.value]));
    if (b.kind === 'table') {
      sheets.push({
        name: b.title ?? doc.title,
        header: b.columns.map((c) => c.label),
        rows: [...b.rows, ...(b.foot ? [b.foot] : [])].map((r) => b.columns.map((c, i) => cellValue(r[i], c))),
        rtl,
      });
    }
  }
  if (facts.length) sheets.unshift({ name: detailsName, header: [doc.title, doc.subtitle ?? ''], rows: facts, rtl });
  if (sheets.length === 0) sheets.push({ name: doc.title, header: [doc.title], rows: [], rtl });
  return buildXlsx(sheets);
}
