import qrcode from 'qrcode-generator';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Single } from '../../lib/api';
import { saveBinary } from '../../lib/files';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Engineer } from '../../lib/types';
import { Button, Checkbox, SelectField, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { pdfOf, printPages } from '../reports/output';
import type { EngineerFeesData } from '../fees/feesApi';
import { profileWord, useProfileText } from './profileText';

/* ---- Opening the card dialog from anywhere ------------------------------- */

const Ctx = createContext<(ids: number[]) => void>(() => {});
/** `useCardDialog()([id])` prints one engineer's card; several ids print an A4 sheet. */
export const useCardDialog = () => useContext(Ctx);

export function CardDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ ids: number[]; n: number } | null>(null);
  const show = useCallback((ids: number[]) => setOpen((o) => ({ ids, n: (o?.n ?? 0) + 1 })), []);
  return <Ctx.Provider value={show}>{children}{open && <CardDialog key={open.n} ids={open.ids} onClose={() => setOpen(null)} />}</Ctx.Provider>;
}

/* ---- One card --------------------------------------------------------------- */

export type CardData = {
  id: number;
  keu_id: number;
  name: string;
  name_en: string | null;
  rank: string; rank_en: string;
  field: string; field_en: string;
  branch: string; branch_en: string;
  photo: string | null;
  valid_until: number;
  /** Where the QR code points: the public check page. */
  verify_url: string;
  issued: string;
};

function Qr({ text, size }: { text: string; size: number }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: size / qr.getModuleCount(), margin: 0, scalable: true });
  }, [text, size]);
  return <span className="mc-qr" dangerouslySetInnerHTML={{ __html: svg }} />;
}

const w = (k: Parameters<typeof profileWord>[0]) => <><b dir="rtl">{profileWord(k, 'ku')}</b><i dir="ltr">{profileWord(k, 'en')}</i></>;

/** Front of an ID-1 card (85.6 x 54 mm), Kurdish and English. */
export function CardFront({ c }: { c: CardData }) {
  return (
    <div className="mc-card mc-front">
      <header className="mc-head">
        <img src="/logo.svg" alt="" />
        <div className="col"><b dir="rtl">{profileWord('pfUnion', 'ku')}</b><span dir="ltr">{profileWord('pfUnion', 'en')}</span></div>
        <span className="mc-tag">{w('pfMemberCard')}</span>
      </header>
      <div className="mc-body">
        <div className="mc-photo">{c.photo ? <img src={c.photo} alt="" /> : <Icon name="portrait" size={30} />}</div>
        <div className="mc-info">
          <b className="mc-name" dir="rtl">{c.name}</b>
          <span className="mc-name-en" dir="ltr">{c.name_en || ' '}</span>
          <dl>
            <dt>{w('pfKeuNo')}</dt><dd className="mc-no">{c.keu_id}</dd>
            <dt>{w('pfRank')}</dt><dd><span dir="rtl">{c.rank}</span>{c.rank_en && <small dir="ltr">{c.rank_en}</small>}</dd>
            <dt>{w('pfField')}</dt><dd><span dir="rtl">{c.field}</span>{c.field_en && <small dir="ltr">{c.field_en}</small>}</dd>
          </dl>
        </div>
      </div>
      <footer className="mc-foot">
        <span>{w('pfBranch')} <b>{c.branch}</b></span>
        <span className="mc-valid">{w('pfValidUntil')} <b>{c.valid_until}</b></span>
      </footer>
    </div>
  );
}

/** Back of the card: QR check, return note, issue date and signature line. */
export function CardBack({ c }: { c: CardData }) {
  return (
    <div className="mc-card mc-back">
      <div className="mc-back-top">
        <div className="col" style={{ gap: 5, flex: 1 }}>
          <p dir="rtl">{profileWord('pfCardBackNote', 'ku')}</p>
          <p dir="ltr">{profileWord('pfCardBackNote', 'en')}</p>
        </div>
        <div className="mc-qrbox">{c.verify_url ? <Qr text={c.verify_url} size={74} /> : <span className="mc-qr" />}<span>{c.keu_id}</span></div>
      </div>
      <div className="mc-back-foot">
        <span>{w('pfIssued')} <b dir="ltr">{c.issued}</b></span>
        <span className="mc-sign">—————————</span>
        <span className="mc-check">{w('pfCardCheck')}</span>
      </div>
    </div>
  );
}

/* ---- Data -------------------------------------------------------------------- */

type CardCode = { engineer_id: number; card_code: string; verify_url: string };

