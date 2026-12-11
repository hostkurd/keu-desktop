import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * Kurdish (Sorani, right to left) is the main language, English the second.
 * Kurdish texts are machine-written: have a native speaker check them.
 */
export type Lang = 'ku' | 'en';

const ku = {
  appName: 'یەکێتی ئەندازیارانی کوردستان',
  appShort: 'سیستەمی یەکێتی',
  signIn: 'چوونەژوورەوە',
  signOut: 'چوونەدەرەوە',
  email: 'ئیمەیڵ یان ناوی بەکارهێنەر',
  password: 'وشەی نهێنی',
  server: 'ناونیشانی سێرڤەر',
  serverHint: 'تەنها ئەگەر بەڕێوەبەری سیستەم داوای کرد بیگۆڕە',
  wrongLogin: 'ئیمەیڵ یان وشەی نهێنی هەڵەیە',
  networkError: 'پەیوەندی بە سێرڤەرەوە نەکرا. ئینتەرنێتەکەت بپشکنە.',
  dashboard: 'سەرەکی',
  engineers: 'ئەندازیاران',
  bureaus: 'نووسینگەکان',
  projects: 'پرۆژەکانی سەرپەرشتی',
  payments: 'پارەدانەکان',
  reports: 'ڕاپۆرتەکان',
  users: 'بەکارهێنەران',
  roles: 'ڕۆڵەکان',
  lookups: 'لیستەکان',
  activity: 'تۆماری چالاکی',
  comingSoon: 'ئەم بەشە لە قۆناغی داهاتوودا دروست دەکرێت.',
  search: 'گەڕان',
  searchEngineers: 'ناو، ژمارەی ئەندامێتی یان تەلەفۆن',
  all: 'هەموو',
  add: 'زیادکردن',
  edit: 'دەستکاری',
  save: 'پاشەکەوتکردن',
  cancel: 'پاشگەزبوونەوە',
  delete: 'سڕینەوە',
  back: 'گەڕانەوە',
  saved: 'پاشەکەوت کرا',
  deleted: 'سڕایەوە',
  confirmDelete: 'دڵنیایت لە سڕینەوە؟',
  noResults: 'هیچ ئەنجامێک نییە',
  loading: 'چاوەڕێ بکە…',
  total: 'کۆی گشتی',
  error: 'هەڵەیەک ڕوویدا',
  noPermission: 'مۆڵەتی ئەم بەشەت نییە',
  keuId: 'ژمارەی ئەندامێتی',
  fullName: 'ناوی تەواو',
  firstName: 'ناو',
  secondName: 'ناوی باوک',
  thirdName: 'ناوی باپیر',
  lastName: 'نازناو',
  gender: 'ڕەگەز',
  male: 'نێر',
  female: 'مێ',
  birthdate: 'بەرواری لەدایکبوون',
  birthdateEstimated: 'تەنها ساڵەکە زانراوە',
  bloodGroup: 'گرووپی خوێن',
  nationality: 'نەتەوە',
  idType: 'جۆری ناسنامە',
  nationalId: 'ژمارەی ناسنامە',
  asaishCode: 'کۆدی ئاسایش',
  phone: 'تەلەفۆن',
  address: 'ناونیشان',
  city: 'شار',
  branch: 'لق',
  university: 'زانکۆ',
  field: 'بەش',
  subField: 'پسپۆڕی',
  graduationYear: 'ساڵی دەرچوون',
  rank: 'پلە',
  workType: 'جۆری کار',
  organization: 'دامەزراوە',
  joinDateSuly: 'بەرواری بوونە ئەندام',
  iraqiId: 'ژمارەی ئەندامێتی عێراق',
  joinDateIraq: 'بەرواری ئەندامێتی عێراق',
  languages: 'زمانەکان',
  languagesOther: 'زمانی تر',
  deceased: 'کۆچی دوایی کردووە',
  deceasedOn: 'بەرواری کۆچی دوایی',
  blacklisted: 'لیستی ڕەش',
  blacklistReason: 'هۆکاری لیستی ڕەش',
  personal: 'زانیاری کەسی',
  contact: 'پەیوەندی',
  education: 'خوێندن و کار',
  membership: 'ئەندامێتی',
  status: 'دۆخ',
  addEngineer: 'زیادکردنی ئەندازیار',
  editEngineer: 'دەستکاریکردنی ئەندازیار',
  engineer: 'ئەندازیار',
  engineerBureaus: 'نووسینگەکانی',
  owns: 'خاوەنی',
  worksIn: 'کار دەکات لە',
  worked: 'پێشتر',
  current: 'ئێستا',
  role: 'ڕۆڵ',
  joinedOn: 'بەرواری دەستپێکردن',
  leftOn: 'بەرواری جێهێشتن',
  amount: 'بڕ',
  paidOn: 'بەرواری پارەدان',
  forYear: 'بۆ ساڵی',
  receiptNo: 'ژمارەی پسوولە',
  type: 'جۆر',
  voided: 'هەڵوەشاوە',
  living: 'لە ژیاندا',
  owner: 'خاوەن',
  ownerNotLinked: 'خاوەنیان نەبەستراوە',
  thisYearPayments: 'پارەدانەکانی ئەمساڵ',
  language: 'English',
  required: 'پێویستە',
} as const;

