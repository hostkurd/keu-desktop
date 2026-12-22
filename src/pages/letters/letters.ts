import { useQuery } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import type { BureauRef, EngineerRef } from '../../lib/types';

/* ---- Records ------------------------------------------------------------ */

export type LetterStatus = 'draft' | 'issued' | 'delivered' | 'cancelled';
export type LetterOwner = 'engineer' | 'bureau' | 'other';
/** Khalat 2026-12-18: some letters (an administrative order) have only a title. */
export type LetterLayout = 'letter' | 'title';
export type LetterLang = 'ku' | 'en' | 'ar';

/** A row of the outgoing letters register. */
export type LetterRow = {
  id: number;
  /** "2026/0153"; null while a draft. */
  number: string | null;
  status: LetterStatus;
  owner_type: LetterOwner;
  engineer_id: number | null;
  engineer: (EngineerRef & { id: number }) | null;
  bureau_id: number | null;
  bureau: BureauRef | null;
  /** The engineer's or bureau's name, or the typed name for "someone else". */
  person_name: string;
  /** The office it is sent from; null = head office. */
  branch_id: number | null;
  urgent: boolean;
  confidential: boolean;
  template_id: number | null;
  template_name: string | null;
  /** The style chosen for this letter; null = its template's or the default. */
  style_id?: number | null;
  recipient_id: number | null;
  recipient: string;
  subject: string;
  /** letter = To + Subject lines; title = one centred title (in subject), no To line. */
  layout?: LetterLayout;
  language: LetterLang;
  /** The letter's date (issue date; the draft's date until then). */
  date: string;
  valid_until: string | null;
  issued_at: string | null;
  issued_by: string | null;
  delivered_at: string | null;
  delivered_to: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_by: string;
  verify_code: string | null;
  fee: string | null;
  fee_paid: boolean;
  receipt_no: string | null;
  /** The letter's PDF or its signed scan, in the owner's documents. */
  document_id: number | null;
  payment_id: number | null;
};

/** A whole letter: the row plus what is printed. */
export type Letter = LetterRow & {
  /** The style as it was when issued (null on drafts and older letters). */
  style?: LetterStyle | null;
  /** The letter text as HTML, already filled (issued letters keep it as issued). */
  body: string;
  copies_to: string[];
  signer_id: number | null;
  signer: Signer | null;
  /** The office's letterhead (copied onto the letter when it was issued). */
  head: LetterHead;
  /** An incoming letter this one answers. */
  ref_no: string | null;
  ref_date: string | null;
  attachments: number;
  /** Where the QR code points. */
  verify_url: string | null;
};

/** The lines of an office's letterhead. */
export type LetterHead = { line_ku: string; line_en: string; address_ku: string; address_en: string; phone: string; email: string; website: string };

/** The head office or a branch: its letterhead and who signs its letters. */
export type Office = LetterHead & {
  /** 'head' or the branch id. */
  key: string;
  branch_id: number | null;
  name_ku: string;
  name_en: string | null;
  manager: Signer | null;
  acting: Signer | null;
  /** The union's secretary (head office only). */
  secretary?: Signer | null;
  /** Letters it issued. */
  letters: number;
};

export type LetterTemplate = {
  id: number;
  name: string;
  name_en: string | null;
  /** A group name such as "Support letters" (null = no group). */
  category?: string | null;
  /** When to use it (shown when a template is picked for a new letter). */
  description?: string | null;
  applies_to: LetterOwner | 'any';
  language: LetterLang;
  subject: string;
  layout?: LetterLayout;
  /** HTML with {{field}} markers. */
  body: string;
  recipient_id: number | null;
  /** The style its letters get; null = the default style. */
  style_id?: number | null;
  valid_days: number | null;
  fee: string | null;
  active: boolean;
  used: number;
  sort_order?: number;
  /** Drafts written from it, the date of the last issued letter, the last change. */
  drafts?: number;
  last_used?: string | null;
  updated_at?: string | null;
};

export type Recipient = { id: number; name: string; name_en: string | null; address: string | null; active: boolean; used: number };

export type Signer = {
  id: number;
  name: string;
  title: string;
  name_en: string | null;
  title_en: string | null;
  branch_id: number | null;
  /** manager / acting of the office (branch_id; none = head office), the union's secretary, or other. */
  role?: 'manager' | 'acting' | 'secretary' | 'other';
  is_default: boolean;
  signature_url: string | null;
  stamp_url: string | null;
  /** Only in the setup list (?all=1). */
  active?: boolean;
};

export type NumberingSettings = {
  prefix: string; start_at: number; restart_yearly: boolean; last_issued: string | null; next: string; print_images: boolean; block_fees: boolean; require_approval: boolean;
  /** Head office letterhead. */
  head_ku: string; head_en: string; address_ku: string; address_en: string; phone: string; email: string; website: string;
  /** The letter footer (empty: the report footer). */
  footer_ku: string; footer_en: string;
  show_qr: boolean;
  /** Printed on paper that already has the letterhead: no header or footer, the text starts lower. */
  preprinted: boolean;
  top_space_mm: number;
};

