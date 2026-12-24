import { useI18n } from '../../lib/i18n';

/** Words of the Edit payment window: [Kurdish, English]. */
const WORDS = {
  edit: ['دەستکاری', 'Edit'],
  editDots: ['دەستکاری پارەدان…', 'Edit payment…'],
  title: ['دەستکاریکردنی پارەدان', 'Edit payment'],
  sub: ['بۆ ڕاستکردنەوەی هەڵە. هەموو گۆڕانکارییەک لەگەڵ هۆکارەکەی تۆمار دەکرێت.', 'For correcting a mistake. Every change is recorded with its reason.'],
  years: ['ساڵەکان', 'Years'],
  now: ['ئێستا', 'Now'],
  after: ['دوای ڕاستکردنەوە', 'After the correction'],
  thisReceipt: ['ئەم وەسڵە', 'This receipt'],
  oldReceipt: ['وەسڵی کۆن', 'Old receipt'],
  exempt: ['لێخۆشبوو', 'Exempt'],
  notPaid: ['نەدراوە', 'Not paid'],
  otherReceipt: ['وەسڵی تر', 'Another receipt'],
  covered: ['دراوە، تۆمار نەکراوە', 'Paid, not recorded'],
  gap: ['ساڵانی {from} تا {to} قەرز نین، چونکە ساڵی {year} بە وەسڵی کۆن دراوە. ئەگەر ساڵی {year} بگۆڕیت، ئەم {n} ساڵەش دەبن بە قەرز.',
    'Years {from} to {to} are not owed only because {year} was paid on an old receipt. If you change {year}, these {n} years become owed too.'],
  gapFix: ['ئەوانیش لێخۆشبوو بکە', 'Make them exempt too'],
  atLeastOne: ['دەبێت لانیکەم یەک ساڵ لەسەر ئەم وەسڵە بمێنێتەوە. ئەگەر هەموو پارەدانەکە هەڵەیە، هەڵیبوەشێنەوە.', 'At least one year must stay on this receipt. If the whole payment is wrong, void it.'],
  changed: ['کەسێکی تر ئەم پارەدانەی گۆڕیوە. دایبخە و دووبارە بیکەرەوە.', 'Somebody changed this payment meanwhile. Close it and open it again.'],
  receipt: ['وەسڵ', 'Receipt'],
  why: ['هۆکاری ڕاستکردنەوە', 'Reason for the correction'],
  whyPh: ['بۆ نموونە: ساڵەکانی ٢٠١٩ تا ٢٠٢١ بە هەڵە وەک دراو تۆمار کرابوون', 'For example: 2019 to 2021 were recorded as paid by mistake'],
  changes: ['گۆڕانکارییەکان', 'Changes'],
  none: ['هێشتا هیچ نەگۆڕاوە', 'Nothing changed yet'],
  before: ['پێشتر', 'Before'],
  newAmount: ['بڕی نوێ', 'New amount'],
  amount: ['بڕ', 'Amount'],
  owedAfter: ['قەرزی ماوە', 'Owed after this'],
  confirm: ['لەسەر وەسڵە کاغەزەکە نووسراوە {amount}', 'The paper receipt says {amount}'],
  amountNote: ['بڕی پارەکە و کۆی ڕۆژی {day} دەگۆڕێن. تەنها ئەگەر پارەی وەرگیراو ئەمەندە بووە پاشەکەوتی بکە.', 'The amount and the totals of {day} change. Save only if this is the money that was really received.'],
  save: ['پاشەکەوتکردنی ڕاستکردنەوە', 'Save correction'],
  saved: ['پارەدانەکە ڕاستکرایەوە', 'The payment was corrected'],
  corrected: ['ڕاستکراوەتەوە', 'Corrected'],
  correctedBy: ['ڕاستیکردەوە', 'Corrected by'],
  oldAmount: ['بڕی پێشوو', 'Old amount'],
} as const;

export type EditWord = keyof typeof WORDS;
export function useEditText() {
  const { lang } = useI18n();
  return (key: EditWord, fill: Record<string, string | number> = {}) =>
    Object.entries(fill).reduce<string>((text, [k, v]) => text.split(`{${k}}`).join(String(v)), WORDS[key][lang === 'en' ? 1 : 0]);
}
