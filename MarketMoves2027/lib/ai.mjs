// AI analysis of one tape event, written by Claude during the scheduled update.
// The model sees only the facts collected by this dashboard (no web access)
// and returns a structured view: stance, confidence, and the case each way.

import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { scoreEvent, yearPosition, STANCES } from '../site/signal.js';

export const AnalysisSchema = z.object({
  stance: z.enum(STANCES),
  confidence: z.enum(['low', 'medium', 'high']),
  headline: z.string(),
  summary: z.string(),
  bull: z.array(z.string()),
  bear: z.array(z.string()),
  watch: z.array(z.string()),
});

export const SYSTEM = `You write short, sober analyses of institutional and insider trading disclosures for a personal market dashboard. Its owner uses them as one research input when deciding whether a stock deserves a closer look.

For each disclosure you receive a JSON object of facts the dashboard has collected: the event, a rule-based signal score with its factors, other recent disclosures on the same stock, price history, and financials where available. Judge what this disclosure suggests about the stock's direction over roughly the next 3 to 12 months.

Work only from the facts given. You have no access to news, so do not mention or guess at earnings dates, products, lawsuits, deals or anything else that is not in the input. If the facts are thin, say so and lower your confidence; most single disclosures deserve low or medium confidence.

Things that matter when weighing a disclosure:
- Open-market insider purchases are more informative than sales. Insiders sell for taxes, diversification and pre-arranged plans.
- Several insiders trading the same way, senior executives, and trades that are large relative to the person's existing holding all carry more weight.
- A new 13D is an investor who may push for change; a 13G is passive. A stake reported below 5% usually means the holder has been selling.
- Off-exchange volume spikes show institutions are active but not which way.
- A trade marked pre_planned_10b5_1 was scheduled months in advance under a trading plan; it says little about the insider's current view.
- 13F fund moves are quarter-end snapshots filed up to 45 days later; one fund's change is weak evidence, many funds moving the same way is stronger.
- Valuation and price trend are context: a purchase after a steep fall reads differently from one near a high, and a sale after a big run-up is often profit-taking.
- You may disagree with the rule-based score when the facts warrant it; say why.

Output fields:
- stance: your overall read of the stock from this disclosure and its context.
- confidence: how much weight the evidence can bear.
- headline: one plain sentence, under 110 characters, stating the read.
- summary: 2 to 4 sentences explaining it for a smart reader who is not a finance professional. Refer to people by their role and name as given.
- bull: up to 3 short points supporting a rise. bear: up to 3 supporting a fall. Leave either empty if there is no honest point to make.
- watch: up to 3 concrete things the owner should check before acting (for example the next filing by this insider, whether other insiders follow, the price level paid).

Write in plain English with specific figures from the input. This is analysis for the owner's own research, so give a clear view instead of hedging every sentence, and do not add disclaimers; the dashboard shows its own.`;

const pctChange = (now, then) => (now && then ? Number(((now / then - 1) * 100).toFixed(1)) : null);

