// One compact file of recent prices for every tracked stock, so the tape can
// show today's price and a trendline since each trade without loading a full
// quote file per row.
//   { TICKER: { p: price now, a: as-of ISO time, s: [[epochDay, close], ...] } }
// s holds a year of closes: every 5th trading day beyond the last 60, then daily.

const dayOf = (sec) => Math.floor(sec / 86400);

export function compactPrices(q, { days = 365, dailyTail = 60 } = {}) {
  const daily = (q?.daily ?? []).filter((x) => x[1] != null);
  if (!daily.length && q?.price == null) return null;
  const cutoff = dayOf(Date.now() / 1000) - days;
  const recent = daily.filter((x) => dayOf(x[0]) >= cutoff);
  const head = recent.slice(0, Math.max(0, recent.length - dailyTail)).filter((x, i) => i % 5 === 0);
  const tail = recent.slice(-dailyTail);
  const s = [...head, ...tail].map(([t, c]) => [dayOf(t), Number(Number(c).toPrecision(5))]);
  const p = q.price ?? s.at(-1)?.[1] ?? null;
  return { p: p != null ? Number(Number(p).toPrecision(6)) : null, a: q.asOf ?? null, s };
}
