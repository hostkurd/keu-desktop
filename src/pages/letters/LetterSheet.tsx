import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import type { LetterLang, LetterStatus, Signer } from './letters';
import { letterWord } from './text';
import { footerLines, REPORT_SETTINGS_DEFAULT, useReportSettings } from '../../lib/reportSettings';

export type SheetData = {
  number: string | null;
  date: string;
  recipient: string;
  subject: string;
  /** Filled HTML. */
  body: string;
  copies_to: string[];
  signer: Signer | null;
  language: LetterLang;
  status: LetterStatus;
  verify_code: string | null;
  verify_url: string | null;
  valid_until: string | null;
  /** Print the signature and stamp images. */
  images: boolean;
};

export const A4_W = 794;
export const A4_H = 1123;

function Qr({ text, size }: { text: string; size: number }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    return qr.createSvgTag({ cellSize: size / n, margin: 0, scalable: true });
  }, [text, size]);
  return <span className="lt-qr" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

const ymd = (d: string | null) => (d ? d.slice(0, 10).replace(/-/g, '/') : '');

/** One A4 page of an official letter on the union's letterhead. */
export function LetterSheet({ data, scale = 1 }: { data: SheetData; scale?: number }) {
  const lang = data.language;
  const w = (k: Parameters<typeof letterWord>[0]) => letterWord(k, lang);
  const dir = lang === 'en' ? 'ltr' : 'rtl';
  const signerName = data.signer ? (lang === 'en' ? data.signer.name_en || data.signer.name : data.signer.name) : '';
  const signerTitle = data.signer ? (lang === 'en' ? data.signer.title_en || data.signer.title : data.signer.title) : '';
  const settings = useReportSettings().data ?? REPORT_SETTINGS_DEFAULT;
  const foot = footerLines(settings, lang === 'en' ? 'en' : 'ku');
  const verify = data.verify_url ?? 'https://keu.apps.hostkurd.com/verify/DRAFT';
  return (
    <div className="lt-sheet-wrap" style={{ width: A4_W * scale, height: A4_H * scale }}>
      <div className="lt-sheet" dir={dir} style={{ transform: `scale(${scale})` }}>
        <header className="lt-head">
          <div className="lt-head-ku" dir="rtl"><b>یەکێتی ئەندازیارانی کوردستان</b><span>بارەگای گشتی · سلێمانی</span></div>
          <img src="/logo.svg" alt="" />
          <div className="lt-head-en" dir="ltr"><b>Kurdistan Engineers Union</b><span>Head office · Sulaymaniyah</span></div>
        </header>
        <div className="lt-meta">
          <div className="col">
            <span>{w('ltNo')}: <b className="ltr">{data.number ?? '—/————'}</b></span>
            <span>{w('ltDate')}: <b className="ltr">{ymd(data.date)}</b></span>
          </div>
          <span className="grow" />
          {data.status !== 'draft' && data.verify_code && <Qr text={verify} size={64} />}
        </div>

        <div className="lt-to"><span className="muted">{w('ltTo')} /</span> <b>{data.recipient || '…'}</b></div>
        <div className="lt-subject">{w('ltSubj')} / <u>{data.subject || '…'}</u></div>

        <div className="lt-body" dangerouslySetInnerHTML={{ __html: data.body }} />

        <div className="lt-sign">
          <span>{w('ltRegards')}</span>
          <div className="lt-sign-img">
            {data.images && data.signer?.stamp_url && <img className="lt-stamp" src={data.signer.stamp_url} alt="" />}
            {data.images && data.signer?.signature_url && <img className="lt-signature" src={data.signer.signature_url} alt="" />}
          </div>
          <b>{signerName}</b>
          <span>{signerTitle}</span>
        </div>

        {data.copies_to.length > 0 && (
          <div className="lt-copies">
            <b>{w('ltCopiesTo')} /</b>
            <ul>{data.copies_to.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </div>
        )}

        <footer className="lt-foot">
          {data.status !== 'draft' && data.verify_code ? (
            <span>{w('ltCheckOnline')} · {w('ltVerifyCode')}: <b className="ltr">{data.verify_code}</b>{data.valid_until && <> · {w('ltValidUntil')}: <b className="ltr">{ymd(data.valid_until)}</b></>}</span>
          ) : <span />}
          <span className="lt-foot-lines">{foot.map((l, i) => <span key={i}>{l}</span>)}</span>
        </footer>

        {data.status === 'draft' && <div className="lt-watermark">{w('ltDraftStamp')}</div>}
        {data.status === 'cancelled' && <div className="lt-watermark red">{w('ltCancelledStamp')}</div>}
      </div>
    </div>
  );
}