/** The compact fact sheet the model sees for one event. */
export function buildFacts(e, { events = [], quote = null, full = null, profile = null } = {}) {
  const same = events.filter((x) => x.ticker && x.ticker === e.ticker);
  const signal = scoreEvent(e, { events: same, quote });
  const s = quote?.s ?? [];
  const today = s.at(-1)?.[0];
  const closeAgo = (days) => [...s].reverse().find(([d]) => today - d >= days)?.[1] ?? null;
  const f = full?.fundamentals;
  const pe = f?.ttm?.eps > 0 && quote?.p ? Number((quote.p / f.ttm.eps).toFixed(1)) : null;
  const pos = yearPosition(quote);
  return {
    event: {
      type: { form4: 'Form 4 insider trade', sched13: e.activist ? 'Schedule 13D (activist stake)' : 'Schedule 13G (passive stake)', etf: 'Active ETF daily holdings change', offex: 'FINRA off-exchange volume spike', '13f': 'Form 13F quarterly fund holdings change', darkpool: 'Dark pool print', options: 'Options flow' }[e.source] ?? e.source,
      ticker: e.ticker, company: e.company, who: e.actor, roles: e.tags, action: e.action,
      trade_date: e.tradeDate ?? null, disclosed: String(e.time).slice(0, 10),
      shares: e.shares ?? null, price: e.price ?? null, value_usd: e.value != null ? Math.round(e.value) : null,
      stake_pct: e.pct ?? null, amended: e.amendment ?? null, holding_note: e.detail || null,
      pre_planned_10b5_1: e.source === 'form4' ? !!e.plan : null, fund_move: e.source === '13f' ? e.kind ?? null : null,
      volume_vs_20d_avg: e.ratio ?? null, short_share: e.shortPct ?? null,
    },
    rule_based_signal: { score: signal.score, stance: signal.stance, factors: signal.factors.map((x) => `${x.pts > 0 ? '+' : ''}${x.pts} ${x.label}`) },
    other_disclosures_same_stock: same.filter((x) => x.id !== e.id).slice(0, 15).map((x) => ({
      date: String(x.tradeDate || x.time).slice(0, 10), source: x.source, who: x.actor, roles: x.tags, action: x.action,
      value_usd: x.value != null ? Math.round(x.value) : null, stake_pct: x.pct ?? null,
    })),
    price: quote?.p ? {
      now: quote.p,
      change_since_event_pct: e.price ? pctChange(quote.p, e.price) : null,
      change_1m_pct: pctChange(quote.p, closeAgo(21)), change_3m_pct: pctChange(quote.p, closeAgo(63)), change_1y_pct: pctChange(quote.p, s[0]?.[1]),
      position_in_1y_range_pct: pos != null ? Math.round(pos * 100) : null,
    } : null,
    financials: f?.quarters?.length ? {
      pe_ttm: pe, eps_ttm: f.ttm?.eps ?? null, revenue_ttm_usd: f.ttm?.revenue ?? null, net_income_ttm_usd: f.ttm?.netIncome ?? null,
      market_cap_usd: f.shares && quote?.p ? Math.round(f.shares * quote.p) : null,
      recent_quarters: f.quarters.slice(-4).map((x) => ({ ended: x.end, revenue_usd: x.revenue, revenue_yoy_pct: x.revenueYoY != null ? Number((x.revenueYoY * 100).toFixed(1)) : null, eps: x.eps })),
    } : null,
    company: profile ? { sector: profile.sector ?? null, industry: profile.industry ?? null, about: profile.about ?? null } : null,
  };
}

/**
 * One analysis. `client` is an Anthropic SDK client. Returns the validated
 * analysis, or null when the model declined or returned something unusable.
 * API errors propagate so the caller can stop the batch on auth or rate limits.
 */
export async function analyze(client, facts, { model = 'claude-opus-5-5', effort = 'low' } = {}) {
  const response = await client.beta.messages.create({
    model,
    max_tokens: 4000,
    // If the model declines a request, let the API retry it on its default fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort, format: zodOutputFormat(AnalysisSchema) },
    messages: [{ role: 'user', content: JSON.stringify(facts) }],
  });
  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') return null;
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let json;
  try { json = JSON.parse(text); } catch { return null; }
  const parsed = AnalysisSchema.safeParse(json);
  if (!parsed.success) return null;
  const a = parsed.data;
  return { ...a, bull: a.bull.slice(0, 3), bear: a.bear.slice(0, 3), watch: a.watch.slice(0, 3), model: response.model, usage: { in: response.usage?.input_tokens ?? 0, out: response.usage?.output_tokens ?? 0 } };
}

/** Which events to analyse this run: newest first, significant ones only, not yet analysed. */
export function pickForAnalysis(events, done, { limit = 15, minValue = 1_000_000 } = {}) {
  const worth = (e) => e.ticker && (
    (e.source === 'form4' && ((e.value ?? 0) >= minValue || e.action === 'buy')) ||
    (e.source === 'sched13' && e.activist) ||
    (e.source === 'etf' && (e.value ?? 0) >= minValue) ||
    (e.source === 'offex' && (e.ratio ?? 0) >= 5)
  );
  return events.filter((e) => !done[e.id] && worth(e)).sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, limit);
}
