/** Shapes of the Admin API answers (keu-api: /users, /roles, /permissions, /activity). */

export type StaffUser = {
  id: number;
  full_name: string;
  login: string | null;
  email: string;
  role: { id: number; name_ku: string | null; name_en: string | null };
  status: 0 | 1;
  branch_id: number | null;
  job_title: string | null;
  phone: string | null;
  last_sign_in: string | null;
};

export type Role = {
  id: number;
  name_ku: string;
  name_en: string | null;
  description: string | null;
  level: number;
  can_sign_in: boolean;
  locked: boolean;
  /** Names such as "engineers.view", a group wildcard "engineers.*", or "*". */
  permissions: string[];
  users: number;
};

/** group: first part of the name (for "group.*"); area: the roles-screen heading it is shown under. */
export type Permission = { name: string; group: string; area?: string; label_ku: string; label_en: string };

export type ActivityRow = {
  id: number;
  user_id: number | null;
  user_name: string | null;
  action: string;
  subject_type: string | null;
  subject_id: number | null;
  changes: Record<string, { old: unknown; new: unknown }> | null;
  ip_address: string | null;
  created_at: string;
};

/** Does a role's permission list grant this permission? */
export function grants(list: string[], permission: string): boolean {
  return list.some((p) => p === '*' || p === permission || (p.endsWith('.*') && permission.startsWith(p.slice(0, -1))));
}
