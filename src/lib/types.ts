/** Shapes returned by the KEU API (hostkurd/keu-api, /api/v1). */
import type { AreaRates, TaxKind } from './areaTax';

export type Named = { id: number; name_ku: string; name_en: string | null };

export type Me = {
  id: number;
  name: string;
  email: string;
  role: { id: number; name_ku: string | null; name_en: string | null };
  permissions: string[];
  branch_id: number | null;
  job_title: string | null;
};

/** hold: asked for by the owner, no fee for whole years. frozen (by KEU) and suspended: the fee is counted. closed: opened again only with `bureaus.reopen`. */
export type BureauKind = 'active' | 'hold' | 'frozen' | 'suspended' | 'closed';

export type LookupEntry = Named & {
  sort_order: number;
  is_active: boolean;
  parent_id?: number | null;
  branch_id?: number | null;
  /** bureau-member-roles: the Head of Department role. */
  is_head?: boolean;
  /** bureau-types: every field of such a bureau must have a Head of Department (Consultant). */
  needs_head?: boolean;
  /** Bureau statuses: bureaus in it must renew every year (else not renewed). */
  must_renew?: boolean;
  /** Bureau statuses with their own rules; null for one staff added. */
  kind?: BureauKind | null;
  /** Project statuses: a project in it frees its supervision staff. */
  is_finished?: boolean;
  /** payment-types: who pays it (a project type needs a project). document-categories: whose files (null = all). */
  applies_to?: 'engineer' | 'bureau' | 'project' | null;
  /** payment-types: amount filled in on a new payment (2-decimal string), and its currency. */
  default_amount?: string | null;
  default_currency?: 'IQD' | 'USD' | null;
  /** document-categories: words that sort old documents into this type (comma separated). */
  keywords?: string | null;
  /** payment-types kept by the app: engineer_yearly, engineer_promotion. */
  system_key?: string | null;
  /** The id in the old system, for entries copied from it. */
  legacy_id?: number | null;
};

/** GET /lookups: every list by its URL name. */
export type Lookups = Record<LookupType, LookupEntry[]>;

export type LookupType =
  | 'branches' | 'cities' | 'nationalities' | 'universities' | 'fields' | 'engineer-ranks'
  | 'education-levels' | 'work-types' | 'work-times' | 'id-types' | 'languages' | 'organizations' | 'bureau-types' | 'bureau-statuses'
  | 'bureau-member-roles' | 'subscription-plans' | 'project-types' | 'project-statuses'
  | 'project-staff-roles' | 'payment-types' | 'document-categories';

export type EngineerRow = {
  id: number;
  keu_id: number;
  full_name: string;
  gender: number | null;
  phone: string | null;
  branch_id: number | null;
  city_id: number | null;
  field_id: number | null;
  sub_field_id: number | null;
  rank_id: number | null;
  deceased: boolean;
  deceased_on: string | null;
  blacklisted: boolean;
  /** Small copy of the photo for lists, when there is one. */
  photo_thumb_url?: string | null;
};

/** One degree of a person (their form can hold several). */
export type Degree = { education_level_id: number | null; department: string | null; graduation_year: number | null; university: string | null; country: string | null };
/** Papers of the pre-registration form. */
export type PaperKind = 'cert' | 'receipt' | 'iraq' | 'id' | 'signed' | 'other';

export type Engineer = EngineerRow & {
  first_name: string;
  second_name: string | null;
  third_name: string | null;
  last_name: string | null;
  birthdate: string | null;
  birthdate_estimated: boolean;
  blood_group: string | null;
  nationality_id: number | null;
  id_type_id: number | null;
  national_id: string | null;
  asaish_code: string | null;
  email: string | null;
  address: string | null;
  work_address: string | null;
  university_id: number | null;
  graduation_year: number | null;
  work_type_id: number | null;
  organization_id: number | null;
  join_date_suly: string | null;
  iraqi_id: string | null;
  join_date_iraq: string | null;
  languages: number[];
  languages_other: string | null;
  blacklist_reason: string | null;
  photo_document_id: number | null;
  /** The photo (a link that lasts 30 minutes), and its small copy for lists. */
  photo_url?: string | null;
  photo_thumb_url?: string | null;
  /** The full name in English letters (membership card, English letters). */
  name_en?: string | null;
  /** The newest printed membership card. */
  last_card?: { valid_until: number; printed_at: string } | null;
  degrees?: Degree[];
  /** The pre-registration form this engineer came from. */
  registration?: {
    id: number; form_no: string; approved_on: string | null; registered_at: string | null; committee_note: string | null;
    papers: { kind: PaperKind; note: string | null; doc_no: string | null; doc_date: string | null; document_id: number | null }[];
  } | null;
  created_at: string;
  updated_at: string | null;
};

