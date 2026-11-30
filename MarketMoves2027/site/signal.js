// Rule-based signal score for one tape event. Shared by the page (every row,
// instantly) and the fetcher (as input to the AI analysis). Pure: no I/O.
//
// The weights are heuristics drawn from well-known findings about disclosures:
// open-market insider purchases have historically been more informative than
// sales, clusters of insiders more than one, and activist 13D stakes more than
// passive 13G ones. They are a starting point for research, not a forecast.

export const STANCES = ['bearish', 'leans_bearish', 'neutral', 'leans_bullish', 'bullish'];
export const STANCE_LABEL = {
  bullish: 'Buy signal', leans_bullish: 'Leans buy', neutral: 'No clear signal', leans_bearish: 'Leans sell', bearish: 'Sell signal',
};
export const stanceOf = (score) => (score >= 35 ? 'bullish' : score >= 15 ? 'leans_bullish' : score > -15 ? 'neutral' : score > -35 ? 'leans_bearish' : 'bearish');

const DAY = 864e5;
const dayOf = (e) => Date.parse(String(e.tradeDate || e.time).slice(0, 10) + 'T12:00Z');
const isExec = (tags = []) => tags.some((t) => /chief|ceo|cfo|coo|president|chair|founder/i.test(t));
const usd = (v) => (v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);

/** Where the latest price sits in its one-year range (0 = low, 1 = high), from prices.json. */
export function yearPosition(q) {
  const vals = (q?.s ?? []).map((x) => x[1]).concat(q?.p ?? []);
  if (vals.length < 20) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  return hi > lo ? (q.p - lo) / (hi - lo) : null;
}

/**
 * @param e    the tape event
 * @param ctx  { events: every event for the same ticker, quote: prices.json entry or null }
 * @returns    { score: -100..100, stance, factors: [{ label, pts, why }] }
 */
