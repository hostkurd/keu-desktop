import { useI18n } from '../../lib/i18n';

/**
 * Words for the engineer photo, profile tab and membership card, Kurdish and
 * English side by side. Kurdish is machine-written: have a native speaker check it.
 */
const WORDS = {
  // Photo
  pfPhoto: ['وێنەی کەسی', 'Photo'],
  pfPhotoHint: ['وێنەیەکی ڕووی ڕاست و ڕوون، بۆ کارتی ئەندامێتی و پڕۆفایل', 'A clear front-facing photo, used on the membership card and profile'],
  pfFromPc: ['لە کۆمپیوتەر', 'From PC'],
  pfCamera: ['کامێرا', 'Camera'],
  pfChange: ['گۆڕین', 'Change'],
  pfRemove: ['لابردن', 'Remove'],
  pfDropHere: ['وێنە ڕابکێشە ئێرە', 'Drop a picture here'],
  pfNoPhoto: ['وێنە نییە', 'No photo'],
  pfCropTitle: ['ڕێکخستنی وێنە', 'Adjust the photo'],
  pfCropHint: ['ڕوخسار بخە ناو چوارچێوەکە. بۆ جووڵاندن ڕایبکێشە، بۆ گەورەکردن خولێنەرەکە بەکاربهێنە.', 'Put the face inside the frame. Drag to move, use the wheel or slider to zoom.'],
  pfZoom: ['گەورەکردن', 'Zoom'],
  pfBrightness: ['ڕووناکی', 'Brightness'],
  pfRotate: ['سووڕاندن', 'Rotate'],
  pfShape: ['شێوە', 'Shape'],
  pfPassport: ['پاسپۆرت ٣:٤', 'Passport 3:4'],
  pfSquare: ['چوارگۆشە', 'Square'],
  pfUsePhoto: ['بەکارهێنانی وێنە', 'Use photo'],
  pfTakePhoto: ['گرتنی وێنە', 'Take photo'],
  pfRetake: ['دووبارە', 'Retake'],
  pfFaceGuide: ['ڕوخسار بخە ناو بازنەکە', 'Keep the face inside the oval'],
  pfSaved: ['وێنەکە پاشەکەوت کرا', 'Photo saved'],
  pfRemoveQ: ['وێنەی ئەم ئەندازیارە لابدرێت؟ وێنەکە لە بەڵگەنامەکاندا دەمێنێتەوە.', 'Remove this engineer\'s photo? The picture stays in the documents.'],
  pfNameEn: ['ناو بە ئینگلیزی', 'Name in English'],
  egRegistration: ['تۆمار', 'Registration'],
  egNameKu: ['ناو بە کوردی', 'Name in Kurdish'],
  egNameEnBox: ['ناو بە ئینگلیزی', 'Name in English'],
  egPhoto: ['وێنەی کەسی', 'Photo'],
  egPhotoHint: ['ڕووی ڕاست و ڕوون، بۆ کارت و پڕۆفایل', 'Clear and front-facing, for the card and profile'],
  egFullName: ['ناوی تەواو', 'Full name'],
  egNameEnHint: ['وەک پاسپۆرت؛ بۆ کارتی ئەندامێتی و نووسراوی ئینگلیزی', 'As in the passport; used on the membership card and English letters'],
  pfNameEnHint: ['بۆ کارتی ئەندامێتی و نووسراوی ئینگلیزی', 'For the membership card and English letters'],

  // Profile
  pfProfile: ['پڕۆفایل', 'Profile'],
  pfOpenProfile: ['پڕۆفایل', 'Profile'],
  pfEdit: ['دەستکاری', 'Edit'],
  pfPayment: ['پارەدان', 'Payment'],
  pfLetter: ['نووسراو', 'Letter'],
  pfCard: ['کارتی ئەندامێتی', 'Membership card'],
  pfCardShort: ['کارت', 'Card'],
  pfReport: ['ڕاپۆرت', 'Report'],
  pfFees: ['پارەی ساڵانە', 'Yearly fees'],
  pfDocuments: ['بەڵگەنامەکان', 'Documents'],
  pfRecord: ['تۆمار', 'Record'],
  pfActions: ['کردارەکان', 'Actions'],
  pfPersonal: ['زانیاریی کەسی', 'Personal'],
  pfMembership: ['ئەندامێتی', 'Membership'],
  pfEducation: ['خوێندن و کار', 'Education and work'],
  pfContact: ['پەیوەندی', 'Contact'],
  pfBureaus: ['نووسینگەکان', 'Bureaus'],
  pfCurrent: ['ئێستا', 'Now'],
  pfPast: ['پێشوو', 'Before'],
  pfOwner: ['خاوەن', 'Owner'],
  pfNoBureau: ['لە هیچ نووسینگەیەک نییە', 'Not in any bureau'],
  pfFeesPaidTo: ['پارەی دراوە تا ساڵی {year}', 'Paid up to {year}'],
  pfFeesOwes: ['قەرزار: {years}', 'Owes: {years}'],
  pfFeesClear: ['هیچ قەرزی نییە', 'Nothing owed'],
  pfLastPayments: ['دوایین پارەدانەکان', 'Last payments'],
  pfLetters: ['نووسراوەکان', 'Letters'],
  pfNoLetters: ['هیچ نووسراوێک نییە', 'No letters'],
  pfFilesCount: ['{n} بەڵگەنامە', '{n} documents'],
  pfOpenFiles: ['کردنەوەی بەڵگەنامەکان', 'Open documents'],
  pfSeeAll: ['هەمووی', 'See all'],
  pfyPayUnpaid: ['دانی ساڵە نەدراوەکان', 'Pay unpaid years'],
  pfyYearsUnpaid: ['ساڵی نەدراو', 'unpaid years'],
  pfyUpTo: ['تەواوە تا ساڵی', 'Settled up to'],
  pfyNothingPaid: ['هیچ ساڵێک نەدراوە', 'No year paid yet'],
  pfMemberSince: ['ئەندامە لە {date}', 'Member since {date}'],
  pfAge: ['{n} ساڵ', '{n} years old'],
  pfActive: ['چالاک', 'Active'],
  pfDeceased: ['کۆچی دوایی کردووە', 'Deceased'],
  pfBlacklisted: ['ڕاگیراو', 'Blacklisted'],
  pfCardValid: ['کارت بەرکارە تا {year}', 'Card valid to {year}'],
  pfCardExpired: ['کارت بەسەرچووە ({year})', 'Card expired ({year})'],
  pfNoCard: ['هێشتا کارتی بۆ چاپ نەکراوە', 'No card printed yet'],
  pfCardNoAccess: ['ڕێگەت نییە کارت چاپ بکەیت', 'You may not print membership cards'],
  pfLastChange: ['دوایین گۆڕانکاری', 'Last change'],

  // Card
  pfCardTitle: ['کارتی ئەندامێتی', 'Membership card'],
  pfCardsTitle: ['کارتی ئەندامێتی ({n} ئەندازیار)', 'Membership cards ({n} engineers)'],
  pfFront: ['ڕووی پێشەوە', 'Front'],
  pfBack: ['ڕووی دواوە', 'Back'],
  pfValidUntil: ['بەرکارە تا', 'Valid until'],
  pfValidHint: ['بە شێوەی بنەڕەت دوایین ساڵی پارەدراو', 'By default the last paid year'],
  pfLayout: ['چاپکردن لەسەر', 'Print on'],
  pfOneCard: ['کارتی PVC (یەک کارت)', 'PVC card printer (one card)'],
  pfA4Sheet: ['پەڕەی A4 (١٠ کارت)', 'A4 sheet (10 cards)'],
  pfBothSides: ['هەردوو ڕوو', 'Both sides'],
  pfCutMarks: ['هێڵی بڕین', 'Cut marks'],
  pfWarnNoPhoto: ['{n} ئەندازیار وێنەیان نییە', '{n} engineers have no photo'],
  pfWarnNoEn: ['{n} ئەندازیار ناوی ئینگلیزییان نییە', '{n} engineers have no English name'],
  pfWarnOwes: ['{n} ئەندازیار پارەی ساڵانەیان ماوە', '{n} engineers owe yearly fees'],
  pfPrint: ['چاپکردن', 'Print'],
  pfPage: ['پەڕە {n} لە {of}', 'Page {n} of {of}'],
  pfCardBackNote: ['ئەم کارتە موڵکی یەکێتی ئەندازیارانی کوردستانە. ئەگەر دۆزرایەوە تکایە بیگەڕێنەوە بۆ نزیکترین لق.', 'This card belongs to the Kurdistan Engineers Union. If found, please return it to the nearest branch.'],
  pfCardCheck: ['بۆ پشکنین QR کۆدەکە بخوێنەوە', 'Scan the QR code to check'],
  pfUnion: ['یەکێتی ئەندازیارانی کوردستان', 'Kurdistan Engineers Union'],
  pfMemberCard: ['ناسنامەی ئەندامێتی', 'Membership card'],
  pfKeuNo: ['ژمارەی ئەندامێتی', 'KEU no.'],
  pfRank: ['پلە', 'Rank'],
  pfField: ['بەش', 'Field'],
  pfBranch: ['لق', 'Branch'],
  pfIssued: ['دەرچوون', 'Issued'],
  pfCardsSelected: ['کارت بۆ ئەم پەڕەیە', 'Cards for this page'],
} as const;

export type PfKey = keyof typeof WORDS;

/** p('pfPhoto') in the current language; {name} parts are filled from vars. */
export function useProfileText() {
  const { lang } = useI18n();
  return (key: PfKey, vars?: Record<string, string | number>) => {
    let s: string = WORDS[key][lang === 'ku' ? 0 : 1];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  };
}

/** One word in a set language (the card prints both). */
export function profileWord(key: PfKey, lang: 'ku' | 'en') {
  return WORDS[key][lang === 'en' ? 1 : 0];
}
