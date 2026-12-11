/**
 * Text for searching: Arabic and Kurdish spellings of the same letter count
 * as one (ي ى/ی, ك/ک, ة ه/ە, Arabic-Indic digits/0-9), case and spaces ignored.
 * The API does the same on its side for list searches.
 */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ةه]/g, 'ە')
    .replace(/‌/g, '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Initials for an avatar: the first letter of the name. */
export function initial(name: string | null | undefined): string {
  return (name ?? '').trim().charAt(0) || '?';
}
