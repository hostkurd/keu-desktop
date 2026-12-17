import { useI18n } from '../../lib/i18n';

/**
 * Words for the bureau renewal call list (0.4.0 round C), Kurdish and English.
 * Kurdish is machine-written: have a native speaker check it.
 */
const WORDS = {
  rcTitle: ['لیستی پەیوەندیکردن', 'Call list'],
  rcTab: ['پەیوەندی تازەکردنەوە', 'Renewal calls'],
  rcSearch: ['گەڕان: ژمارە، نووسینگە، خاوەن یان تەلەفۆن', 'Search: number, bureau, owner or phone'],
  rcViews: ['پیشاندان', 'Show'],
  rcAll: ['هەمووی', 'Everyone'],
  rcToday: ['ئەمڕۆ پەیوەندی بکە', 'Call today'],
  rcNotCalled: ['هێشتا پەیوەندی نەکراوە', 'Not called yet'],
  rcPromised: ['بەڵێنی داوە', 'Promised to pay'],
  rcNoAnswer: ['وەڵامی نەداوەتەوە', 'No answer'],
  rcPartly: ['بەشێکی داوە', 'Paid in part'],
  rcYear: ['ساڵی تازەکردنەوە', 'Renewal year'],
  rcBranch: ['لق', 'Branch'],
  rcOwner: ['خاوەن', 'Owner'],
  rcPhone: ['تەلەفۆن', 'Phone'],
  rcOwnerPhone: ['تەلەفۆنی خاوەن', 'Owner phone'],
  rcBureauPhone: ['تەلەفۆنی نووسینگە', 'Bureau phone'],
  rcState: ['دۆخ', 'State'],
  rcNotRenewed: ['تازە نەکراوەتەوە', 'Not renewed'],
  rcLeft: ['ماوە', 'Left to pay'],
  rcCalls: ['پەیوەندی', 'Calls'],
  rcLastCall: ['دوایین پەیوەندی', 'Last call'],
  rcNextCall: ['پەیوەندیی داهاتوو', 'Next call'],
  rcNote: ['تێبینی', 'Note'],
  rcRecord: ['تۆمارکردنی پەیوەندی', 'Record call'],
  rcRecordShort: ['پەیوەندی', 'Call'],
  rcRenew: ['تازەکردنەوە', 'Renew'],
  rcBureau: ['نووسینگە', 'Bureau'],
  rcCopyPhone: ['لەبەرگرتنی تەلەفۆن', 'Copy phone'],
  rcCopied: ['تەلەفۆن لەبەرگیرا', 'Phone copied'],
  rcHistory: ['مێژووی پەیوەندییەکان', 'Call history'],
  rcNoCalls: ['هیچ پەیوەندییەک تۆمار نەکراوە', 'No calls recorded'],
  rcOverdue: ['دواکەوتووە', 'Overdue'],
  rcDialogTitle: ['تۆمارکردنی پەیوەندی', 'Record a call'],
  rcResult: ['ئەنجام', 'Result'],
  rcWhenAgain: ['کەی دووبارە پەیوەندی بکرێتەوە؟', 'When to call again?'],
  rcTomorrow: ['سبەی', 'Tomorrow'],
  rcIn3: ['٣ ڕۆژی تر', 'In 3 days'],
  rcInWeek: ['هەفتەیەکی تر', 'In a week'],
  rcNever: ['پێویست ناکات', 'No need'],
  rcSaved: ['پەیوەندییەکە تۆمار کرا', 'Call recorded'],
  rcNotePlaceholder: ['بۆ نموونە: دەڵێت هەفتەی داهاتوو دێت بۆ پارەدان', 'For example: says he will come to pay next week'],
  rcPhonesMissing: ['تەلەفۆن نییە', 'No phone'],
  rcCount: ['{n} نووسینگە', '{n} bureaus'],
  rcDueCount: ['{n} بۆ ئەمڕۆ', '{n} to call today'],
  rcOpenList: ['لیستی پەیوەندی', 'Call list'],
  rcSms: ['کورتەنامە (SMS)', 'SMS'],
  rcSmsHint: ['ناردنی کورتەنامە پێویستی بە دابینکەری SMS هەیە؛ هێشتا ڕێکنەخراوە.', 'Sending SMS needs an SMS provider; none is set up yet.'],
  // Call results
  answered: ['وەڵامی دایەوە', 'Answered'],
  no_answer: ['وەڵامی نەدایەوە', 'No answer'],
  promised: ['بەڵێنی پارەدان', 'Promised to pay'],
  refused: ['نایەوێت تازەی بکاتەوە', 'Will not renew'],
  wrong_number: ['ژمارە هەڵەیە', 'Wrong number'],
  closed: ['نووسینگە داخراوە', 'Bureau closed'],
} as const;

export type RcKey = keyof typeof WORDS;
export type CallResult = 'answered' | 'no_answer' | 'promised' | 'refused' | 'wrong_number' | 'closed';
export const RESULTS: CallResult[] = ['promised', 'answered', 'no_answer', 'wrong_number', 'refused', 'closed'];

export function useRcText() {
  const { lang } = useI18n();
  return (key: RcKey, vars?: Record<string, string | number>) => {
    let s: string = WORDS[key][lang === 'ku' ? 0 : 1];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  };
}

/** Iraqi mobile numbers as 0770 151 2441 (the old data often lost the leading 0). */
export function phoneText(p: string | null | undefined): string {
  if (!p) return '';
  let d = p.replace(/\D/g, '');
  if (d.startsWith('964')) d = '0' + d.slice(3);
  if (d.length === 10 && d.startsWith('7')) d = '0' + d;
  return d.length === 11 ? `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}` : p;
}
