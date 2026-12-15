import type { Lang } from '../../lib/i18n';

/** The dashboard's own words (Kurdish, English). */
const T = {
  updated: ['نوێکرایەوە {time}', 'Updated {time}'],
  refresh: ['نوێکردنەوە', 'Refresh'],
  activeEngineers: ['ئەندازیارانی چالاک', 'Active engineers'],
  ofTotal: ['لە کۆی {n}', 'of {n} in total'],
  newMembers: ['ئەندامی نوێی ئەم مانگە', 'New members this month'],
  activeBureaus: ['نووسینگە چالاکەکان', 'Active bureaus'],
  projects: ['پرۆژەکانی سەرپەرشتی', 'Supervision projects'],
  newThisMonth: ['{n} نوێ ئەم مانگە', '{n} new this month'],
  incomeMonth: ['داهاتی ئەم مانگە', 'Income this month'],
  owing: ['ئەندازیارانی قەرزار', 'Engineers owing fees'],
  owed: ['{amount} ماوە', '{amount} owed'],
  vsLast: ['بە بەراورد بە مانگی ڕابردوو', 'vs last month'],
  lastMonth: ['مانگی ڕابردوو {n}', 'last month {n}'],
  income12: ['داهات لە ١٢ مانگی ڕابردوودا', 'Income, last 12 months'],
  thisYear: ['ئەمساڵ', 'This year'],
  byType: ['ئەم مانگە بە پێی جۆر', 'This month by type'],
  total: ['کۆی گشتی', 'Total'],
  noIncome: ['ئەم مانگە هیچ داهاتێک نییە', 'No income this month yet'],
  apart: ['دینار و دۆلار جیا دەژمێردرێن.', 'IQD and USD are counted apart.'],
  attention: ['پێویستی بە کار هەیە', 'Needs attention'],
  allClear: ['هەموو شتێک ڕێکە، هیچ کارێک چاوەڕێ نییە.', 'All clear, nothing is waiting.'],
  ownersNotLinked: ['نووسینگە خاوەنەکەیان بە ئەندازیارێکەوە نەبەستراوە', 'bureaus have no linked owner'],
  unpaidSubs: ['نووسینگە بەشداری {year}یان نەداوە', 'bureaus have not paid for {year}'],
  subsNotOpened: ['بەشداری ساڵانەی {year} هێشتا نەکراوەتەوە', '{year} yearly subscriptions are not opened yet'],
  owingFees: ['ئەندازیار ئابوونەی ساڵانەیان ماوە', 'engineers owe yearly fees'],
  missingHead: ['نووسینگەی ڕاوێژکاری سەرۆکی پسپۆڕییان نییە', 'consultant bureaus are missing a Head of Department'],
  pcsWaiting: ['کۆمپیوتەر چاوەڕێی ڕەزامەندین', 'computers are waiting for approval'],
  licenseSoon: ['مۆڵەتی بەرنامەکە دوای {n} ڕۆژ بەسەردەچێت', 'The software license expires in {n} days'],
  open: ['کردنەوە', 'Open'],
  todayPayments: ['پارەدانەکانی ئەمڕۆ', "Today's payments"],
  receipt: ['وەسڵ', 'Receipt'],
  payer: ['پارەدەر', 'Payer'],
  type: ['جۆر', 'Type'],
  amount: ['بڕ', 'Amount'],
  time: ['کات', 'Time'],
  todayTotal: ['کۆی ئەمڕۆ', 'Today'],
  payments: ['{n} پارەدان', '{n} payments'],
  noPaymentsToday: ['ئەمڕۆ هێشتا هیچ پارەدانێک تۆمار نەکراوە.', 'No payments recorded today yet.'],
  allPayments: ['هەموو پارەدانەکان', 'All payments'],
  activity: ['دوایین چالاکییەکان', 'Recent activity'],
  seeAll: ['هەمووی', 'See all'],
  noActivity: ['هیچ چالاکییەک نییە.', 'No activity yet.'],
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
};
export const QUIET_ACTIONS = new Set(['login', 'logout', 'activate', 'request']);

export function activityWords(lang: Lang, action: string, subject: string): { verb: string; noun: string } {
  const i = lang === 'ku' ? 0 : 1;
  return { verb: VERBS[action]?.[i] ?? action, noun: NOUNS[subject]?.[i] ?? subject };
}
