import type { LookupType } from './types';

/**
 * The permission needed to add or change the entries of each lookup list
 * (keu-api LookupsController::PERMISSIONS). Everyone signed in can read them.
 */
export const LIST_PERMISSIONS: Record<LookupType, string> = {
  branches: 'lists.places', cities: 'lists.places',
  nationalities: 'lists.nationalities', universities: 'lists.universities', fields: 'lists.fields',
  'engineer-ranks': 'lists.ranks', 'education-levels': 'lists.education-levels', 'work-types': 'lists.work-types', 'work-times': 'lists.work-times',
  'id-types': 'lists.id-types', languages: 'lists.languages', organizations: 'lists.organizations',
  'bureau-types': 'lists.bureau-types', 'bureau-statuses': 'lists.bureau-statuses',
  'bureau-member-roles': 'lists.member-roles', 'subscription-plans': 'lists.plans',
  'project-types': 'lists.project-types', 'project-statuses': 'lists.project-statuses',
  'project-staff-roles': 'lists.staff-roles', 'payment-types': 'lists.payment-types',
  'document-categories': 'lists.document-types',
};

/** Every list permission, once each. */
export const ALL_LIST_PERMISSIONS = Array.from(new Set(Object.values(LIST_PERMISSIONS)));
