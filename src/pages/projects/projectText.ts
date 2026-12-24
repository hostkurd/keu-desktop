import { useI18n } from '../../lib/i18n';

/**
 * Words of the Projects section, Kurdish and English side by side.
 * Kurdish is machine-written: have a native speaker check it.
 */
const WORDS = {
  code: ['کۆد', 'Code'], codeHint: ['خۆکار دەدرێت و ناگۆڕێت', 'given when saved, never changes'],
  owner: ['خاوەن', 'Owner'],
  design: ['دیزاین', 'Design'], checking: ['چێککردنی دیزاین', 'Design checking'], supervision: ['سەرپەرشتی', 'Supervision'],
  sqm: ['م²', 'm²'], phone: ['مۆبایلی خاوەن', 'Owner phone'], engineers: ['ئەندازیاران', 'Engineers'], close: ['داخستن', 'Close'], open: ['کردنەوە', 'Open'],
  // List
  show: ['پیشاندان', 'Show'], attention: ['پێویستی بە سەرنجە', 'Needs attention'], unpaid: ['باجی نەدراو', 'Unpaid tax'], partly: ['بەشێکی دراوە', 'Partly paid'], allPaid: ['هەموو باجەکان دراون', 'All taxes paid'],
  byWork: ['بەپێی کار', 'By work'], paid: ['دراو', 'Paid'], part: ['بەشێک', 'Partly'], notPaid: ['نەدراو', 'Not paid'],
  search: ['کۆد، ناو، خاوەن، شوێن، نووسینگە، یان سکانی QR', 'Code, name, owner, location, bureau, or scan the QR'],
  qr: ['کۆدی QR', 'QR code'], report: ['ڕاپۆرت', 'Report'], projectReport: ['ڕاپۆرتی پرۆژە', 'Project report'], duplicates: ['دووبارەکان', 'Duplicates'], copyCode: ['کۆپی کۆد', 'Copy code'],
  firstBureau: ['نووسینگە', 'Bureau'], noWorks: ['هێشتا هیچ نووسینگەیەکی نییە', 'No bureau yet'],
  // New project
  project: ['پرۆژە', 'Project'], works: ['کار و باجەکان', 'Works and taxes'], chooseBureau: ['نووسینگە هەڵبژێرە', 'Choose the bureau'],
  similar: ['ئەم خاوەنە پرۆژەی تری هەیە. دڵنیابە هەمان پرۆژە نییە:', 'This owner has other projects. Make sure it is not one of them:'],
  worksHint: ['هەمان نووسینگە دەتوانێت هەم دیزاین و هەم سەرپەرشتی بکات. کاری تر دواتر زیاد دەکرێت.', 'The same bureau can do both the design and the supervision. Other works can be added later.'],
  ownCheck: ['نووسینگەیەک ناتوانێت دیزاینی خۆی چێک بکات.', 'A bureau cannot check its own design.'],
  // Project window
  overview: ['پوختە', 'Overview'], details: ['زانیاری', 'Details'], history: ['مێژوو', 'History'],
  bureausWord: ['نووسینگە', 'bureaus'], engineersWord: ['ئەندازیار', 'engineers'], paymentsWord: ['پارەدان', 'payments'], daysWord: ['ڕۆژ', 'days'],
  nowBefore: ['{now} ئێستا، {before} پێشتر', '{now} now, {before} before'], nowOnly: ['ئێستا', 'now'], eachTax: ['هەر باجێک بە جیا', 'each tax on its own'], sinceReg: ['لە تۆمارکردنەوە', 'since registration'],
  printCheck: ['چاپ و پشکنین', 'Print and check'],
  attTax: ['باجەکەی بە تەواوی نەدراوە', 'The tax is not fully paid'], attNoStaff: ['هیچ ئەندازیارێک سەرپەرشتی ناکات', 'No engineer supervises it'], attExpired: ['گرێبەستی ئەندازیارێک بەسەرچووە', 'The contract of an engineer has expired'],
  addBureau: ['زیادکردنی نووسینگە', 'Add a bureau'], noBureau: ['هێشتا هیچ نووسینگەیەک بۆ ئەم کارە نییە', 'No bureau for this work yet'],
  sameBureau: ['نووسینگەی {no} هەم دیزاین و هەم سەرپەرشتی ئەم پرۆژەیە دەکات. هەر کارێک باج و پارەدانی خۆی هەیە.', 'Bureau {no} does both the design and the supervision of this project. Each work has its own tax and payments.'],
  joinedCodes: ['ئەم کۆدانەش هەمان پرۆژە دەکەنەوە:', 'These codes open this project too:'],
  areaRecalc: ['باجی دیزاین و چێککردن بەم ڕووبەرە نوێیە حیساب دەکرێنەوە، بەو نرخانەی کە پاشەکەوت کراون.', 'The design and checking taxes are calculated again from this area, with the prices they were saved with.'],
  allPayments: ['پارەدانی هەموو نووسینگەکان بۆ ئەم پرۆژەیە', 'Payments of every bureau for this project'], historyHint: ['هەموو گۆڕانکارییەکی گرنگی پرۆژەکە', 'Every important change of the project'],
  allSettled: ['هەموو باجەکان دراون.', 'All taxes are paid.'],
  // A work
  since: ['لە', 'Since'], move: ['گواستنەوە بۆ نووسینگەیەکی تر', 'Move to another bureau'], edit: ['دەستکاری', 'Edit'], removeWork: ['لابردن', 'Remove'],
  earlier: ['نووسینگەکانی پێشوو', 'Earlier bureaus'], ownArea: ['ڕووبەری ئەم کارە', 'Area of this work'],
  typedByHand: ['باجەکە بە دەست نووسراوە. هۆکار:', 'The tax was typed by hand. Reason:'], supHand: ['باجی سەرپەرشتی بە دەست دەنووسرێت.', 'The supervision tax is typed by hand.'],
  sinceDate: ['دەستپێکی نووسینگەکە', 'The bureau started on'], bureauFixed: ['پارەدان یان ئەندازیار بەم کارەوە بەستراوە. بۆ گۆڕینی نووسینگە «گواستنەوە» بەکاربهێنە.', 'Payments or engineers are linked to this work. Use “Move to another bureau” to change its bureau.'],
  moveText: ['باجەکە دووبارە نادرێتەوە: نووسینگەی نوێ تەنها ئەوە دەدات کە ماوە. نووسینگەی پێشوو لە مێژوودا دەمێنێتەوە.', 'The tax is not paid again: the new bureau pays only what is left. The earlier bureau stays in the history.'],
  moveStaff: ['گرێبەستی ئەندازیارانی نووسینگەی پێشوو لەم ڕۆژەدا تەواو دەبێت:', 'The contracts of the earlier bureau\'s engineers end on this day:'],
  newBureau: ['نووسینگەی نوێ', 'New bureau'], movedOn: ['ڕۆژی گواستنەوە', 'Moved on'], moveButton: ['گواستنەوە', 'Move'], why: ['هۆکار', 'Reason'],
  removeWorkText: ['ئەم کارە لە پرۆژەکە لاببرێت؟ تەنها بۆ کارێک کە بە هەڵە زیادکراوە.', 'Remove this work from the project? Only for a work added by mistake.'],
  hasPayments: ['پارەدان بەم کارەوە بەستراوە؛ ناتوانرێت لاببرێت.', 'Payments are linked to this work; it cannot be removed.'], hasStaff: ['ئەندازیار بەم کارەوە بەستراوە؛ ناتوانرێت لاببرێت.', 'Engineers are linked to this work; it cannot be removed.'],
  hasAlready: ['ئەم پرۆژەیە ئەم کارەی هەیە.', 'This project already has this work.'], sameNow: ['ئەم نووسینگەیە ئێستا ئەم کارەی هەیە.', 'This bureau has the work already.'],
  needArea: ['ڕووبەر بنووسە: باجەکە لێیەوە حیساب دەکرێت.', 'Enter the area: the tax is calculated from it.'],
  // History
  hRegistered: ['پرۆژەکە تۆمارکرا', 'The project was registered'], hWork: ['{work} دەستی پێکرد', '{work} started'], hMoved: ['{work} گواسترایەوە', '{work} moved'], hStaff: ['ئەندازیارێک زیادکرا', 'An engineer was added'],
  hEnded: ['گرێبەستی ئەندازیارێک تەواو بوو', 'The contract of an engineer ended'], hPayment: ['پارەدان: {work}', 'Payment: {work}'], hStatus: ['دۆخ گۆڕا بۆ', 'The status changed to'], hJoined: ['لەگەڵ {code} یەکخرا', 'Joined with {code}'],
  receipt: ['وەسڵ', 'Receipt'],
  // QR code
  qrTitle: ['کۆدی QR ی پرۆژە', 'Project QR code'], sheet: ['پەڕەی خاوەن', 'Owner\'s sheet'], sticker: ['ستیکەری شوێنی کار', 'Site sticker'], layout: ['شێوە', 'Layout'],
  sheetHint: ['A6، دەدرێتە خاوەنی پرۆژە.', 'A6, given to the project owner.'], stickerHint: ['A5، لە شوێنی کار دادەنرێت.', 'A5, put up at the site.'],
  qrInfo: ['خاوەن بە مۆبایل سکانی دەکات و دەبینێت کام نووسینگە و کام ئەندازیار بە فەرمی لەسەر پرۆژەکەی کار دەکەن. بڕە پارە و ژمارەی مۆبایل پیشان نادرێن.', 'The owner scans it with a phone and sees which bureaus and engineers officially work on the project. No amounts of money and no phone numbers.'],
  link: ['بەستەر', 'Link'], seePage: ['بینینی لاپەڕەی خاوەن', 'See the owner\'s page'], copyLink: ['کۆپی بەستەر', 'Copy link'],
  newCode: ['کۆدی نوێ…', 'New code…'], newCodeTitle: ['کۆدی نوێ', 'New code'], newCodeHead: ['کۆدێکی QR ی نوێ بۆ ئەم پرۆژەیە دروست بکرێت؟', 'Make a new QR code for this project?'],
  newCodeText: ['هەموو پەڕە و ستیکەرە چاپکراوەکان لە کار دەکەون. کۆدی پرۆژەکە ({code}) ناگۆڕێت. ئەمە بەکاربهێنە ئەگەر پەڕەکە ون بوو.', 'Every printed sheet and sticker stops working. The project code ({code}) does not change. Use this when the sheet was lost.'],
  newCodeYes: ['کۆدی نوێ دروست بکە', 'Make new code'], print: ['چاپکردن', 'Print'],
  notFound: ['هیچ پرۆژەیەک ئەم کۆدەی نییە', 'No project has this code'],
  // Duplicates
  dupTitle: ['پرۆژەی دووبارە', 'Possible duplicates'], dupHint: ['هەمان ناو و خاوەن. تۆ بڕیار دەدەیت.', 'Same name and owner. You decide.'], dupAuto: ['هیچ شتێک خۆکار یەک ناخرێت.', 'Nothing is joined automatically.'],
  same: ['هەمان پرۆژە', 'Same project'], different: ['جیاوازن', 'Different'], joinedInto: ['یەکخران لە', 'Joined into'], areDifferent: ['دوو پرۆژەی جیان', 'Two different projects'],
  dupRule: ['کاتێک یەکدەخرێن: کۆدی کۆنتر دەمێنێتەوە، و کۆدی تریش هەر هەمان پرۆژە دەکاتەوە.', 'When joined: the older code stays, and the other code still opens the same project.'],
  joinTitle: ['یەکخستنی دوو تۆمار', 'Join two records'], joinText: ['نووسینگە، ئەندازیار، پارەدان و بەڵگەنامەکانی هەردووکیان دەچنە {code}. ئەمە ناگەڕێتەوە.', 'The bureaus, engineers, payments and documents of both go into {code}. This cannot be undone.'], joinYes: ['یەکیان بخە', 'Join them'],
  dupNone: ['هیچ پرۆژەیەکی دووبارە نەدۆزرایەوە.', 'No possible duplicates found.'],
  // Payments and staff
  findCode: ['کۆدی پرۆژە', 'Project code'], findCodeHint: ['کۆدەکە بنووسە یان QR ەکە سکان بکە', 'Type the code or scan the QR'], find: ['دۆزینەوە', 'Find'], useThis: ['ئەمەیە', 'It is this one'],
  addsWork: ['ئەم باجە بۆ ئەم پرۆژەیە زیاد دەکرێت', 'This tax is added to this project'], otherBureau: ['ئەم باجە هی نووسینگەیەکی ترە:', 'This tax belongs to another bureau:'], noSupervision: ['ئەم پرۆژەیە هێشتا نووسینگەی سەرپەرشتی نییە.', 'This project has no supervision bureau yet.'],
  needSupervision: ['سەرەتا نووسینگەی سەرپەرشتی زیاد بکە.', 'Add the supervision bureau first.'],
} satisfies Record<string, [string, string]>;

export type ProjectWord = keyof typeof WORDS;
export function useProjectText() {
  const { lang } = useI18n();
  return (key: ProjectWord, vars: Record<string, string | number> = {}) => WORDS[key][lang === 'en' ? 1 : 0].replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v] ?? ''));
}

/** The API's messages about projects, in the app's language. */
const MESSAGES: [string, ProjectWord][] = [
  ['A bureau cannot check its own design', 'ownCheck'], ['Payments are linked to this work', 'hasPayments'], ['Engineers are linked to this work', 'hasStaff'], ['already has this work', 'hasAlready'],
  ['has the work already', 'sameNow'], ['Payments or engineers are linked', 'bureauFixed'], ['Enter the area', 'needArea'], ['Add the supervision bureau first', 'needSupervision'],
];
export function projectMessage(message: string, p: ReturnType<typeof useProjectText>): string {
  const known = MESSAGES.find(([text]) => message.includes(text));
  return known ? p(known[1]) : message;
}
