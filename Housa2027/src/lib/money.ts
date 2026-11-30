const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const money = (n: number) => usd.format(Math.round(n));
/**
 * Short dollars: $940K, $1.1M. Written by hand because Intl's compact notation differs between Node and browsers
 * ("$940.0K" vs "$940K"), which breaks server-rendered pages.
 */
export const moneyCompact = (n: number) => {
  const sign = n < 0 ? '-' : '', a = Math.abs(n);
  const short = (v: number, unit: string) => {
    const r = Math.round(v * 10) / 10;
    return sign + '$' + (r >= 100 ? Math.round(v) : Number.isInteger(r) ? r : r.toFixed(1)) + unit;
  };
  if (a >= 999_950_000) return short(a / 1e9, 'B');
  if (a >= 999_950) return short(a / 1e6, 'M');
  if (a >= 999.5) return short(a / 1e3, 'K');
  return sign + '$' + Math.round(a);
};
/** Round to a friendly number for "about $X" headlines. */
export const about = (n: number) => money(Math.round(n / 1000) * 1000);
export const pct = (n: number, digits = 2) => `${Number(n.toFixed(digits))}%`;
