// FINRA daily short-sale volume files (Reg SHO): for every stock, the volume
// reported to FINRA's off-exchange facilities that day, which covers dark
// pools (ATSs) and broker internalization, and how much of it was short.
// Free, published the next morning, anonymous: totals only, no buyers or sellers.
//   https://cdn.finra.org/equity/regsho/daily/CNMSshvolYYYYMMDD.txt

export const shoUrl = (ymd) => `https://cdn.finra.org/equity/regsho/daily/CNMSshvol${ymd.replace(/-/g, '')}.txt`;
export const FINRA_PAGE = 'https://www.finra.org/finra-data/browse-catalog/short-sale-volume-data/daily-short-sale-volume-files';

/** "Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market" -> Map(symbol -> [total, short]). */
export function parseSho(text) {
  const rows = new Map();
  let date = null;
  const lines = String(text).split(/\r?\n/);
  const head = (lines[0] ?? '').split('|').map((h) => h.trim().toLowerCase());
  const ix = { date: head.indexOf('date'), sym: head.indexOf('symbol'), short: head.indexOf('shortvolume'), total: head.indexOf('totalvolume') };
  if (ix.sym < 0 || ix.total < 0) throw new Error('unexpected FINRA file header');
  for (const line of lines.slice(1)) {
    const c = line.split('|');
    if (c.length < 5 || !/^\d{8}$/.test(c[ix.date])) continue; // trailing record count
    date ??= `${c[ix.date].slice(0, 4)}-${c[ix.date].slice(4, 6)}-${c[ix.date].slice(6, 8)}`;
    const total = Math.round(Number(c[ix.total])), short = Math.round(Number(c[ix.short]));
    if (Number.isFinite(total) && total > 0) rows.set(c[ix.sym].trim(), [total, Number.isFinite(short) ? short : 0]);
  }
  return { date, rows };
}

/**
 * Add one day to the rolling history (vol[symbol] = { d: last date, t: totals, s: shorts },
 * newest last, at most `keep` days) and return that day's spikes: off-exchange volume at
 * least `ratio` times the average of the previous days (needs `minDays` of history).
 */
export function ingestDay(vol, date, rows, { keep = 20, minDays = 10, ratio = 3, minShares = 200_000 } = {}) {
  const spikes = [];
  for (const [sym, [total, short]] of rows) {
    const h = (vol[sym] ??= { d: null, t: [], s: [] });
    if (h.d && h.d >= date) continue; // already counted
    if (h.t.length >= minDays && total >= minShares) {
      const avg = h.t.reduce((a, b) => a + b, 0) / h.t.length;
      if (avg > 0 && total / avg >= ratio) spikes.push({ sym, date, total, short, avg: Math.round(avg), ratio: total / avg });
    }
    h.t.push(total); h.s.push(short); h.d = date;
    if (h.t.length > keep) { h.t.shift(); h.s.shift(); }
  }
  return spikes;
}

/** Drop symbols not seen since `since` (delisted, renamed). */
export function pruneVol(vol, since) {
  for (const [sym, h] of Object.entries(vol)) if (!h.d || h.d < since) delete vol[sym];
}

/** Weekdays from `from` (exclusive) through `to` (inclusive), as YYYY-MM-DD. */
export function weekdaysBetween(from, to) {
  const out = [];
  for (let t = Date.parse(from + 'T12:00Z') + 864e5; t <= Date.parse(to + 'T12:00Z'); t += 864e5) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/**
 * A spike -> a tape event. `price` is a recent close, used only to size the day in
 * dollars (approximate), so the event has no trade price of its own.
 */
export function spikeEvent(s, { name = null, price = null } = {}) {
  const shortPct = s.total ? s.short / s.total : null;
  return {
    id: `ox:${s.date}:${s.sym}`,
    source: 'offex',
    time: `${s.date}T23:00:00Z`,
    tradeDate: s.date,
    ticker: s.sym,
    company: name ?? null,
    actor: 'Off-exchange volume',
    action: 'spike',
    shares: s.total,
    price: null,
    refPrice: price,
    value: price ? s.total * price : null,
    ratio: Number(s.ratio.toFixed(2)),
    avg: s.avg,
    shortPct: shortPct != null ? Number(shortPct.toFixed(3)) : null,
    tags: [`${s.ratio.toFixed(1)}× normal`, ...(shortPct != null ? [`${Math.round(shortPct * 100)}% short`] : [])],
    detail: `20-day average ${s.avg.toLocaleString('en-US')}`,
    url: FINRA_PAGE,
  };
}