export type BureauRef = { id: number; keu_id: number; name: string };

export type Membership = {
  id: number;
  bureau_id: number;
  engineer_id: number;
  role_id: number;
  work_time_id: number | null;
  is_head?: boolean;
  joined_on: string | null;
  left_on: string | null;
  current?: boolean;
  bureau: BureauRef | null;
};

export type Payment = {
  id: number;
  receipt_no: string | null;
  engineer_id: number | null;
  bureau_id: number | null;
  project_id: number | null;
  work_id: number | null;
  subscription_id: number | null;
  type_id: number;
  for_year: number | null;
  installment_no: number | null;
  amount: string;
  currency: 'IQD' | 'USD';
  paid_on: string;
  paid_by_name: string | null;
  note: string | null;
  voided: boolean;
  void_reason: string | null;
  voided_at: string | null;
  voided_by: number | null;
  created_at: string;
  created_by: number | null;
  /** Added by the API for lists and receipts. */
  payer: 'engineer' | 'bureau';
  payer_no: number | null;
  payer_name: string | null;
  project_code: string | null;
  project_name: string | null;
  created_by_name: string | null;
  voided_by_name: string | null;
  /** The last correction of this payment (Edit payment), if any. */
  correction?: { at: string; by_name: string | null; reason: string; old_amount: string } | null;
  /** Engineer yearly fee: the years this payment paid. */
  years?: number[] | null;
  /** What this payment paid for each of its years. */
  year_amounts?: Record<string, string> | null;
};

type CurrencySum = { currency: 'IQD' | 'USD'; total: string; count: number };

/** GET /payments/totals */
export type PaymentTotals = {
  payer: 'engineer' | 'bureau' | null;
  from: string | null;
  to: string | null;
  currencies: (CurrencySum & { by_type: { type_id: number; total: string; count: number }[] })[];
  by_user: { user_id: number | null; name: string | null; count: number; currencies: CurrencySum[] }[];
  by_payer: { engineer: number; bureau: number };
  voided: { count: number; currencies: CurrencySum[] };
};

export type Summary = {
  engineers: { total: number; living: number; deceased: number; blacklisted: number };
  bureaus: { total: number; by_status: { status_id: number | null; count: number }[]; owner_not_linked: number };
  projects: number;
  payments_this_year: {
    year: number;
    currencies: { currency: string; engineers: { count: number; total: string }; bureaus: { count: number; total: string } }[];
  };
};

/** An engineer as other records show it. */
export type EngineerRef = { keu_id: number; full_name: string };

export type SubscriptionStatus = 'paid' | 'partly_paid' | 'unpaid';

/** A bureau's subscription for one year, as the bureau list shows it. */
export type SubscriptionBrief = {
  id: number;
  year: number;
  currency: 'IQD' | 'USD';
  installments: number;
  amount_due: string;
  paid: string;
  remaining: string;
  status: SubscriptionStatus;
};

export type BureauRow = {
  id: number;
  keu_id: number;
  name: string;
  owner_engineer_id: number | null;
  owner_name: string | null;
  type_id: number;
  status_id: number;
  branch_id: number | null;
  phone: string | null;
  owner: EngineerRef | null;
  fields: number[];
  /** Bureau fields with no current Head of Department (always empty when the type needs none). */
  fields_without_head?: number[];
  /** The bureau's type needs a Head of Department in every field (Consultant). */
  needs_head?: boolean;
  subscription: SubscriptionBrief | null;
  /** Renewed (paid), partly paid, or not renewed (unpaid: also when the year isn't opened and the bureau's status must renew); null when it need not renew. */
  renewal?: SubscriptionStatus | null;
  /** On hold in the year shown: no fee. */
  on_hold?: boolean;
  /** Current members. */
  members_count?: number;
  created_at?: string;
};

