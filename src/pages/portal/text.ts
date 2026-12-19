import { useI18n } from '../../lib/i18n';

/**
 * Words for the staff side of the engineers portal (portal.keu92.org):
 * an engineer's portal account and activation codes, and the queue of
 * requests engineers send from the portal. Kurdish first, then English.
 */
const WORDS = {
  // Account window
  ptPortal: ['پۆرتاڵ', 'Portal'],
  ptTitle: ['پۆرتاڵی ئەندازیاران', 'Engineers portal'],
  ptNotActivated: ['چالاک نەکراوە', 'Not activated'],
  ptNotActivatedSub: ['ئەم ئەندازیارە هێشتا هەژماری پۆرتاڵی چالاک نەکردووە.', 'This engineer has not activated a portal account yet.'],
  ptWaiting: ['چاوەڕێی چالاککردن', 'Waiting for activation'],
  ptWaitingSub: ['کۆدێک دراوە، تا {date} کار دەکات.', 'A code was given; it works until {date}.'],
  ptActive: ['چالاکە', 'Active'],
  ptActiveSub: ['دوایین چوونەژوورەوە: {date}', 'Last signed in: {date}'],
  ptNeverSeen: ['هێشتا نەچووەتە ژوورەوە', 'Has not signed in yet'],
  ptOff: ['ڕاگیراوە', 'Switched off'],
  ptOffSub: ['ناتوانێت بچێتە ژوورەوە تا دووبارە چالاک دەکرێتەوە.', 'Cannot sign in until it is switched on again.'],
  ptStaff: ['هەژماری کارمەندە', 'Staff account'],
  ptStaffSub: ['ئەم ئەندازیارە بە هەژمارێکی کارمەندەوە بەستراوە، بۆیە پۆرتاڵ بۆی نییە.', 'This engineer is linked to a staff account, so the portal is not available.'],
  ptDeceased: ['کۆچی دوایی کردووە: پۆرتاڵ نییە.', 'Deceased: no portal account.'],
  ptMakeCode: ['دروستکردنی کۆد', 'Make code'],
  ptNewCode: ['کۆدی نوێ', 'New code'],
  ptCode: ['کۆدی چالاککردن', 'Activation code'],
  ptCodeHidden: ['کۆدەکە تەنها یەکجار پیشان دەدرێت. کۆدێکی نوێ دروست بکە بۆ ئەوەی بیدەیت بە ئەندازیارەکە.',
    'A code is shown only once. Make a new code to give one to the engineer.'],
  ptCodeFresh: ['ئەم کۆدە بدە بە ئەندازیارەکە. تەنها ئێستا پیشان دەدرێت.', 'Give this code to the engineer. It is shown only now.'],
  ptValidUntil: ['تا {date} کار دەکات', 'Works until {date}'],
  ptOneUse: ['یەکجار بەکاردێت؛ کۆدی کۆن لە کار دەکەوێت.', 'Works once; any older code stops working.'],
  ptResetHint: ['ئەگەر ئەندازیار وشەی نهێنی بیرچووە، کۆدێکی نوێی بدەرێ: بە هەمان ڕێگای چالاککردن وشەی نهێنیی نوێ دادەنێت.',
    'If the engineer forgot the password, give a new code: they set a new password the same way as activating.'],
  ptSteps: ['چۆن چالاکی دەکات', 'How they activate'],
  ptStep1: ['portal.keu92.org بکەرەوە و «چالاککردنی هەژمار» هەڵبژێرە.', 'Open portal.keu92.org and choose "Activate account".'],
  ptStep2: ['ژمارەی ئەندامێتی و کۆدەکە بنووسە.', 'Enter the KEU number and the code.'],
  ptStep3: ['وشەی نهێنی دابنێ و بچۆ ژوورەوە.', 'Choose a password and sign in.'],
  ptPrintSlip: ['چاپی پەڕە', 'Print slip'],
  ptCopyCode: ['کۆپی کۆد', 'Copy code'],
  ptCopied: ['کۆپی کرا', 'Copied'],
  ptTurnOff: ['ڕاگرتن…', 'Switch off…'],
  ptTurnOn: ['چالاککردنەوە', 'Switch on'],
  ptOffTitle: ['ڕاگرتنی هەژمار', 'Switch off account'],
  ptOffHead: ['هەژماری پۆرتاڵی ئەم ئەندازیارە ڕابگیرێت؟', 'Switch off this engineer\'s portal account?'],
  ptOffBody: ['لە هەموو ئامێرەکان دەردەکرێت و ناتوانێت بچێتە ژوورەوە. کۆدی بەکارنەهاتوو لە کار دەکەوێت. داواکارییەکانی دەمێننەوە.',
    'They are signed out on every device and cannot sign in. An unused code stops working. Their requests stay.'],
  ptOffYes: ['ڕاگرتن', 'Switch off'],
  ptOffDone: ['هەژماری پۆرتاڵ ڕاگیرا', 'Portal account switched off'],
  ptOnDone: ['هەژماری پۆرتاڵ چالاک کرایەوە', 'Portal account switched on'],
  ptNewTitle: ['کۆدی نوێ', 'New code'],
  ptNewHead: ['کۆدێکی نوێی چالاککردن دروست بکرێت؟', 'Make a new activation code?'],
  ptNewBody: ['کۆدی پێشوو (تا {date}) لە کار دەکەوێت.', 'The earlier code (valid until {date}) stops working.'],
  ptCancel: ['پاشگەزبوونەوە', 'Cancel'],
  ptClose: ['داخستن', 'Close'],
  ptSlipTitle: ['چالاککردنی پۆرتاڵی ئەندازیاران', 'Engineers portal activation'],
  ptSlipKeep: ['ئەم کۆدە بە کەس مەدە. یەکجار بەکاردێت.', 'Keep this code private. It works once.'],
  ptSlipScan: ['سکان بکە بۆ کردنەوەی پۆرتاڵ', 'Scan to open the portal'],

  // Requests queue
  prTab: ['داواکارییەکانی پۆرتاڵ', 'Portal requests'],
  prRequests: ['داواکاری', 'Requests'],
  prRequest: ['داواکاری', 'Request'],
  prSearch: ['گەڕان: ژمارەی ئەندامێتی یان ناو', 'Search: KEU no. or name'],
  prViews: ['پیشاندان', 'Show'],
  prOpen: ['کراوە', 'Open'],
  prPending: ['چاوەڕێ', 'Waiting'],
  prReady: ['ئامادەیە', 'Ready'],
  prDone: ['تەواو', 'Done'],
  prRejected: ['ڕەتکراوە', 'Rejected'],
  prCancelled: ['هەڵوەشاوە', 'Cancelled'],
  prAll: ['هەمووی', 'All'],
  prType: ['جۆر', 'Type'],
  prChange: ['گۆڕانکاری', 'Change'],
  prLetter: ['نووسراو', 'Letter'],
  prNumber: ['ژمارە', 'No.'],
  prDate: ['بەروار', 'Date'],
  prEngineer: ['ئەندازیار', 'Engineer'],
  prWhat: ['داواکراو', 'Asked for'],
  prStatus: ['دۆخ', 'Status'],
  prHandledBy: ['کارمەند', 'Staff'],
  prBranch: ['لق', 'Branch'],
  prSelectRow: ['داواکارییەک هەڵبژێرە', 'Select a request'],
  prCurrent: ['ئێستا', 'Now'],
  prAsked: ['داواکراو', 'Asked'],
  prNote: ['تێبینیی ئەندازیار', 'Engineer\'s note'],
  prStaffNote: ['وەڵامی ئێمە', 'Our answer'],
  prLetterType: ['جۆری نووسراو', 'Letter type'],
  prAddressed: ['ئاراستەکراو بۆ', 'Addressed to'],
  prPurpose: ['مەبەست', 'Purpose'],
  prLanguage: ['زمان', 'Language'],
  prCollectAt: ['وەرگرتن لە', 'Collect at'],
  prFeesOk: ['ئابوونەکان دراون', 'Fees paid'],
  prFeesOwe: ['ئابوونەی نەدراو: {years}. پێش نووسراو دەبێت بدرێت.', 'Unpaid fees: {years}. Must be paid before a letter.'],
  prEditEngineer: ['دەستکاریی ئەندازیار', 'Edit engineer'],
  prWriteLetter: ['نووسینی نووسراو', 'Write letter'],
  prMarkReady: ['ئامادەیە', 'Ready'],
  prMarkDone: ['تەواو', 'Done'],
  prReject: ['ڕەتکردنەوە…', 'Reject…'],
  prOpenProfile: ['پرۆفایل', 'Profile'],
  prRejectTitle: ['ڕەتکردنەوەی داواکاری', 'Reject request'],
  prRejectWhy: ['هۆکار (ئەندازیار دەیبینێت)', 'Reason (the engineer sees it)'],
  prRejectYes: ['ڕەتکردنەوە', 'Reject'],
  prDoneNote: ['تێبینی بۆ ئەندازیار (ئارەزوومەندانە)', 'Note for the engineer (optional)'],
  prChangeHint: ['سەرەتا زانیارییەکە لە تۆماری ئەندازیار بگۆڕە، پاشان «تەواو» دابگرە.', 'First change it in the engineer\'s record, then press Done.'],
  prLetterHint: ['نووسراوەکە بنووسە و چاپی بکە، پاشان «ئامادەیە» دابگرە تا ئەندازیار بزانێت بێت وەریبگرێت.', 'Write and print the letter, then press Ready so the engineer knows to collect it.'],
  prWords: ['داواکاری', 'requests'],
  prSent: ['ناردرا {date}', 'Sent {date}'],
  prHandled: ['{name} · {date}', '{name} · {date}'],
  prCancelledByEng: ['ئەندازیار هەڵیوەشاندەوە', 'The engineer cancelled it'],

  // Change fields
  fPhone: ['ژمارەی مۆبایل', 'Mobile number'],
  fEmail: ['ئیمەیڵ', 'Email'],
  fAddress: ['ناونیشان', 'Address'],
  fName: ['ناو', 'Name'],
  fOther: ['زانیاری تر', 'Other details'],
  // Letter types
  lToWhom: ['بۆ پەیوەندیدار', 'To whom it may concern'],
  lMembership: ['پشتڕاستکردنەوەی ئەندامێتی', 'Membership confirmation'],
  lOther: ['جۆری تر', 'Other'],
  langKu: ['کوردی', 'Kurdish'],
  langAr: ['عەرەبی', 'Arabic'],
  langEn: ['ئینگلیزی', 'English'],
} as const;

export type PtKey = keyof typeof WORDS;

export function usePortalText() {
  const { lang } = useI18n();
  return (key: PtKey, vars?: Record<string, string | number>) => {
    let s: string = WORDS[key][lang === 'en' ? 1 : 0];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  };
}

export const FIELD_KEY: Record<string, PtKey> = { phone: 'fPhone', email: 'fEmail', address: 'fAddress', name: 'fName', other: 'fOther' };
export const LETTER_KEY: Record<string, PtKey> = { to_whom: 'lToWhom', membership: 'lMembership', other: 'lOther' };
export const LANG_KEY: Record<string, PtKey> = { ku: 'langKu', ar: 'langAr', en: 'langEn' };

/** Where engineers open the portal. */
export const PORTAL_URL = 'https://portal.keu92.org';
