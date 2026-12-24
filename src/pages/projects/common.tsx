import { useI18n } from '../../lib/i18n';
import type { TaxKind } from '../../lib/areaTax';
import type { BureauRef, ProjectWork } from '../../lib/types';
import { Chip } from '../../ui/controls';
import type { IconName } from '../../ui/Icon';

/** Small pieces of the Projects screens: the code, a bureau, the payment state of a work. */

export const WORK_ICON: Record<TaxKind, IconName> = { design: 'edit', checking: 'check', supervision: 'eye' };

export const digits = (v: string) => v.replace(/[^\d.]/g, '');
export const num = (v: string | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)));

export const Code = ({ c, big }: { c: string; big?: boolean }) => <span className={`p-code ltr ${big ? 'big' : ''}`}>{c}</span>;
export const BureauName = ({ b }: { b: BureauRef }) => <span className="p-bur"><span className="ltr muted">{b.keu_id}</span> · {b.name}</span>;

type Tax = Pick<ProjectWork, 'tax' | 'paid' | 'remaining' | 'currency'>;
export type PayState = 'none' | 'paid' | 'partly' | 'unpaid';
export function payState(w: Tax): PayState {
  if (w.tax === null || Number(w.tax) === 0) return 'none';
  if (Number(w.remaining) <= 0) return 'paid';
  return Number(w.paid) > 0 ? 'partly' : 'unpaid';
}

export const PayDot = ({ w }: { w: Tax }) => <span className={`p-dot ${{ none: 'none', paid: 'ok', partly: 'part', unpaid: 'no' }[payState(w)]}`} />;

/** The payment state of a work, as a chip. */
export function PayChip({ w }: { w: Tax }) {
  const { t, number } = useI18n();
  const state = payState(w);
  if (state === 'none') return <Chip tone="mute">{t('noTax')}</Chip>;
  if (state === 'paid') return <Chip tone="ok">{t('taxPaid')}</Chip>;
  if (state === 'partly') return <Chip tone="warn" title={`${t('remaining')}: ${number(Number(w.remaining))} ${w.currency}`}>{t('taxPartly')}</Chip>;
  return <Chip tone="bad">{t('taxUnpaid')}</Chip>;
}

/** An amount with its currency, always left to right. */
export function Money({ v, c }: { v: string | number | null; c: string }) {
  const { number } = useI18n();
  return <span className="ltr">{v === null ? '—' : `${number(Number(v))} ${c}`}</span>;
}