/** heads: current members with a Head of Department role in this field (old data can have two). */
export type FieldHead = EngineerRef & { id: number; member_id: number };
export type BureauField = { field_id: number; head_engineer_id: number | null; head_engineer: EngineerRef | null; heads: FieldHead[] };

export type Bureau = Omit<BureauRow, 'fields' | 'subscription'> & {
  email: string | null;
  address: string | null;
  note: string | null;
  created_at: string;
  updated_at: string | null;
  fields: BureauField[];
  members_count: number;
};

/** The engineer of a bureau membership: work type (public / private sector) and field are the engineer's own. */
export type MemberEngineer = EngineerRef & {
  id: number;
  field_id: number | null;
  sub_field_id: number | null;
  work_type_id: number | null;
  phone: string | null;
  deceased: boolean;
};

export type BureauMember = {
  id: number;
  bureau_id: number;
  engineer_id: number;
  role_id: number;
  /** Part time / full time in this bureau. */
  work_time_id: number | null;
  joined_on: string | null;
  left_on: string | null;
  note: string | null;
  engineer: MemberEngineer | null;
  current: boolean;
  is_head: boolean;
  /** How many other bureaus the engineer currently works in. */
  other_bureaus: number;
  /** GET /bureau-members only. */
  bureau?: BureauRef | null;
};

export type Subscription = {
  id: number;
  bureau_id: number;
  year: number;
  plan_id: number | null;
  amount_due: string;
  currency: 'IQD' | 'USD';
  installments: number;
  note: string | null;
  paid: string;
  payments_count: number;
  remaining: string;
  installment_amount: string;
  status: SubscriptionStatus;
};

/** One work of a project: a tax with its own bureau and payments. The taxes are never added together. */
export type ProjectWork = {
  id: number;
  tax_kind: TaxKind;
  bureau: BureauRef;
  /** Since when this bureau has the work. */
  started_on: string | null;
  /** Only when this work has another area than the project. */
  size_m2: string | null;
  tax: string | null;
  currency: 'IQD' | 'USD';
  paid: string;
  remaining: string | null;
};

/** A work in GET /projects/{id}. */
export type ProjectWorkFull = ProjectWork & {
  /** Design and Design checking: the total price, and the prices the tax was calculated with (null when typed by hand). */
  tax_base: string | null;
  tax_rates: AreaRates | null;
  tax_reason: string | null;
  project_cost: string | null;
  supervision_fee: string | null;
  fee_rate: string | null;
  installments: number | null;
  payments_count: number;
  created_at: string;
  /** The bureaus that had this work before it moved, newest first. */
  past_bureaus: { bureau: BureauRef; from: string | null; to: string; note: string | null }[];
};

export type ProjectAttention = 'tax_due' | 'no_staff' | 'contract_expired';

/** A project, known by its permanent code (PROJ-0125): many projects share a name. */
export type ProjectRow = {
  id: number;
  code: string;
  name: string;
  type_id: number | null;
  status_id: number | null;
  owner_name: string;
  owner_phone: string | null;
  location: string | null;
  size_m2: string | null;
  start_date: string | null;
  end_date: string | null;
  created_at: string;
  staff_count: number;
  attention: ProjectAttention[];
  works: ProjectWork[];
};

/** A project without its numbers, in the lists of similar and possibly repeated projects. */
export type ProjectBrief = Omit<ProjectRow, 'staff_count' | 'attention' | 'owner_phone' | 'end_date'>;

