import type { Key } from './i18n';

/**
 * The API's validation messages are English ("first_name is Required."). The
 * common ones are shown in the app's language; anything else is shown as sent.
 */
const PATTERNS: [RegExp, Key][] = [
  [/is required/i, 'errRequired'],
  [/already used by another engineer/i, 'errTakenEngineer'],
  [/already used by/i, 'errTaken'],
  [/must be an? (integer|number)/i, 'errNumber'],
  [/(not a valid|is not valid|must be a valid) (date|.*date)/i, 'errDate'],
  [/email/i, 'errEmail'],
];

export function fieldError(message: string, t: (key: Key) => string): string {
  for (const [pattern, key] of PATTERNS) if (pattern.test(message)) return t(key);
  return message;
}