/** Warnings before issuing (the server checks fees, renewals, duplicates, suspensions). */
export type LetterCheck =
  | { code: 'owes_fees'; years: number[]; amount: string }
  | { code: 'not_renewed'; year: number }
  | { code: 'same_letter'; date: string; number: string }
  | { code: 'suspended' }
  | { code: 'deceased' }
  | { code: 'renewal_partly'; year: number; remaining: string; currency: string };

/** The server's message for a failed save (the first field message), or the fallback. */
export function errorOf(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    const first = e.errors ? Object.values(e.errors).flat()[0] : null;
    return String(first ?? e.message);
  }
  return fallback;
}

/* ---- Fields that fill themselves --------------------------------------- */

export type FieldScope = 'engineer' | 'bureau' | 'letter';
export const FIELDS: { key: string; scope: FieldScope; ku: string; en: string }[] = [
  { key: 'engineer.name', scope: 'engineer', ku: 'ناوی ئەندازیار', en: 'Engineer name' },
  { key: 'engineer.keu', scope: 'engineer', ku: 'ژمارەی ئەندامێتی', en: 'KEU number' },
  { key: 'engineer.rank', scope: 'engineer', ku: 'پلە', en: 'Rank' },
  { key: 'engineer.field', scope: 'engineer', ku: 'بەش', en: 'Field' },
  { key: 'engineer.join_date', scope: 'engineer', ku: 'ڕێکەوتی ئەندامبوون', en: 'Join date' },
  { key: 'engineer.national_id', scope: 'engineer', ku: 'ژمارەی ناسنامە', en: 'ID number' },
  { key: 'engineer.branch', scope: 'engineer', ku: 'لق', en: 'Branch' },
  { key: 'engineer.university', scope: 'engineer', ku: 'زانکۆ', en: 'University' },
  { key: 'engineer.graduation_year', scope: 'engineer', ku: 'ساڵی دەرچوون', en: 'Graduation year' },
  { key: 'bureau.name', scope: 'bureau', ku: 'ناوی نووسینگە', en: 'Bureau name' },
  { key: 'bureau.keu', scope: 'bureau', ku: 'ژمارەی نووسینگە', en: 'Bureau number' },
  { key: 'bureau.type', scope: 'bureau', ku: 'جۆری نووسینگە', en: 'Bureau type' },
  { key: 'bureau.fields', scope: 'bureau', ku: 'بەشەکانی نووسینگە', en: 'Bureau fields' },
  { key: 'bureau.owner', scope: 'bureau', ku: 'خاوەنی نووسینگە', en: 'Bureau owner' },
  { key: 'bureau.renewed_year', scope: 'bureau', ku: 'ساڵی نوێکردنەوە', en: 'Renewed for year' },
  { key: 'letter.recipient', scope: 'letter', ku: 'لایەنی وەرگر', en: 'Recipient' },
  { key: 'letter.date', scope: 'letter', ku: 'بەرواری نووسراو', en: 'Letter date' },
  { key: 'letter.valid_until', scope: 'letter', ku: 'بەرکارە تا', en: 'Valid until' },
];

export const fieldLabel = (key: string, lang: 'ku' | 'en') => {
  const f = FIELDS.find((x) => x.key === key);
  return f ? (lang === 'ku' ? f.ku : f.en) : key;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Fills {{field}} markers with real values; a value that is missing stays visible as a red marker. */
export function fillTemplate(html: string, values: Record<string, string | null | undefined>, lang: 'ku' | 'en'): string {
  return html.replace(/\{\{([a-z_.]+)\}\}/g, (_, key: string) => {
    const v = values[key];
    return v ? esc(v) : `<span class="lt-missing">${esc(fieldLabel(key, lang))}</span>`;
  });
}

/** Template HTML for the template editor: markers shown as chips that can't be half-edited. */
export function markersToChips(html: string, lang: 'ku' | 'en'): string {
  return html.replace(/\{\{([a-z_.]+)\}\}/g, (_, key: string) => `<span class="lt-field" contenteditable="false" data-f="${key}">${esc(fieldLabel(key, lang))}</span>`);
}

export function chipsToMarkers(html: string): string {
  return html.replace(/<span class="lt-field"[^>]*data-f="([a-z_.]+)"[^>]*>.*?<\/span>/g, '{{$1}}');
}

/* ---- Loading ------------------------------------------------------------ */

export function useTemplates() {
  return useQuery({ queryKey: ['letter-templates'], queryFn: () => api.get<Single<LetterTemplate[]>>('/letter-templates').then((r) => r.data), staleTime: 60_000 });
}
export function useRecipients() {
  return useQuery({ queryKey: ['letter-recipients'], queryFn: () => api.get<Single<Recipient[]>>('/letter-recipients').then((r) => r.data), staleTime: 60_000 });
}
/** Active signers; `all` adds the switched-off ones (setup). */
export function useSigners(all = false) {
  return useQuery({ queryKey: ['letter-signers', all], queryFn: () => api.get<Single<Signer[]>>('/letter-signers', all ? { all: 1 } : undefined).then((r) => r.data), staleTime: 60_000 });
}
export function useOffices(opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: ['letter-offices'], enabled: opts.enabled ?? true, queryFn: () => api.get<Single<Office[]>>('/letter-offices').then((r) => r.data), staleTime: 60_000 });
}
/** The office a new letter is sent from: the user's branch, else the head office. */
export const officeKey = (branchId: number | null | undefined) => (branchId ? String(branchId) : 'head');
export function useNumbering() {
  return useQuery({ queryKey: ['letter-numbering'], queryFn: () => api.get<Single<NumberingSettings>>('/letter-settings').then((r) => r.data) });
}