export type ProjectEvent = {
  on: string;
  event: 'registered' | 'work_added' | 'work_moved' | 'staff_added' | 'staff_ended' | 'payment' | 'status' | 'joined';
  work?: TaxKind | null;
  bureau?: BureauRef;
  from_bureau?: BureauRef;
  engineer?: EngineerRef;
  role_id?: number;
  amount?: string;
  currency?: string;
  receipt_no?: string | null;
  status_id?: number;
  code?: string;
  note?: string | null;
};

/** GET /projects/{id}/qr */
export type ProjectQr = { project_id: number; code: string; check_code: string; verify_url: string; made_at: string | null };

/** Why an engineer cannot work for a bureau: they already work for another one. */
export type StaffConflict = { state: 'member_elsewhere' | 'staff_elsewhere'; bureau: BureauRef; project: { id: number; code: string; name: string } | null; since: string | null };

/** GET /engineers/{id}/staff-check */
export type StaffCheck = {
  state: 'free' | 'own_member' | 'already' | 'deceased' | StaffConflict['state'];
  bureau: BureauRef | null; project: { id: number; code: string; name: string } | null; since: string | null;
  /** The engineer's projects at this bureau. */
  projects: { id: number; code: string; name: string }[];
};

/** An engineer on a supervision project, by contract. Ended ones stay as history. */
export type ProjectStaff = {
  id: number; project_id: number; work_id: number; engineer_id: number; role_id: number; note: string | null;
  /** The agreed contract dates; null = not specified. */
  starts_on: string | null; ends_on: string | null;
  /** The day the work really ended. */
  ended_on: string | null;
  /** On the project now. */
  working: boolean;
  /** Still working after the contract end date. */
  expired: boolean;
  /** Also a member of the bureau they work for here. */
  member: boolean;
  /** Works for another bureau too (records from before the rules). */
  problem: StaffConflict | null;
  engineer: EngineerRef & { field_id: number | null; phone: string | null };
  project: { id: number; code: string; name: string };
  /** The bureau they work or worked for on this project. */
  bureau: BureauRef;
};

/** GET /projects/{id} */
export type Project = Omit<ProjectRow, 'staff_count' | 'works'> & {
  works: ProjectWorkFull[];
  note: string | null;
  updated_at: string | null;
  staff: ProjectStaff[];
  /** The codes of records joined into this project; they still open it. */
  joined_codes: string[];
  counts: { bureaus: number; bureaus_now: number; engineers: number; engineers_now: number; payments: number; days: number };
};

export type DocumentRow = {
  id: number;
  engineer_id: number | null;
  bureau_id: number | null;
  project_id: number | null;
  category_id: number | null;
  title: string | null;
  /** The number and date written on the paper itself (a certificate, a receipt). */
  doc_no?: string | null;
  doc_date?: string | null;
  original_name: string;
  s3_key: string;
  mime_type: string | null;
  size_bytes: number | null;
  /** Clockwise turn applied when shown: 0, 90, 180 or 270. */
  rotation: number;
  /** Pages of a PDF made in the app (scan or camera); null when not known. */
  page_count: number | null;
  note: string | null;
  created_at: string;
  created_by: number | null;
  created_by_name: string | null;
  /** Signed link for the preview and the viewer (30 minutes); images and PDFs only. */
  view_url: string | null;
  /** Signed link to the small thumbnail (about 20 KB), when there is one. */
  thumb_url: string | null;
  /** The image was edited; the original file can be restored. */
  has_original: boolean;
  edited_at: string | null;
  edited_by_name: string | null;
};

/** GET /engineers/{id}/bureau-history */
export type BureauEvent = {
  id: number;
  member_id: number;
  bureau_id: number;
  event: 'joined' | 'left' | 'rejoined' | 'role' | 'work_time' | 'dates';
  from_id: number | null;
  to_id: number | null;
  happened_on: string | null;
  note: string | null;
  created_at: string;
  by: string | null;
  bureau: BureauRef | null;
};

export type BureauHistory = {
  summary: { current: BureauRef[]; bureaus_count: number; total_days: number };
  memberships: (BureauMember & { days: number | null })[];
  /** Supervision projects; empty without supervision.view. */
  projects: ProjectStaff[];
  events: BureauEvent[];
};