function useCards(ids: number[], validOverride: number | null): { cards: CardData[]; loading: boolean; owes: number; denied: boolean } {
  const lookups = useLookups();
  // The QR code's check address: a random code per engineer, made once by the server.
  const codes = useQuery({
    queryKey: ['engineer-card-codes', ids.join(',')],
    queryFn: () => api.post<Single<CardCode[]>>('/engineers/cards/codes', { ids }).then((r) => r.data),
    staleTime: Infinity, retry: false,
  });
  const urlOf = new Map((codes.data ?? []).map((c) => [c.engineer_id, c.verify_url]));
  const engineers = useQueries({ queries: ids.map((id) => ({ queryKey: ['engineer', id], queryFn: () => api.get<Single<Engineer>>(`/engineers/${id}`).then((r) => r.data) })) });
  const fees = useQueries({ queries: ids.map((id) => ({ queryKey: ['engineer', id, 'fees'], queryFn: () => api.get<Single<EngineerFeesData>>(`/engineers/${id}/fees`).then((r) => r.data) })) });
  const name = (type: Parameters<typeof lookups.list>[0], id: number | null | undefined, en: boolean) => {
    const e = lookups.list(type).find((x) => x.id === id);
    return e ? (en ? e.name_en ?? '' : e.name_ku) : '';
  };
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
  const cards: CardData[] = [];
  let owes = 0;
  engineers.forEach((q, i) => {
    const e = q.data;
    if (!e) return;
    const f = fees[i].data;
    const paid = f?.years.filter((y) => y.state === 'paid' || y.state === 'old' || y.state === 'exempt' || y.state === 'unrecorded').map((y) => y.year) ?? [];
    if ((f?.unpaid_years.length ?? 0) > 0) owes++;
    cards.push({
      id: e.id, keu_id: e.keu_id, name: e.full_name, name_en: e.name_en ?? null,
      rank: name('engineer-ranks', e.rank_id, false), rank_en: name('engineer-ranks', e.rank_id, true),
      field: name('fields', e.field_id, false), field_en: name('fields', e.field_id, true),
      branch: name('branches', e.branch_id, false), branch_en: name('branches', e.branch_id, true),
      photo: e.photo_url ?? null,
      valid_until: validOverride ?? (paid.length ? Math.max(...paid) : new Date().getFullYear()),
      verify_url: urlOf.get(e.id) ?? '',
      issued: today,
    });
  });
  const denied = codes.error instanceof ApiError && codes.error.status === 403;
  return { cards, loading: engineers.some((q) => q.isLoading) || fees.some((q) => q.isLoading) || codes.isLoading, owes, denied };
}

/* ---- The dialog --------------------------------------------------------------- */

type Layout = 'pvc' | 'a4';
const PER_SHEET = 10;

const PRINT_CSS = {
  pvc: '@page { size: 85.6mm 54mm; margin: 0; } .mc-print .mc-card { break-after: page; box-shadow: none !important; border-radius: 0 !important; } .mc-print { display: block !important; }',
  a4: '@page { size: A4 portrait; margin: 0; } .mc-sheet { box-shadow: none !important; margin: 0 !important; break-after: page; } .mc-print { display: block !important; }',
};

