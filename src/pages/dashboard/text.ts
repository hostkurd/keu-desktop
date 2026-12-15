import type { Lang } from '../../lib/i18n';

/** The dashboard's own words (Kurdish, English). */
const T = {
  updated: ['نوێکرایەوە {time}', 'Updated {time}'],
  refresh: ['نوێکردنەوە', 'Refresh'],
  activeEngineers: ['ئەندازیارانی چالاک', 'Active engineers'],
  ofTotal: ['لە کۆی {n}', 'of {n} in total'],
  newEngineersYear: ['ئەندازیاری نوێی {year}', 'New engineers in {year}'],
  newBureausYear: ['نووسینگەی نوێی {year}', 'New bureaus in {year}'],
  lastYear: ['ساڵی ڕابردوو {n}', 'last year {n}'],
  thisMonthN: ['{n} ئەم مانگە', '{n} this month'],
  inBureaus: ['ئەندازیار لە نووسینگەکاندا', 'Engineers in bureaus'],
  ofActive: ['{p}%ی ئەندازیارە چالاکەکان', '{p}% of active engineers'],
  activeBureaus: ['نووسینگە چالاکەکان', 'Active bureaus'],
  projects: ['پرۆژەکانی سەرپەرشتی', 'Supervision projects'],
  newThisYear: ['{n} نوێ ئەمساڵ', '{n} new this year'],
  engineers: ['ئەندازیاران', 'Engineers'],
  bureaus: ['نووسینگەکان', 'Bureaus'],
  newRegs: ['تۆماری نوێ لە ١٢ مانگی ڕابردوودا', 'New registrations, last 12 months'],
  byRank: ['ئەندازیاران بە پێی پلە', 'Engineers by rank'],
  byField: ['ئەندازیاران بە پێی بوار', 'Engineers by field'],
  workGender: ['جۆری کار و ڕەگەز', 'Work type and gender'],
  byAge: ['ئەندازیاران بە پێی تەمەن', 'Engineers by age'],
  bureauTypes: ['نووسینگەکان بە پێی جۆر', 'Bureaus by type'],
  bureauStatus: ['نووسینگەکان بە پێی دۆخ', 'Bureaus by status'],
  bureauFields: ['نووسینگەکان بە پێی ژمارەی بوار', 'Bureaus by number of fields'],
  bureauBranch: ['نووسینگەکان بە پێی لق', 'Bureaus by branch'],
  fieldsN: ['{n} بوار', '{n} fields'],
  oneField: ['1 بوار', '1 field'],
  other: ['ئەوانی تر', 'Other'],
  male: ['نێر', 'Male'],
  female: ['مێ', 'Female'],
  notSet: ['دیاری نەکراوە', 'Not set'],
  active: ['{n} چالاک', '{n} active'],
  total: ['کۆی گشتی', 'Total'],
  years: ['{a}–{b} ساڵ', '{a}–{b} years'],
  under: ['کەمتر لە {n}', 'Under {n}'],
  over: ['{n} و زیاتر', '{n} and over'],
  attention: ['پێویستی بە کار هەیە', 'Needs attention'],
  allClear: ['هەموو شتێک ڕێکە، هیچ کارێک چاوەڕێ نییە.', 'All clear, nothing is waiting.'],
  ownersNotLinked: ['نووسینگە خاوەنەکەیان بە ئەندازیارێکەوە نەبەستراوە', 'bureaus have no linked owner'],
  unpaidSubs: ['نووسینگە بەشداری {year}یان نەداوە', 'bureaus have not paid for {year}'],
  subsNotOpened: ['بەشداری ساڵانەی {year} هێشتا نەکراوەتەوە', '{year} yearly subscriptions are not opened yet'],
  owingFees: ['ئەندازیار ئابوونەی ساڵانەیان ماوە', 'engineers owe yearly fees'],
  missingHead: ['نووسینگەی ڕاوێژکاری سەرۆکی پسپۆڕییان نییە', 'consultant bureaus are missing a Head of Department'],
  noRank: ['ئەندازیار پلەیان بۆ دیاری نەکراوە', 'engineers have no rank set'],
  pcsWaiting: ['کۆمپیوتەر چاوەڕێی ڕەزامەندین', 'computers are waiting for approval'],
  licenseSoon: ['مۆڵەتی بەرنامەکە دوای {n} ڕۆژ بەسەردەچێت', 'The software license expires in {n} days'],
  open: ['کردنەوە', 'Open'],
  activity: ['دوایین چالاکییەکان', 'Recent activity'],
  seeAll: ['هەمووی', 'See all'],
  noActivity: ['هیچ چالاکییەک نییە.', 'No activity yet.'],
  noData: ['هیچ زانیارییەک نییە.', 'No data yet.'],
} as const;

export type DashKey = keyof typeof T;

export function dashText(lang: Lang) {
  return (k: DashKey, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce<string>((s, [key, v]) => s.replace(`{${key}}`, String(v)), T[k][lang === 'ku' ? 0 : 1]);
}

/** Activity in words: what was done, to what. Sign-ins and system lines are not shown. */
const VERBS: Record<string, [string, string]> = {
  create: ['زیادی کرد', 'added'],
  update: ['دەستکاری کرد', 'edited'],
  delete: ['سڕییەوە', 'deleted'],
  void: ['هەڵیوەشاندەوە', 'voided'],
  link: ['بەستییەوە', 'linked'],
  renew: ['نوێی کردەوە', 'renewed'],
  block: ['ڕایگرت', 'blocked'],
  unblock: ['چالاکی کردەوە', 'unblocked'],
  approve: ['ڕەزامەندی دا', 'approved'],
  promote: ['بەرزی کردەوە', 'promoted'],
  license: ['مۆڵەتی گۆڕی', 'changed the license'],
};
const NOUNS: Record<string, [string, string]> = {
  engineers: ['ئەندازیار', 'engineer'],
  bureaus: ['نووسینگە', 'bureau'],
  bureau_members: ['ئەندامی نووسینگە', 'bureau member'],
  bureau_subscriptions: ['بەشداری نووسینگە', 'bureau subscription'],
  projects: ['پرۆژە', 'project'],
  payments: ['پارەدان', 'payment'],
  documents: ['بەڵگەنامە', 'document'],
  users: ['بەکارهێنەر', 'user'],
  roles: ['ڕۆڵ', 'role'],
  license_devices: ['کۆمپیوتەر', 'computer'],
  settings: ['ڕێکخستنەکان', 'settings'],
  bureau_fields: ['بواری نووسینگە', 'bureau field'],
};
export const QUIET_ACTIONS = new Set(['login', 'logout', 'activate', 'request']);

export function activityWords(lang: Lang, action: string, subject: string | null): { verb: string; noun: string } {
  const i = lang === 'ku' ? 0 : 1;
  return { verb: VERBS[action]?.[i] ?? action, noun: (subject && NOUNS[subject]?.[i]) ?? subject ?? '' };
}
