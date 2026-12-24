/** What a report is made of: blocks that the page layout splits into A4 pages. */
export type Tone = 'ok' | 'bad' | 'mute' | 'warn';
export type CellObj = { v: string | number | null | undefined; ltr?: boolean; tone?: Tone; bold?: boolean; /** Small boxes instead of the text (years owed); `v` stays the text for Excel and find. */ chips?: { v: string; tone?: Tone }[] };
export type Cell = string | number | null | undefined | CellObj;
export type Column = {
  label: string;
  /** num: right-aligned digits; ltr: digits/codes kept left to right (KEU numbers, dates, phones, receipts). */
  kind?: 'text' | 'num' | 'ltr';
  width?: string;
  bold?: boolean;
};
export type Block =
  | { kind: 'kv'; items: [string, Cell][]; box?: boolean; photo?: string | null }
  | { kind: 'table'; title?: string; columns: Column[]; rows: Cell[][]; foot?: Cell[]; empty?: string; /** The bureau of each row, for the right-click menu. */ rowRefs?: number[] }
  | { kind: 'cards'; items: { label: string; value: string; tone?: Tone; ltr?: boolean }[] }
  /** A project's code, large, with its QR code and facts. */
  | { kind: 'project'; code: string; qr: string; items: [string, Cell][] }
  | { kind: 'heading'; text: string }
  | { kind: 'sign'; labels: string[] }
  | { kind: 'note'; text: string };
export type ReportDoc = {
  title: string;
  subtitle?: string;
  /** The page shape the report reads best in; the person can change it. */
  orientation?: 'portrait' | 'landscape';
  blocks: Block[];
  /** The bureaus of rowRefs, for the right-click menu. `owes`: the year a payment opens on. */
  bureaus?: { id: number; keu_id: number; name: string; status_id: number | null; owes?: number }[];
  /** File name without extension, for PDF and Excel. */
  fileName: string;
};

export const cellObj = (c: Cell): CellObj => (c !== null && typeof c === 'object' ? c : { v: c });
export const cellText = (c: Cell): string => {
  const v = cellObj(c).v;
  return v === null || v === undefined ? '' : String(v);
};
/** A value for Excel: numbers stay numbers. */
export const cellValue = (c: Cell, col?: Column): string | number | null => {
  const v = cellObj(c).v;
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  if (col?.kind === 'num') {
    const n = Number(String(v).replace(/[,\s]|IQD|USD|\$/g, ''));
    if (String(v).trim() !== '' && Number.isFinite(n)) return n;
  }
  return v;
};
