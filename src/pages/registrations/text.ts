import { useI18n } from '../../lib/i18n';

/** Words of the Pre-registration section. Kurdish first, then English. */
const WORDS = {
  tab: ['پێش-تۆمارکردن', 'Pre-registration'],
  record: ['تۆمار', 'Record'], next: ['هەنگاوی داهاتوو', 'Next step'], show: ['پیشاندان', 'Show'],
  new: ['نوێ', 'New'], edit: ['دەستکاری', 'Edit'], del: ['سڕینەوە', 'Delete'], print: ['چاپی فۆرم', 'Print form'],
  complete: ['تەواوکردن', 'Complete'], completeLong: ['تەواوکردنی تۆمار', 'Complete registration'], reject: ['ڕەتکردنەوە', 'Reject'], scan: ['سکانی فۆرم', 'Scan form'],
  open: ['کراوە', 'Open'], notPrinted: ['چاپ نەکراوە', 'Not printed'], waiting: ['چاوەڕێی پەسەندکردن', 'Waiting for approval'], waitingS: ['چاوەڕێ', 'Waiting'],
  done: ['تۆمارکراوە', 'Registered'], rejected: ['پەسەند نەکراوە', 'Not approved'], all: ['هەمووی', 'All'],
  no: ['ژمارەی فۆرم', 'Form no.'], name: ['ناوی چواری', 'Full name'], field: ['پسپۆڕی', 'Field'], phone: ['مۆبایل', 'Mobile'], date: ['بەروار', 'Date'], status: ['دۆخ', 'Status'], by: ['کارمەند', 'Staff'], keu: ['ژمارەی ئەندامێتی', 'KEU number'],
  search: ['گەڕان: ناو، مۆبایل یان ژمارەی فۆرم', 'Search: name, mobile or form no.'],
  rank: ['پلەی ئەندازیاری', 'Engineering rank'], birthYear: ['ساڵی لەدایکبوون', 'Year of birth'], blood: ['گروپی خوێن', 'Blood group'], branch: ['لق', 'Branch'],
  home: ['ناونیشانی ماڵ', 'Home address'], work: ['ناونیشانی فەرمانگە', 'Work address'], degree: ['پلەی خوێندن', 'Degree'],
  receipt: ['پسوولە', 'Receipt'], receiptNo: ['ژمارەی پسوولە', 'Receipt no.'], receiptDate: ['بەرواری پسوولە', 'Receipt date'],
  cert: ['بەڵگەنامەی دەرچوون', 'Graduation certificate'],
 
  hintWait: ['کاتێک فۆرمە واژووکراوەکە گەڕایەوە، «تەواوکردنی تۆمار» دابگرە و ژمارەی ئەندامێتی بنووسە.', 'When the signed form comes back, press Complete registration and enter the KEU number.'],
  hintNew: ['فۆرمەکە چاپ بکە و بینێرە بۆ پەسەندکردن.', 'Print the form and send it for approval.'],
  hintDone: ['بووە بە ئەندام. زانیارییەکانی ئێستا لە بەشی ئەندازیاران دان.', 'Now a member. Their record is in the Engineers section.'],
  openEngineer: ['کردنەوەی ئەندازیار', 'Open engineer'],
  sEntered: ['تۆمارکرا', 'Entered'], sPrinted: ['فۆرم چاپکرا', 'Form printed'], sApproved: ['پەسەندکرا و ژمارەی پێدرا', 'Approved, number given'], sMember: ['بوو بە ئەندام', 'Became a member'],
  newTitle: ['پێش-تۆمارکردنی ئەندازیار', 'Pre-register an engineer'], newSub: ['هێشتا ژمارەی ئەندامێتی نییە', 'No KEU number yet'],
  gName: ['ناوی چواری', 'Full name'], n1: ['ناو', 'First name'], n2: ['ناوی باوک', "Father's name"], n3: ['ناوی باپیر', "Grandfather's name"], n4: ['ناوی چوارەم', 'Fourth name'],
  gPhoto: ['وێنەی کەسی', 'Personal photo'], photoHint: ['لەسەر فۆرم چاپ دەکرێت و دەبێتە وێنەی پرۆفایل', 'Printed on the form, then becomes the profile photo'],
  gPerson: ['زانیاری کەسی', 'Personal details'], gEdu: ['خوێندن', 'Education'],
  dept: ['بەش', 'Department'], gradYear: ['ساڵی دەرچوون', 'Graduation year'], uni: ['زانکۆ / کۆلێژ', 'University / college'], country: ['وڵات', 'Country'], addRow: ['زیادکردنی بڕوانامە', 'Add degree'],
  save: ['پاشەکەوتکردن', 'Save'], savePrint: ['پاشەکەوت و چاپ', 'Save and print'], cancel: ['پاشگەزبوونەوە', 'Cancel'], close: ['داخستن', 'Close'],
  dupTitle: ['لەوانەیە پێشتر تۆمار کرابێت', 'May already be registered'], dupMember: ['ئەندامە', 'Member'],
  previewTitle: ['فۆرمی داوای ئەندامێتی', 'Membership application form'], previewSub: ['A4 · یەک لاپەڕە', 'A4 · one page'], printBtn: ['چاپکردن', 'Print'],
  cApproval: ['پەسەندکردن', 'Approval'], cApprovalH: ['ئەوەی لەسەر فۆرمە واژووکراوەکە نووسراوە', 'What is written on the signed form'], cMore: ['زانیاری زیاتر', 'More details'], cMoreH: ['ئەوانەی لەسەر فۆرمەکە نین', 'Not on the paper form'],
  keuFree: ['بەردەستە', 'Available'], keuAgain: ['دووبارە بینووسەوە', 'Type it again'], keuLock: ['دوای تۆمارکردن ژمارەی ئەندامێتی ناگۆڕدرێت.', 'The KEU number cannot be changed after registering.'], keuTaken: ['ئەم ژمارەیە هی «{n}»ە', 'This number belongs to {n}'], nextNo: ['ژمارەی داهاتوو لە سیستەمدا: {n}', 'Next number in the system: {n}'],
  apprDate: ['بەرواری پەسەندکردن', 'Approval date'], joinDate: ['بەرواری ئەندامبوون', 'Membership date'], committee: ['تێبینی کۆمیتەی باڵا', 'High Committee note'],
  signed: ['فۆرمی واژووکراو', 'Signed form'], scanSigned: ['سکانکردن', 'Scan'], fromPc: ['لە کۆمپیوتەر', 'From PC'],
  nameEn: ['ناو بە ئینگلیزی', 'Name in English'], gender: ['ڕەگەز', 'Gender'], male: ['نێر', 'Male'], female: ['مێ', 'Female'], birthdate: ['بەرواری لەدایکبوون', 'Date of birth'], nat: ['نەتەوە', 'Nationality'], idType: ['جۆری ناسنامە', 'ID type'], idNo: ['ژمارەی ناسنامە', 'ID number'], asaish: ['کۆدی ئاسایش', 'Asaish code'], email: ['ئیمەیڵ', 'Email'], city: ['شار', 'City'], workType: ['جۆری کار', 'Work type'], spec: ['پسپۆڕی ورد', 'Specialisation'], langs: ['زمانەکان', 'Languages'],
  register: ['تۆمارکردنی ئەندازیار', 'Register engineer'],
  okTitle: ['ئەندازیار تۆمارکرا', 'Engineer registered'], okHead: ['{n} ئێستا ئەندامە', '{n} is now a member'], okBody: ['ژمارەی ئەندامێتی {k}. وێنە و بەڵگەنامەکان خرانە فۆڵدەری ئەندازیارەوە.', 'KEU number {k}. The photo and documents are in the engineer’s folder.'], card: ['چاپی کارت', 'Print card'],
  rejTitle: ['پەسەند نەکراو', 'Not approved'], rejWhy: ['هۆکار', 'Reason'], rejHint: ['تۆمارەکە لە لیستی «پەسەند نەکراوە» دەمێنێتەوە و دەتوانرێت دووبارە بکرێتەوە.', 'It stays under "Not approved" and can be reopened.'],
  tGeneral: ['گشتی', 'General'], tGeneralH: ['ناو، وێنە و زانیاری کەسی', 'Name, photo and personal details'], tEdu: ['خوێندن', 'Education'], tEduH: ['هەموو بڕوانامەکان؛ تا ٤ دانە لەسەر فۆرمەکە چاپ دەکرێن', 'Every degree; up to 4 are printed on the form'], tDocs: ['بەڵگەنامەکان', 'Documents'], tDocsH: ['بڕوانامە، پسوولە و ناسنامە؛ هەریەکە بە ژمارە و بەروار و فایلەکەی', 'Certificates, receipt and IDs, each with its number, date and file'],
  addDoc: ['زیادکردنی بەڵگەنامە', 'Add document'], dType: ['جۆر', 'Type'], dNote: ['تێبینی', 'Note'], dNo: ['ژمارە', 'Number'], dDate: ['بەروار', 'Date'], dFile: ['فایل', 'File'], dReceipt: ['پسوولە', 'Receipt'], dIraq: ['پێناسەی نەقابەی عێراق', 'Iraqi syndicate ID'], dOther: ['هیتر', 'Other'], docsPrint: ['ژمارە و بەرواری بڕوانامە، پسوولە و پێناسەی نەقابە لەسەر فۆرمەکە چاپ دەکرێن.', 'Numbers and dates of certificates, the receipt and the syndicate ID are printed on the form.'], hintDesk: ['فۆرمەکە لای بەڕێوەبەری ئەندازیارانە بۆ ژمارەی ئەندامێتی.', 'The form is with the engineers manager for the KEU number.'],
  select: ['تۆمارێک هەڵبژێرە', 'Select a record'], recs: ['تۆمار', 'records'], docId: ['ناسنامە', 'ID card'],
  copyNo: ['کۆپی ژمارەی فۆرم', 'Copy form no.'], filters: ['فلتەرەکان', 'Filters'], anyBranch: ['هەموو', 'All'],
  reprint: ['دووبارە چاپی بکە', 'Print again'], hintReprint: ['دوای چاپکردن زانیارییەکان گۆڕاون. فۆرمەکە دووبارە چاپ بکە پێش پەسەندکردن.', 'The details changed after printing. Print the form again before it is approved.'],
  reopen: ['کردنەوەی دووبارە', 'Reopen'], reopened: ['فۆرمەکە کرایەوە', 'Form reopened'], openForm: ['بینینی فۆرم', 'Open form'],
  delTitle: ['سڕینەوەی پێش-تۆمار', 'Delete pre-registration'], delAsk: ['ئەم فۆرمە بسڕدرێتەوە؟', 'Delete this form?'], delHint: ['فایلەکانی دوای ٩٠ ڕۆژ دەسڕدرێنەوە.', 'Its files are deleted after 90 days.'], deleted: ['سڕایەوە', 'Deleted'],
  saved: ['پاشەکەوت کرا', 'Saved'], printed: ['وەک چاپکراو تۆمار کرا', 'Marked as printed'], rejectedMsg: ['وەک پەسەند نەکراو تۆمار کرا', 'Saved as not approved'],
  required: ['پێویستە', 'Required'], dupForm: ['پێش-تۆمارکراوە', 'Pre-registered'],
  fee: ['کرێی تۆمارکردن', 'Registration fee'], feeRecord: ['لە بەشی پارەدان تۆماری بکە', 'Record it in Payments'], feeAmount: ['بڕ', 'Amount'], feeCur: ['دراو', 'Currency'], feeNo: ['مۆڵەتی تۆمارکردنی پارەدانت نییە؛ کرێکە لە بەشی پارەدان تۆمار دەکرێت.', 'You may not record payments, so the fee has to be entered in Payments.'], feeAmountHint: ['لەگەڵ پسوولەکە بەراوردی بکە', 'Check it against the receipt'],
  keuDiffer: ['هەردوو ژمارەکە وەک یەک نین', 'The two numbers are not the same'], keuCheck: ['پشکنین…', 'Checking…'],
  names: ['ناوەکانی سەر فۆرم', 'Names on the form'], namesHint: ['لە خوارەوەی فۆرمە چاپکراوەکە، لەسەر شوێنی واژوو چاپ دەکرێن. بەتاڵ واتە هێڵی خاڵدار.', 'Printed at the bottom of the form, by the signatures. Empty leaves a dotted line.'], secretary: ['سکرتێر', 'Secretary'], president: ['سەرۆکی یەکێتی', 'President'],
  scanTitle: ['سکانی فۆرم', 'Scan a form'], scanHint: ['کۆدی QR ی خوارەوەی فۆرمەکە سکان بکە، یان ژمارەی فۆرمەکە بنووسە و Enter دابگرە.', 'Scan the QR code at the bottom of the form, or type the form number and press Enter.'], scanNone: ['هیچ فۆرمێک بەم ژمارەیە نییە', 'There is no form with this number'],
  file: ['فایل', 'File'], noFile: ['هێشتا فایلی بۆ زیاد نەکراوە', 'No file added yet'], notSent: ['نەنێردراوە', 'Not uploaded'], notSentHint: ['لەکاتی پاشەکەوتکردن یان تۆمارکردندا دەنێردرێت.', 'It is uploaded when you save or register.'], takeOff: ['لابردن', 'Remove'], removeFile: ['لابردنی فایل', 'Remove file'], cam: ['کامێرا', 'Camera'], photoFailed: ['وێنەکە نەهێنرا؛ فۆرمەکە بێ وێنە چاپ دەبێت', 'The photo did not load; the form would print without it'], pdf: ['PDF', 'PDF'],
  partSaved: ['فۆرمەکە پاشەکەوت کرا بەڵام فایلێک نەنێردرا. دووبارە «پاشەکەوتکردن» دابگرە.', 'The form is saved, but a file was not sent. Press Save again.'],
  formBox: ['فۆرمی پێش-تۆمارکردن', 'Pre-registration form'], degrees: ['بڕوانامەکان', 'Degrees'],
} as const;
export type RgKey = keyof typeof WORDS;
export function useRgText() {
  const { lang } = useI18n();
  return (key: RgKey, vars?: Record<string, string | number>) => {
    let s: string = WORDS[key][lang === 'en' ? 1 : 0];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  };
}
