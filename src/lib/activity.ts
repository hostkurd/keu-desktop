import type { Lang } from './i18n';

const ACTIONS: Record<string, [string, string]> = {
  create: ['زیادی کرد', 'added'],
  update: ['گۆڕانکاری کرد لە', 'changed'],
  delete: ['سڕییەوە', 'deleted'],
  void: ['هەڵیوەشاندەوە', 'voided'],
  correct: ['ڕاستیکردەوە', 'corrected'],
  link: ['بەستییەوە', 'linked'],
  renew: ['نوێی کردەوە', 'renewed'],
  status: ['دۆخی گۆڕی لە', 'changed the status of'],
  print: ['چاپی کرد', 'printed'],
  register: ['وەک ئەندام تۆماری کرد', 'registered as a member'],
  reject: ['پەسەندی نەکرد', 'marked not approved'],
  reopen: ['دووبارە کردییەوە', 'reopened'],
  move: ['گواستییەوە', 'moved'],
  join: ['یەکی خست', 'joined'],
  qr_renew: ['کۆدی QR ی نوێی دروست کرد بۆ', 'made a new QR code for'],
  login: ['چووە ژوورەوە', 'signed in'],
  logout: ['چووە دەرەوە', 'signed out'],
};

const SUBJECTS: Record<string, [string, string]> = {
  engineers: ['ئەندازیار', 'engineer'],
  registrations: ['فۆرمی پێش-تۆمارکردن', 'pre-registration'],
  bureaus: ['نووسینگە', 'bureau'],
  bureau_members: ['ئەندامی نووسینگە', 'bureau member'],
  bureau_subscriptions: ['بەشداری نووسینگە', 'bureau subscription'],
  projects: ['پرۆژە', 'project'],
  project_works: ['کاری پرۆژە', 'project work'],
  payments: ['پارەدان', 'payment'],
  documents: ['بەڵگەنامە', 'document'],
  users: ['بەکارهێنەر', 'user'],
  roles: ['ڕۆڵ', 'role'],
  legacy_log: ['تۆماری سیستەمی کۆن', 'old system log'],
};

/** "added engineer #12" in the current language. */
export function activityText(lang: Lang, action: string, subject: string, id: number | null): string {
  const i = lang === 'ku' ? 0 : 1;
  const legacy = action.startsWith('legacy:');
  const a = ACTIONS[legacy ? action.slice(7) : action]?.[i] ?? action;
  const s = SUBJECTS[subject]?.[i] ?? subject;
  if (action === 'login' || action === 'logout') return a;
  return `${a} ${s}${id ? ` #${id}` : ''}${legacy ? (lang === 'ku' ? ' (سیستەمی کۆن)' : ' (old system)') : ''}`;
}