export type Key = keyof typeof ku;

const en: Record<Key, string> = {
  appName: 'Kurdistan Engineers Union',
  appShort: 'KEU System',
  signIn: 'Sign in',
  signOut: 'Sign out',
  email: 'Email or user name',
  password: 'Password',
  server: 'Server address',
  serverHint: 'Change only if the system administrator asks you to',
  wrongLogin: 'Wrong email or password',
  networkError: 'Could not reach the server. Check the internet connection.',
  dashboard: 'Home',
  engineers: 'Engineers',
  bureaus: 'Bureaus',
  projects: 'Supervision projects',
  payments: 'Payments',
  reports: 'Reports',
  users: 'Users',
  roles: 'Roles',
  lookups: 'Lists',
  activity: 'Activity log',
  comingSoon: 'This section comes in the next stage.',
  search: 'Search',
  searchEngineers: 'Name, KEU number or phone',
  all: 'All',
  add: 'Add',
  edit: 'Edit',
  save: 'Save',
  cancel: 'Cancel',
  delete: 'Delete',
  back: 'Back',
  saved: 'Saved',
  deleted: 'Deleted',
  confirmDelete: 'Are you sure you want to delete?',
  noResults: 'No results',
  loading: 'Loading…',
  total: 'Total',
  error: 'Something went wrong',
  noPermission: 'You do not have access to this section',
  keuId: 'KEU number',
  fullName: 'Full name',
  firstName: 'First name',
  secondName: "Father's name",
  thirdName: "Grandfather's name",
  lastName: 'Family name',
  gender: 'Gender',
  male: 'Male',
  female: 'Female',
  birthdate: 'Birth date',
  birthdateEstimated: 'Only the year is known',
  bloodGroup: 'Blood group',
  nationality: 'Nationality',
  idType: 'ID type',
  nationalId: 'ID number',
  asaishCode: 'Asaish code',
  phone: 'Phone',
  address: 'Address',
  city: 'City',
  branch: 'Branch',
  university: 'University',
  field: 'Field',
  subField: 'Specialisation',
  graduationYear: 'Graduation year',
  rank: 'Rank',
  workType: 'Work type',
  organization: 'Organisation',
  joinDateSuly: 'Joined KEU',
  iraqiId: 'Iraqi union number',
  joinDateIraq: 'Joined Iraqi union',
  languages: 'Languages',
  languagesOther: 'Other languages',
  deceased: 'Deceased',
  deceasedOn: 'Date of death',
  blacklisted: 'Blacklisted',
  blacklistReason: 'Blacklist reason',
  personal: 'Personal',
  contact: 'Contact',
  education: 'Education and work',
  membership: 'Membership',
  status: 'Status',
  addEngineer: 'Add engineer',
  editEngineer: 'Edit engineer',
  engineer: 'Engineer',
  engineerBureaus: 'Bureaus',
  owns: 'Owner of',
  worksIn: 'Works in',
  worked: 'Before',
  current: 'Now',
  role: 'Role',
  joinedOn: 'Joined',
  leftOn: 'Left',
  amount: 'Amount',
  paidOn: 'Paid on',
  forYear: 'For year',
  receiptNo: 'Receipt no.',
  type: 'Type',
  voided: 'Void',
  living: 'Living',
  owner: 'Owner',
  ownerNotLinked: 'Owner not linked',
  thisYearPayments: "This year's payments",
  language: 'کوردی',
  required: 'Required',
};

const dictionaries: Record<Lang, Record<Key, string>> = { ku, en };

type I18n = {
  lang: Lang;
  dir: 'rtl' | 'ltr';
  t: (key: Key) => string;
  setLang: (lang: Lang) => void;
  /** The name of a lookup entry or role in the current language (Kurdish when there is no English). */
  name: (entry: { name_ku: string; name_en?: string | null } | null | undefined) => string;
  number: (value: number | string) => string;
};

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('keu.lang') === 'en' ? 'en' : 'ku'));
  const dir = lang === 'ku' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = lang === 'ku' ? 'ckb' : 'en';
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((next: Lang) => {
    localStorage.setItem('keu.lang', next);
    setLangState(next);
  }, []);

  const value = useMemo<I18n>(() => {
    // Western digits in both languages: KEU numbers and amounts are written that way in the union.
    const formatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
    return {
      lang,
      dir,
      setLang,
      t: (key) => dictionaries[lang][key],
      name: (entry) => (entry ? (lang === 'en' && entry.name_en ? entry.name_en : entry.name_ku) : ''),
      number: (v) => formatter.format(typeof v === 'string' ? Number(v) : v),
    };
  }, [lang, dir, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n outside I18nProvider');
  return value;
}
