import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { fontFamily, styleOf, STYLE_OPTIONS_DEFAULT, useNumbering, useStyles, type LetterStyle, type LetterHead, type LetterLayout, type NumberingSettings, type LetterLang, type LetterStatus, type Signer } from './letters';
import { letterWord } from './text';
import { footerLines, REPORT_SETTINGS_DEFAULT, useReportSettings } from '../../lib/reportSettings';

export type SheetData = {
  number: string | null;
  date: string;
  recipient: string;
  subject: string;
  /** title: one centred title instead of the To and Subject lines. */
  layout?: LetterLayout;
  /** Filled HTML. */
  body: string;
  copies_to: string[];
  signer: Signer | null;
  language: LetterLang;
  status: LetterStatus;
  verify_code: string | null;
  verify_url: string | null;
  valid_until: string | null;
  /** Print the signature and stamp images (never on a draft). */
  images: boolean;
  /** The sending office's letterhead; the head office's when left out. */
  head?: LetterHead | null;
  ref_no?: string | null;
  ref_date?: string | null;
  attachments?: number;
  urgent?: boolean;
  confidential?: boolean;
  /** The letter's style (page design); none = its template's or the default style. */
  style_id?: number | null;
  /** An issued letter's style as it was issued (a later change never moves it). */
  style?: LetterStyle | null;
};

const MM = 3.78;