/* ---- Letter styles: the page design (header, footer, page), not the text ---- */

/** The built-in page designs. A style is one of them with its own options. */
export type StyleDesign = 'classic' | 'band' | 'plain';

export type StyleOptions = {
  /** Main colour (lines, side band) and second colour (the small mark under the band). */
  color: string; color2: string;
  /** The logo (data URL); null = the union's logo. */
  logo: string | null;
  /** The faded logo in the middle of the page. */
  watermark: boolean;
  /** The four header lines on the start side. */
  org_ku: string; org_ar: string; dept_ku: string; org_en: string;
  /** Over the number and date; empty = the sending office's line. */
  corner: string; corner_en: string;
  /** The coloured band down the page edge and its text. */
  band: boolean; band_text: string;
  /** The contact line at the bottom; empty = the office's address, phone, e-mail and website. */
  footer: string;
  /** Text size: normal or large. */
  size: 'normal' | 'large';
  /** Fonts: the whole letter, then each part ('' = same as the whole letter; whole letter '' = the app font). */
  font_all: LetterFont; font_head: LetterFont; font_title: LetterFont; font_body: LetterFont; font_sign: LetterFont;
};

/** Fonts a letter style can use ('' = the app font, Vazirmatn). Files in src/assets/fonts. */
export type LetterFont = '' | 'vazirmatn' | 'hk-samik' | 'hk-sharif' | 'noto-naskh';
export const LETTER_FONTS: { key: Exclude<LetterFont, ''>; name: string; family: string; bold: boolean }[] = [
  { key: 'vazirmatn', name: 'Vazirmatn', family: "Vazirmatn, 'Segoe UI', Tahoma, sans-serif", bold: true },
  { key: 'hk-samik', name: 'HK Samik', family: "'KEU HK Samik', Vazirmatn, sans-serif", bold: false },
  { key: 'hk-sharif', name: 'HK Sharif', family: "'KEU HK Sharif', Vazirmatn, sans-serif", bold: true },
  { key: 'noto-naskh', name: 'Noto Naskh Arabic', family: "'KEU Noto Naskh', Vazirmatn, serif", bold: true },
];
export const fontFamily = (key: LetterFont | undefined) => LETTER_FONTS.find((f) => f.key === key)?.family ?? null;

export type LetterStyle = {
  id: number;
  name: string;
  name_en: string | null;
  design: StyleDesign;
  /** The style new letters get when their template names none. */
  is_default: boolean;
  /** The built-in Default style: it cannot be deleted or renamed. */
  system: boolean;
  active: boolean;
  options: StyleOptions;
  /** Templates and letters using it. */
  templates: number;
  letters: number;
};

export const STYLE_OPTIONS_DEFAULT: StyleOptions = {
  color: '#d33f31', color2: '#497149', logo: null, watermark: true,
  org_ku: 'یەکێتی ئەندازیارانی کوردستان', org_ar: 'اتحاد مهندسي كوردستان', dept_ku: '', org_en: 'Kurdistan Engineers Union',
  corner: '', corner_en: '', band: true, band_text: 'Kurdistan Engineers Union', footer: '', size: 'large',
  font_all: '', font_head: '', font_title: '', font_body: '', font_sign: '',
};

export function useStyles() {
  return useQuery({ queryKey: ['letter-styles'], queryFn: () => api.get<Single<LetterStyle[]>>('/letter-styles').then((r) => r.data), staleTime: 60_000 });
}

/** The style a letter is drawn with: its own, else its template's, else the default one. */
export function styleOf(styles: LetterStyle[] | undefined, id: number | null | undefined): LetterStyle | null {
  if (!styles?.length) return null;
  return styles.find((s) => s.id === id) ?? styles.find((s) => s.is_default) ?? styles.find((s) => s.system) ?? null;
}