export function scoreEvent(e, ctx = {}) {
  const f = [];
  // A sale under a 10b5-1 plan was scheduled months earlier, so its negative points count half.
  const planSell = e.source === 'form4' && e.plan && e.action === 'sell';
  const add = (pts, label, why) => { if (pts) f.push({ pts: planSell && pts < 0 ? Math.round(pts / 2) : pts, label, why }); };
  const others = (ctx.events ?? []).filter((x) => x.id !== e.id && x.ticker && x.ticker === e.ticker);
  const near = (x, days) => Math.abs(dayOf(x) - dayOf(e)) <= days * DAY;
  const q = ctx.quote ?? null;
  const tags = e.tags ?? [];

  if (e.source === 'form4') {
    const buy = e.action === 'buy';
    if (e.plan) f.push({ pts: buy ? -5 : 4, label: buy ? 'Pre-planned purchase (10b5-1)' : 'Pre-planned sale (10b5-1)', why: 'Set up months in advance, so it says less about the insider’s view today; other negative points count half.' });
    add(buy ? 30 : -8, buy ? 'Insider bought on the open market' : 'Insider sold on the open market',
      buy ? 'Insiders buy with their own cash for one main reason: they expect the stock to rise.' : 'Insiders sell for many reasons (taxes, diversification, planned sales), so a sale is a weak signal by itself.');
    if (isExec(tags)) add(buy ? 15 : -5, 'Top executive', 'The CEO, CFO, president or chair knows the business best.');
    else if (tags.includes('Director')) add(buy ? 8 : -2, 'Board director', 'Directors see the company’s plans and results before the public.');
    if (e.tenPct) add(buy ? 5 : -3, '10% owner', 'A holder of more than 10% is adding to or cutting a very large position.');
    if ((e.value ?? 0) >= 10e6) add(buy ? 12 : -4, `Very large (${usd(e.value)})`, 'Size shows conviction.');
    else if ((e.value ?? 0) >= 1e6) add(buy ? 8 : -2, `Large (${usd(e.value)})`, 'Size shows conviction.');
    const after = Number(/Holds ([\d,]+)/.exec(e.detail ?? '')?.[1]?.replace(/,/g, ''));
    if (Number.isFinite(after) && e.shares) {
      const before = buy ? after - e.shares : after + e.shares;
      const chg = before > 0 ? e.shares / before : null;
      if (buy && chg != null) add(chg >= 0.25 ? 12 : chg >= 0.1 ? 6 : 0, `Raised their holding ${Math.round(chg * 100)}%`, 'A big increase relative to what they already own.');
      if (!buy && chg != null) {
        if (after === 0) add(-14, 'Sold their entire holding', 'A full exit is a stronger statement than a trim.');
        else if (chg >= 0.25) add(-12, `Sold ${Math.round(chg * 100)}% of their holding`, 'A large cut relative to what they own.');
        else if (chg >= 0.1) add(-6, `Sold ${Math.round(chg * 100)}% of their holding`, 'A meaningful cut relative to what they own.');
        else if (chg < 0.05) add(4, `Sold only ${Math.max(1, Math.round(chg * 100))}% of their holding`, 'A small trim looks routine.');
      }
    }
    const same = new Set(others.filter((x) => x.source === 'form4' && x.action === e.action && near(x, 30) && x.actor !== e.actor).map((x) => x.actor));
    if (buy && same.size >= 2) add(15, `${same.size} other insiders also bought within 30 days`, 'Several insiders buying together is one of the stronger patterns.');
    else if (buy && same.size === 1) add(7, 'Another insider also bought within 30 days', 'Two insiders buying is more convincing than one.');
    else if (!buy && same.size >= 3) add(-8, `${same.size} other insiders also sold within 30 days`, 'Broad selling across insiders is worth noting.');
    const opposite = others.filter((x) => x.source === 'form4' && x.action !== e.action && near(x, 30)).length;
    if (opposite) add(buy ? -5 : 4, `${opposite} insider ${buy ? 'sale' : 'purchase'}${opposite > 1 ? 's' : ''} the other way within 30 days`, 'Insiders disagree, which weakens the signal.');
    if (q?.p && e.price) {
      const move = q.p / e.price - 1;
      if (buy && move <= -0.05) add(5, `Stock is ${Math.round(-move * 100)}% below the insider’s price`, 'You could buy for less than the insider paid.');
      if (buy && move >= 0.2) add(-6, `Stock is already up ${Math.round(move * 100)}% since`, 'Part of the move may already have happened.');
    }
    const pos = yearPosition(q);
    if (buy && pos != null && pos <= 0.25) add(6, 'Bought near the one-year low', 'Insiders buying into weakness has been a better signal than buying strength.');
  } else if (e.source === 'sched13') {
    const exit = e.pct != null && e.pct < 5;
    if (exit) add(-10, `Stake fell to ${e.pct}%`, 'Dropping under 5% usually means the holder has been selling.');
    else if (e.activist && !e.amendment) add(22, 'New activist stake (13D)', 'An investor crossed 5% and may push for changes; such stakes have often been followed by gains.');
    else if (e.activist) add(6, 'Activist updated a 13D', 'The stake or plans changed; the filing says how.');
    else if (!e.amendment) add(4, 'New passive stake (13G)', 'A fund crossed 5% without plans to influence the company.');
    if (!exit && e.pct >= 15) add(4, `Holds ${e.pct}% of the company`, 'A very large position.');
  } else if (e.source === 'etf') {
    const kind = tags[0];
    add({ 'New position': 12, Added: 8, Trimmed: -6, Exited: -10 }[kind] ?? 0, `ARK ${String(kind ?? '').toLowerCase()}`, 'An active manager changed its position; it reports every day, so this is current.');
    if ((e.value ?? 0) >= 10e6) add(e.action === 'buy' ? 4 : -3, `Large (${usd(e.value)})`, 'Size shows conviction.');
  } else if (e.source === '13f') {
    const kind = e.kind ?? tags[0];
    add({ 'New position': 10, Added: 6, Trimmed: -4, Exited: -8 }[kind] ?? 0, `Fund ${String(kind ?? '').toLowerCase()} (13F)`, 'A large manager changed its holding last quarter. The data is up to 45 days old when filed.');
    if ((e.value ?? 0) >= 500e6) add(e.action === 'buy' ? 5 : -4, `Very large (${usd(e.value)})`, 'Size shows conviction.');
  } else if (e.source === 'offex') {
    add(0, '', '');
    if (e.shortPct != null && e.shortPct >= 0.6) add(-6, `${Math.round(e.shortPct * 100)}% of the volume was short`, 'A short share well above half leans toward selling pressure.');
    if (e.shortPct != null && e.shortPct <= 0.25) add(3, `Only ${Math.round(e.shortPct * 100)}% of the volume was short`, 'A low short share leans slightly toward buying.');
    f.push({ pts: 0, label: `Off-exchange volume ${e.ratio ? e.ratio.toFixed(1) + '×' : 'well above'} normal`, why: 'Heavy trading away from exchanges shows institutions are active, but not which way.' });
  } else if (e.source === 'options') {
    add(e.action === 'call' ? 10 : -10, e.action === 'call' ? 'Large call purchase' : 'Large put purchase', 'A big options bet, though it may be a hedge.');
  }

  // Wider picture on the same stock over 90 days, whatever the event type.
  const ins = others.filter((x) => x.source === 'form4' && near(x, 90));
  const b = ins.filter((x) => x.action === 'buy').reduce((s, x) => s + (x.value ?? 0), 0);
  const s = ins.filter((x) => x.action === 'sell').reduce((t, x) => t + (x.value ?? 0), 0);
  if (e.source !== 'form4' && b + s > 0) {
    if (b > 2 * s && b >= 1e6) add(8, `Insiders bought ${usd(b)} net over 90 days`, 'Insider buying backs up this event.');
    if (s > 5 * Math.max(b, 1) && s >= 10e6) add(-5, `Insiders sold ${usd(s)} over 90 days`, 'Heavy insider selling in the background.');
  }
  if (e.source !== 'sched13' && others.some((x) => x.source === 'sched13' && x.activist && !x.amendment && near(x, 90))) add(8, 'An activist took a new stake within 90 days', 'A 13D filer is involved in this stock.');

  const score = Math.max(-100, Math.min(100, Math.round(f.reduce((t, x) => t + x.pts, 0))));
  return { score, stance: stanceOf(score), factors: f.filter((x) => x.label).sort((a, c) => Math.abs(c.pts) - Math.abs(a.pts)) };
}