/** The parts of a letter that can be clicked in a preview to reach their setting. */
export type LetterPart = 'head' | 'meta' | 'to' | 'ref' | 'subject' | 'body' | 'sign' | 'copies' | 'foot';
/** A preview that can be clicked: hover outlines a part, a click picks it. */
export type SheetPick = { active: LetterPart | null; onPick: (p: LetterPart) => void; label: (p: LetterPart) => string };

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
export function LetterSheet({ data, scale = 1, paper: override, pick, style: styleOver }: {
  data: SheetData; scale?: number;
  /** A style being edited (Settings › Letters › Styles), over the saved one. */
  style?: LetterStyle | null;
  /** Clickable parts (the letter editor's previews). */
  pick?: SheetPick;
  /** Paper settings being edited (Settings › Letters), over the saved ones. */
  paper?: Partial<NumberingSettings>;
}) {
  const lang = data.language;
  const w = (k: Parameters<typeof letterWord>[0]) => letterWord(k, lang);
  const dir = lang === 'en' ? 'ltr' : 'rtl';
  const signerName = data.signer ? (lang === 'en' ? data.signer.name_en || data.signer.name : data.signer.name) : '';
  const signerTitle = data.signer ? (lang === 'en' ? data.signer.title_en || data.signer.title : data.signer.title) : '';
  const settings = useReportSettings().data ?? REPORT_SETTINGS_DEFAULT;
  const saved = useNumbering().data;
  const styles = useStyles().data;
  const style = styleOver ?? data.style ?? styleOf(styles, data.style_id);
  const paper = saved || override ? { ...saved, ...override } as Partial<NumberingSettings> : undefined;
  const en = lang === 'en';
  // The letter footer of the letter settings, else the reports footer; then the office's address line.
  const ownFooter = (en ? paper?.footer_en : paper?.footer_ku) ?? '';
  const footer = ownFooter.trim() ? ownFooter.split('\n').filter((l) => l.trim()) : footerLines(settings, en ? 'en' : 'ku');
  const head = data.head ?? (paper?.head_ku !== undefined ? { line_ku: paper.head_ku, line_en: paper.head_en, address_ku: paper.address_ku, address_en: paper.address_en, phone: paper.phone, email: paper.email, website: paper.website } : null);
  const contact = head ? [en ? head.address_en || head.address_ku : head.address_ku || head.address_en, head.phone, head.email, head.website].filter((x) => x && x.trim()).join('  ·  ') : '';
  const foot = contact ? [...footer, contact] : footer;
  const preprinted = paper?.preprinted ?? false;
  const showQr = paper?.show_qr ?? true;
  const verify = data.verify_url ?? 'https://verify.keu92.org/DRAFT';
  const draft = data.status === 'draft';
  const images = data.images && !draft && !!data.signer;
  const ref = data.ref_no?.trim()
    ? (data.ref_date ? w('ltRefLine').replace('{no}', data.ref_no).replace('{date}', ymd(data.ref_date)) : w('ltRefLineNoDate').replace('{no}', data.ref_no))
    : '';
  // Props for one part: outlined on hover and when active, picked on click.
  const pp = (part: LetterPart, cls: string) => (pick
    ? {
      className: `${cls} lt-part ${pick.active === part ? 'on' : ''}`, 'data-part': part, 'data-label': pick.label(part),
      onClick: (e: React.MouseEvent) => { e.stopPropagation(); pick.onPick(part); },
    }
    : { className: cls });
  // The style's fonts as CSS variables: the whole letter, then each part (empty = the whole letter's).
  const fo = { ...STYLE_OPTIONS_DEFAULT, ...style?.options };
  const all = fontFamily(fo.font_all);
  const fonts: Record<string, string> = {};
  if (all) fonts['--lt-f-all'] = all;
  for (const [part, key] of [['head', fo.font_head], ['title', fo.font_title], ['body', fo.font_body], ['sign', fo.font_sign]] as const) {
    const f = fontFamily(key) ?? all;
    if (f) fonts[`--lt-f-${part}`] = f;
  }
  if (style?.design === 'band' || style?.design === 'plain') {
    const plain = style.design === 'plain';
    const o = { ...STYLE_OPTIONS_DEFAULT, ...style.options, ...(plain ? { band: false } : {}) };
    const corner = (en ? o.corner_en.trim() || o.corner.trim() : o.corner.trim()) || (en ? head?.line_en || head?.line_ku : head?.line_ku || head?.line_en) || '';
    const contactLine = o.footer.trim() || contact || foot.join('  -  ');
    // Plain: contact lines under the QR ("a | b" = two lines; empty = the office e-mail and phone).
    const plainLines = o.footer.trim()
      ? o.footer.split('|').map((x) => x.trim()).filter(Boolean)
      : [head?.email ? `E-mail : ${head.email}` : '', head?.phone ?? ''].filter(Boolean);
    const sign = (
      <div {...pp('sign', 'lt-sign lb-sign')}>
        <div className={`lt-sign-img ${draft || !data.signer ? 'empty' : ''}`}>
          {images && data.signer?.stamp_url && <img className="lt-stamp" src={data.signer.stamp_url} alt="" />}
          {images && data.signer?.signature_url && <img className="lt-signature" src={data.signer.signature_url} alt="" />}
          {draft && data.signer && <span className="lt-sign-hint">{w('ltSignAfterIssue')}</span>}
          {draft && !data.signer && <span className="lt-sign-hint bad"><b>{w('ltNoSigner')}</b>{w('ltNoSignerHint')}</span>}
        </div>
        <b>{signerName}</b>
        <b className="lb-sign-title">{signerTitle}</b>
      </div>
    );
    const copies = data.copies_to.length > 0 ? (
      <div {...pp('copies', 'lb-copies')}>
        <u>{w('ltCopiesTo')}:{plain ? '-' : ''}</u>
        <ul>{data.copies_to.map((c, i) => <li key={i}>{c}</li>)}</ul>
      </div>
    ) : <span />;
    return (
      <div className="lt-sheet-wrap" style={{ width: A4_W * scale, height: A4_H * scale }}>
        <div className={`lt-sheet lt-band ${plain ? 'lt-plain' : ''} ${o.size} ${o.band ? 'with-band' : ''} ${pick ? 'picking' : ''}`} dir={dir} style={{ ...fonts, transform: `scale(${scale})`, ['--lt-s' as string]: scale, ['--lt-c' as string]: o.color, ['--lt-c2' as string]: o.color2 }}>
          {o.watermark && <img className="lb-water" src={o.logo || '/logo.svg'} alt="" />}
          {o.band && (
            <div className="lb-band" aria-hidden>
              <span dir="ltr">{o.band_text}</span>
              <i />
            </div>
          )}
          <header {...pp('head', 'lb-head')} dir="rtl">
            <div className="lb-org">
              {o.org_ku && <b>{o.org_ku}</b>}
              {o.org_ar && <b className="ar">{o.org_ar}</b>}
              {o.dept_ku && <b>{o.dept_ku}</b>}
              {o.org_en && <b className="en" dir="ltr">{o.org_en}</b>}
            </div>
            <img className="lb-logo" src={o.logo || '/logo.svg'} alt="" />
            <div {...pp('meta', 'lb-meta')} dir={dir}>
              {corner && <b className="lb-corner">{corner}</b>}
              <span>{w('ltNo')} : <b className="ltr lb-fill">{data.number ?? ''}</b></span>
              <span>{w('ltDate')} : <b className="ltr lb-fill">{ymd(data.date)}</b></span>
              {!!data.attachments && <span>{w('ltAttachLine').replace('{n}', String(data.attachments))}</span>}
              {(data.urgent || data.confidential) && (
                <span className="lt-marks">
                  {data.confidential && <span className="lt-mark">{w('ltConfidential')}</span>}
                  {data.urgent && <span className="lt-mark">{w('ltUrgent')}</span>}
                </span>
              )}
            </div>
          </header>
          <div className="lb-rule" />

          {data.layout === 'title' ? (
            <>
              <div {...pp('subject', 'lb-title')}>{data.subject || '…'}</div>
              {ref && <div {...pp('ref', 'lt-ref')}>{ref}</div>}
            </>
          ) : (
            <div className="lb-heads">
              <div {...pp('to', 'lb-to')}>{w('ltTo')} / {data.recipient || '…'}</div>
              <div {...pp('subject', 'lb-subject')}>{w('ltSubj')} / {data.subject || '…'}</div>
              {ref && <div {...pp('ref', 'lt-ref')}>{ref}</div>}
            </div>
          )}

          <div {...pp('body', 'lt-body lb-body')} dangerouslySetInnerHTML={{ __html: data.body }} />
          {data.layout !== 'title' && <div className="lt-regards lb-regards">{w('ltRegards')} .</div>}

          {plain ? (
            <>
              {sign}
              <div className="lp-bottom">{copies}</div>
            </>
          ) : (
            <div className="lb-bottom">
              {copies}
              {sign}
            </div>
          )}

          {plain ? (
            <footer {...pp('foot', 'lp-foot')} dir="ltr">
              {showQr && !draft && data.verify_code ? <Qr text={verify} size={64} /> : <span className="lb-qr-gap" />}
              <div className="lp-contact">
                {plainLines.map((x, i) => <b key={i}>{x}</b>)}
              </div>
              {!draft && data.verify_code && (
                <span className="lb-check lp-check" dir={dir}>{w('ltVerifyCode')}: <b className="ltr">{data.verify_code}</b>{data.valid_until && <> · {w('ltValidUntil')}: <b className="ltr">{ymd(data.valid_until)}</b></>}</span>
              )}
            </footer>
          ) : (
            <footer {...pp('foot', 'lb-foot')}>
              <div className="lb-foot-top">
                {showQr && !draft && data.verify_code ? <Qr text={verify} size={62} /> : <span className="lb-qr-gap" />}
                {!draft && data.verify_code && (
                  <span className="lb-check">{w('ltCheckOnline')} · {w('ltVerifyCode')}: <b className="ltr">{data.verify_code}</b>{data.valid_until && <> · {w('ltValidUntil')}: <b className="ltr">{ymd(data.valid_until)}</b></>}</span>
                )}
              </div>
              <div className="lb-contact" dir="ltr">{contactLine}</div>
            </footer>
          )}

          {data.status === 'draft' && <div className="lt-watermark">{w('ltDraftStamp')}</div>}
          {data.status === 'cancelled' && <div className="lt-watermark red">{w('ltCancelledStamp')}</div>}
        </div>
      </div>
    );
  }
  return (
    <div className="lt-sheet-wrap" style={{ width: A4_W * scale, height: A4_H * scale }}>
      <div className={`lt-sheet ${preprinted ? 'preprinted' : ''} ${pick ? 'picking' : ''}`} dir={dir} style={{ ...fonts, transform: `scale(${scale})`, ['--lt-s' as string]: scale, paddingTop: preprinted ? Math.round((paper?.top_space_mm ?? 45) * MM) : undefined }}>
        {!preprinted && (
          <header {...pp('head', 'lt-head')}>
            <div className="lt-head-ku" dir="rtl"><b>یەکێتی ئەندازیارانی کوردستان</b><span>{head?.line_ku || 'بارەگای گشتی · سلێمانی'}</span></div>
            <img src="/logo.svg" alt="" />
            <div className="lt-head-en" dir="ltr"><b>Kurdistan Engineers Union</b><span>{head?.line_en || 'Head office · Sulaymaniyah'}</span></div>
          </header>
        )}
        <div {...pp('meta', 'lt-meta')}>
          <div className="col">
            <span>{w('ltNo')}: <b className="ltr">{data.number ?? '—/————'}</b></span>
            <span>{w('ltDate')}: <b className="ltr">{ymd(data.date)}</b></span>
            {!!data.attachments && <span>{w('ltAttachLine').replace('{n}', String(data.attachments))}</span>}
          </div>
          <span className="grow" />
          {(data.urgent || data.confidential) && (
            <span className="lt-marks">
              {data.confidential && <span className="lt-mark">{w('ltConfidential')}</span>}
              {data.urgent && <span className="lt-mark">{w('ltUrgent')}</span>}
            </span>
          )}
          {showQr && !draft && data.verify_code && <Qr text={verify} size={64} />}
        </div>

        {data.layout === 'title' ? (
          <>
            <div {...pp('subject', 'lt-title')}>{data.subject || '…'}</div>
            {ref && <div {...pp('ref', 'lt-ref')}>{ref}</div>}
          </>
        ) : (
          <>
            <div {...pp('to', 'lt-to')}><span className="muted">{w('ltTo')} /</span> <b>{data.recipient || '…'}</b></div>
            {ref && <div {...pp('ref', 'lt-ref')}>{ref}</div>}
            <div {...pp('subject', 'lt-subject')}>{w('ltSubj')} / <u>{data.subject || '…'}</u></div>
          </>
        )}

        <div {...pp('body', 'lt-body')} dangerouslySetInnerHTML={{ __html: data.body }} />
        {/* An administrative order ends without "With regards". */}
        {data.layout !== 'title' && <div className="lt-regards">{w('ltRegards')}</div>}

        <div {...pp('sign', `lt-sign ${data.copies_to.length ? '' : 'roomy'}`)}>
          <div className={`lt-sign-img ${draft || !data.signer ? 'empty' : ''}`}>
            {images && data.signer?.stamp_url && <img className="lt-stamp" src={data.signer.stamp_url} alt="" />}
            {images && data.signer?.signature_url && <img className="lt-signature" src={data.signer.signature_url} alt="" />}
            {draft && data.signer && <span className="lt-sign-hint">{w('ltSignAfterIssue')}</span>}
            {draft && !data.signer && <span className="lt-sign-hint bad"><b>{w('ltNoSigner')}</b>{w('ltNoSignerHint')}</span>}
          </div>
          <b>{signerName}</b>
          <span>{signerTitle}</span>
        </div>

        {data.copies_to.length > 0 && (
          <div {...pp('copies', 'lt-copies')}>
            <b>{w('ltCopiesTo')} /</b>
            <ul>{data.copies_to.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </div>
        )}

        <footer {...pp('foot', `lt-foot ${preprinted ? 'bare' : ''}`)}>
          {!draft && data.verify_code ? (
            <span>{w('ltCheckOnline')} · {w('ltVerifyCode')}: <b className="ltr">{data.verify_code}</b>{data.valid_until && <> · {w('ltValidUntil')}: <b className="ltr">{ymd(data.valid_until)}</b></>}</span>
          ) : <span />}
          {!preprinted && <span className="lt-foot-lines">{foot.map((l, i) => <span key={i}>{l}</span>)}</span>}
        </footer>

        {data.status === 'draft' && <div className="lt-watermark">{w('ltDraftStamp')}</div>}
        {data.status === 'cancelled' && <div className="lt-watermark red">{w('ltCancelledStamp')}</div>}
      </div>
    </div>
  );
}
