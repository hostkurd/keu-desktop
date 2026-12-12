/** Digits and one decimal point, shown with thousands separators. */
export function formatAmount(raw: string): string {
  const clean = raw.replace(/[^\d.]/g, '');
  const [int, ...dec] = clean.split('.');
  const grouped = (int.replace(/^0+(?=\d)/, '') || (dec.length ? '0' : '')).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return dec.length ? `${grouped}.${dec.join('').slice(0, 2)}` : grouped;
}