function CardDialog({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const p = useProfileText();
  const { t, number } = useI18n();
  const toast = useToast();
  const thisYear = new Date().getFullYear();
  const [valid, setValid] = useState('');
  const [layout, setLayout] = useState<Layout>(ids.length > 1 ? 'a4' : 'pvc');
  const [both, setBoth] = useState(true);
  const [marks, setMarks] = useState(true);
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);
  const { cards, loading, owes, denied } = useCards(ids, valid ? Number(valid) : null);
  const qc = useQueryClient();
  const ready = !loading && !denied && cards.length > 0 && cards.every((c) => c.verify_url);

  // Every print or PDF is recorded with its valid-until year: the check page shows the newest.
  const record = async () => {
    const byYear = new Map<number, number[]>();
    cards.forEach((c) => byYear.set(c.valid_until, [...(byYear.get(c.valid_until) ?? []), c.id]));
    for (const [year, list] of byYear) await api.post('/engineers/cards', { ids: list, valid_until: year, layout });
    cards.forEach((c) => void qc.invalidateQueries({ queryKey: ['engineer', c.id], exact: true }));
  };
  const holder = useRef<HTMLDivElement>(null);
  const noPhoto = cards.filter((c) => !c.photo).length;
  const noEn = cards.filter((c) => !c.name_en).length;

  // Sheets of 10: fronts, then (both sides) the backs in mirrored columns for two-sided printing.
  const sheets: { side: 'front' | 'back'; cards: CardData[] }[] = [];
  for (let i = 0; i < cards.length; i += PER_SHEET) {
    const part = cards.slice(i, i + PER_SHEET);
    sheets.push({ side: 'front', cards: part });
    if (both) sheets.push({ side: 'back', cards: part });
  }

  const print = async () => {
    if (!holder.current) return;
    setBusy('print');
    try {
      await record();
      await printPages(holder.current, { orientation: 'portrait', margins: 'normal' }, PRINT_CSS[layout]);
    } catch (e) { toast(e instanceof ApiError ? e.message : t('error'), 'bad'); } finally { setBusy(null); }
  };
  const pdf = async () => {
    if (!holder.current) return;
    setBusy('pdf');
    try {
      const bytes = await pdfOf(holder.current, undefined, layout === 'a4' ? '.mc-sheet' : '.mc-card', p('pfCardTitle'));
      await record();
      await saveBinary(`${cards.length === 1 ? `card-${cards[0].keu_id}` : 'membership-cards'}.pdf`, 'PDF', 'pdf', bytes);
    } catch { toast(t('error'), 'bad'); } finally { setBusy(null); }
  };

  const one = cards[0];
  return (
    <Dialog icon="idcard" title={ids.length > 1 ? p('pfCardsTitle', { n: number(ids.length) }) : p('pfCardTitle')} subtitle={ids.length === 1 ? one?.name : undefined} width={1080} closeOnOverlay={false} onClose={onClose}
      footer={<>
        <span className="grow" />
        <Button onClick={onClose}>{t('close')}</Button>
        <Button icon="pdf" busy={busy === 'pdf'} disabled={!ready} onClick={() => void pdf()}>PDF</Button>
        <Button variant="primary" icon="print" busy={busy === 'print'} disabled={!ready} onClick={() => void print()}>{p('pfPrint')}</Button>
      </>}>
      <div className="mc-dialog">
        <div className="mc-options">
          <SelectField label={p('pfLayout')} value={layout} onValue={(v) => setLayout(v as Layout)} options={[{ value: 'pvc', label: p('pfOneCard') }, { value: 'a4', label: p('pfA4Sheet') }]} />
          <SelectField label={p('pfValidUntil')} value={valid} onValue={setValid}
            options={[{ value: '', label: p('pfValidHint') }, ...[thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => ({ value: String(y), label: String(y) }))]} />
          <Checkbox label={p('pfBothSides')} checked={both} onValue={setBoth} />
          {layout === 'a4' && <Checkbox label={p('pfCutMarks')} checked={marks} onValue={setMarks} />}
          {denied && <div className="lt-warn bad" style={{ marginTop: 6 }}><div className="row" style={{ gap: 8 }}><Icon name="alert" size={15} />{p('pfCardNoAccess')}</div></div>}
          {(noPhoto > 0 || noEn > 0 || owes > 0) && (
            <div className="lt-warn" style={{ marginTop: 6 }}>
              {noPhoto > 0 && <div className="row" style={{ gap: 8 }}><Icon name="alert" size={15} />{p('pfWarnNoPhoto', { n: number(noPhoto) })}</div>}
              {noEn > 0 && <div className="row" style={{ gap: 8 }}><Icon name="alert" size={15} />{p('pfWarnNoEn', { n: number(noEn) })}</div>}
              {owes > 0 && <div className="row" style={{ gap: 8 }}><Icon name="alert" size={15} />{p('pfWarnOwes', { n: number(owes) })}</div>}
            </div>
          )}
        </div>
        <div className="mc-preview">
          {loading ? <div className="empty"><Spinner /></div> : layout === 'pvc' ? (
            <div className="mc-pvc">
              {(ids.length === 1 ? cards : cards.slice(0, 3)).map((c) => (
                <div key={c.id} className="col" style={{ gap: 14, alignItems: 'center' }}>
                  <div className="col" style={{ gap: 6, alignItems: 'center' }}><span className="muted small">{p('pfFront')}</span><div className="mc-zoom"><CardFront c={c} /></div></div>
                  {both && <div className="col" style={{ gap: 6, alignItems: 'center' }}><span className="muted small">{p('pfBack')}</span><div className="mc-zoom"><CardBack c={c} /></div></div>}
                </div>
              ))}
            </div>
          ) : (
            <div className="mc-sheets">
              {sheets.slice(0, 2).map((s, i) => (
                <div key={i} className="col" style={{ gap: 6, alignItems: 'center' }}>
                  <span className="muted small">{p('pfPage', { n: i + 1, of: sheets.length })} · {s.side === 'front' ? p('pfFront') : p('pfBack')}</span>
                  <div className="mc-sheet-zoom"><Sheet side={s.side} cards={s.cards} marks={marks} /></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {/* Full size, off screen: what is printed or saved as PDF. */}
      <div ref={holder} className="mc-print" aria-hidden>
        {layout === 'pvc'
          ? cards.map((c) => <div key={c.id}><CardFront c={c} />{both && <CardBack c={c} />}</div>)
          : sheets.map((s, i) => <Sheet key={i} side={s.side} cards={s.cards} marks={marks} />)}
      </div>
    </Dialog>
  );
}

/** An A4 page with 10 cards (2 x 5). Backs are mirrored left-right so they line up when printed on both sides. */
function Sheet({ side, cards, marks }: { side: 'front' | 'back'; cards: CardData[]; marks: boolean }) {
  const cells: (CardData | null)[] = Array.from({ length: PER_SHEET }, (_, i) => cards[i] ?? null);
  const ordered = side === 'back' ? cells.map((_, i) => cells[i % 2 === 0 ? i + 1 : i - 1]) : cells;
  return (
    <div className={`mc-sheet ${marks ? 'marks' : ''}`} dir="ltr">
      {ordered.map((c, i) => <div key={i} className="mc-cell">{c && (side === 'front' ? <CardFront c={c} /> : <CardBack c={c} />)}</div>)}
    </div>
  );
}
