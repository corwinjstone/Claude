// Filer profiles: every significant trade by one person or fund, keyed by the
// SEC's permanent filer ID (CIK), so the same filer is recognised across
// companies, years and name spellings. Stored as 100 shard files
// (people/<cik % 100>.json) so the page loads one small file per profile.

export const shardOf = (cik) => Number(cik) % 100;

/** The roles an owner holds at one company, from a filing's relationship flags. */
export function roleOf(o) {
  return [o.tenPct && '10% owner', o.director && 'Director', o.officer && (o.title || 'Officer')].filter(Boolean).join(', ');
}

/**
 * Add tape events to the shards. A row is
 *   [date, ticker, company, action, shares, price, value, accession, pct]
 * with action "buy", "sell", "13D" or "13G". Each filer also keeps a name and,
 * per ticker, the latest role. Rows are deduplicated by accession + action.
 */
export function addToPeople(shards, events, { minValue = 500_000, tenPctMin = 250_000, since = '0000-00-00' } = {}) {
  let added = 0;
  for (const e of events) {
    const date = String(e.tradeDate || e.time || '').slice(0, 10);
    if (!e.owners?.length || date < since) continue;
    const stake = e.source === 'sched13';
    if (!stake && !((e.source === 'form4' || e.source === '13f') && (e.value ?? 0) >= (e.tenPct ? tenPctMin : minValue))) continue;
    const action = stake ? (e.activist ? '13D' : '13G') : e.action;
    const acc = e.acc ?? String(e.id).split(':')[1] ?? e.id; // 13F events carry their filing number
    for (const o of e.owners) {
      if (!o.cik) continue;
      const cik = String(Number(o.cik));
      const shard = (shards[shardOf(cik)] ??= {});
      const p = (shard[cik] ??= { n: o.name, r: {}, t: [] });
      if (o.name && o.name.length >= (p.n?.length ?? 0)) p.n = o.name;
      if (e.ticker && o.role) p.r[e.ticker] = o.role;
      if (p.t.some((r) => r[7] === acc && r[3] === action && r[1] === (e.ticker ?? null))) continue; // one 13F filing covers many stocks
      p.t.push([date, e.ticker ?? null, e.company ?? null, action, e.shares ?? null, e.price ? Number(e.price.toFixed(4)) : null, e.value != null ? Math.round(e.value) : null, acc, e.pct ?? null]);
      added++;
    }
  }
  return added;
}

/** Drop rows older than `since`, sort newest first, drop empty filers. */
export function prunePeople(shards, since) {
  for (const shard of Object.values(shards)) {
    for (const [cik, p] of Object.entries(shard)) {
      p.t = p.t.filter((r) => r[0] >= since).sort((a, b) => b[0].localeCompare(a[0]));
      if (!p.t.length) delete shard[cik];
    }
  }
}
