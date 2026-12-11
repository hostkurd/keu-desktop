/** Shapes returned by the KEU API (hostkurd/keu-api, /api/v1). */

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

export type LookupEntry = Named & {
  sort_order: number;
  is_active: boolean;
  parent_id?: number | null;
  branch_id?: number | null;
};

/** GET /lookups: every list by its URL name. */
export type Lookups = Record<LookupType, LookupEntry[]>;

export type LookupType =
  | 'branches' | 'cities' | 'nationalities' | 'universities' | 'fields' | 'engineer-ranks'
  | 'work-types' | 'id-types' | 'languages' | 'organizations' | 'bureau-types' | 'bureau-statuses'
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
};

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
  created_at: string;
  updated_at: string | null;
};

export type BureauRef = { id: number; keu_id: number; name: string };

export type Membership = {
  id: number;
  bureau_id: number;
  engineer_id: number;
  role_id: number;
  work_type_id: number | null;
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
