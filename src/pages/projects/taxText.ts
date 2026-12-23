import { useI18n } from '../../lib/i18n';

/**
 * Words of the bureau taxes, Kurdish and English side by side.
 * Kurdish is machine-written: have a native speaker check it.
 */
const WORDS = {
  design: ['باجی دیزاین', 'Design tax'], checking: ['باجی چێککردنی دیزاین', 'Design checking tax'], supervision: ['باجی سەرپەرشتی', 'Supervision tax'],
  sDesign: ['دیزاین', 'Design'], sChecking: ['چێککردن', 'Checking'], sSupervision: ['سەرپەرشتی', 'Supervision'],
  taxes: ['باجەکان', 'Taxes'], kind: ['جۆری باج', 'Tax type'], byKind: ['بەپێی باج', 'By tax'], byPayment: ['بەپێی پارەدان', 'By payment'], all: ['هەمووی', 'All'],
  added: ['ڕۆژی زیادکردن', 'Added on'], newRecord: ['تۆماری نوێ', 'New record'],
  // Calculation
  calculator: ['حیسابکەری باج', 'Tax calculator'], calculatorHint: ['باجێک هەڵبژێرە و ڕووبەر بنووسە', 'Choose a tax and type the area'], rbCalculator: ['حیسابکەر', 'Calculator'],
  area: ['ڕووبەری بینا بەپێی نەخشەی پەسەندکراو', 'Building area on the approved site plan'], areaShort: ['ڕووبەر', 'Area'], areaHint: ['باجەکە بەم ڕووبەرە حیساب دەکرێت', 'The tax is calculated from this area'], sqm: ['م²', 'm²'],
  how: ['چۆن حیساب کراوە', 'How it is calculated'], range: ['مەودای ڕووبەر (م²)', 'Area range (m²)'], inRange: ['ڕووبەر (م²)', 'Area (m²)'], per: ['نرخی م² (IQD)', 'Price per m² (IQD)'], amount: ['بڕ (IQD)', 'Amount (IQD)'],
  over: ['زیاتر لە', 'Over'], total: ['کۆی گشتی', 'Total'], price: ['نرخی گشتی', 'Total price'], due: ['باجی یەکێتی', 'KEU tax'], ofPrice: ['ی نرخی گشتی', 'of the total price'],
  paid: ['دراو', 'Paid'], left: ['ماوە', 'Remaining'],
  byHand: ['نووسینی باج بە دەست', 'Enter the tax by hand'], reason: ['هۆکار', 'Reason'],
  ownPrices: ['بەو نرخانە حیساب کراوە کە لە کاتی پاشەکەوتکردنی ئەم تۆمارەدا هەبوون.', 'Calculated with the prices from when this record was saved.'],
  // Same project at other bureaus
  same: ['هەمان پڕۆژە لای نووسینگەی تر', 'Same project at other bureaus'], sameHint: ['هەر یەکە تۆمار و پارەدانی خۆی هەیە.', 'Each one has its own record and payments.'], addSame: ['زیادکردن بۆ هەمان پڕۆژە', 'Add for the same project'],
  // Payment form
  newProject: ['پڕۆژەی نوێ', 'New project'],
  partAllowed: ['لە ڕووبەرەوە حیساب کراوە. دەکرێت بەشێکی بدرێت.', 'Calculated from the area. A part payment is allowed.'],
  unpaidFirst: ['ئەم نووسینگەیە پڕۆژەی هەیە کە ئەم باجەی ماوە. ئەگەر بۆ یەکێک لەوانەیە، لە لیستەکە هەڵیبژێرە.', 'This bureau has projects with this tax still to pay. If it is one of them, choose it from the list.'],
  tooMuch: ['لە باجی ماوە زیاترە', 'More than what is left of the tax'], ratesChanged: ['نرخەکان گۆڕاون. بڕە نوێیەکە بپشکنە و دووبارە پاشەکەوتی بکە.', 'The prices have changed. Check the new amount and save again.'],
  byArea: ['بەپێی ڕووبەر', 'By area'],
  // Tax rates (settings)
  rates: ['نرخی باجەکان', 'Tax rates'], rbRates: ['نرخەکان', 'Rates'], from: ['لە (م²)', 'From (m²)'], to: ['تا (م²)', 'To (m²)'], noLimit: ['بێ سنوور', 'No limit'],
  pct: ['ڕێژەی باجی یەکێتی لە نرخی گشتی', 'KEU tax, share of the total price'], share: ['نرخی چێککردن، ڕێژەیەک لە نرخی دیزاین', 'Checking price, share of the design price'],
  keeps: ['گۆڕینی نرخەکان کار لەو باجانە ناکات کە پاشەکەوت کراون.', 'Changing prices does not change taxes already saved.'], follows: ['نرخی چێککردن لە خشتەی دیزاینەوە دێت.', 'Checking prices follow the Design table.'],
  example: ['نموونە', 'Example'],
} satisfies Record<string, [string, string]>;

export type TaxWord = keyof typeof WORDS;
export function useTaxText() {
  const { lang } = useI18n();
  return (key: TaxWord) => WORDS[key][lang === 'en' ? 1 : 0];
}
export const SHORT = { design: 'sDesign', checking: 'sChecking', supervision: 'sSupervision' } as const;
