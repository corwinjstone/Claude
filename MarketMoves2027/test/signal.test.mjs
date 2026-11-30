import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreEvent, stanceOf } from '../site/signal.js';
import { buildFacts, analyze, pickForAnalysis, AnalysisSchema } from '../lib/ai.mjs';

const f4 = (over) => ({ id: 'f4:1:buy', source: 'form4', time: '2026-11-20T21:00:00Z', tradeDate: '2026-11-18', ticker: 'ACME', company: 'Acme', actor: 'Doe Jane', action: 'buy', shares: 100000, price: 20, value: 2_000_000, tags: ['Chief Executive Officer'], tenPct: false, detail: 'Holds 300,000 after', ...over });

test('a CEO buying a lot, alongside other insiders, scores as a buy signal', () => {
  const e = f4();
  const others = [f4({ id: 'f4:2:buy', actor: 'Roe Sam', tags: ['Director'] }), f4({ id: 'f4:3:buy', actor: 'Poe Lee', tags: ['Director'] })];
  const r = scoreEvent(e, { events: [e, ...others], quote: { p: 18, s: [] } });
  assert.equal(r.stance, 'bullish');
  const labels = r.factors.map((x) => x.label).join(' | ');
  assert.match(labels, /Top executive/);
  assert.match(labels, /Raised their holding 50%/);
  assert.match(labels, /2 other insiders also bought/);
  assert.match(labels, /10% below the insider/);
  assert.ok(r.score <= 100);
});

test('a small routine sale is no clear signal; a full exit leans sell', () => {
  const trim = scoreEvent(f4({ action: 'sell', shares: 2000, value: 40_000, tags: ['Director'], detail: 'Holds 198,000 after' }));
  assert.equal(trim.stance, 'neutral');
  const exit = scoreEvent(f4({ action: 'sell', value: 12_000_000, detail: 'Holds 0 after' }));
  assert.ok(['leans_bearish', 'bearish'].includes(exit.stance));
  assert.equal(stanceOf(35), 'bullish'); assert.equal(stanceOf(-15), 'leans_bearish'); assert.equal(stanceOf(14), 'neutral');
});

test('13D, exits and volume spikes', () => {
  const d = { id: '13:1', source: 'sched13', time: '2026-11-20T21:00:00Z', ticker: 'ACME', activist: true, amendment: false, pct: 7.2, tags: [] };
  assert.equal(scoreEvent(d).stance, 'leans_bullish');
  assert.equal(scoreEvent({ ...d, amendment: true, pct: 3.1 }).factors[0].label, 'Stake fell to 3.1%');
  const spike = scoreEvent({ id: 'ox:1', source: 'offex', time: '2026-11-20T23:00:00Z', ticker: 'ACME', ratio: 4.2, shortPct: 0.4, tags: [] });
  assert.equal(spike.stance, 'neutral');
  assert.match(spike.factors[0].label, /4\.2× normal/);
});

const GOOD = { stance: 'leans_bullish', confidence: 'medium', headline: 'CEO bought $2M below today’s price', summary: 'Text.', bull: ['a', 'b', 'c', 'd'], bear: [], watch: ['w'] };
const fake = (reply, stop = 'end_turn') => ({ calls: [], beta: { messages: { async create(req) { fake.last = req; return { stop_reason: stop, model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: reply }], usage: { input_tokens: 900, output_tokens: 300 } }; } } } });

test('facts are compact and the analysis is validated', async () => {
  const e = f4();
  const quote = { p: 18, s: Array.from({ length: 80 }, (_, i) => [20000 + i, 25 - i / 10]) };
  const facts = buildFacts(e, { events: [e], quote, full: { fundamentals: { ttm: { eps: 1.5, revenue: 5e8, netIncome: 4e7 }, shares: 3e7, quarters: [{ end: '2026-09-30', revenue: 1.3e8, revenueYoY: 0.12, eps: 0.4 }] } }, profile: { sector: 'Technology' } });
  assert.equal(facts.event.type, 'Form 4 insider trade');
  assert.equal(facts.financials.pe_ttm, 12);
  assert.equal(facts.price.change_since_event_pct, -10);
  assert.ok(facts.rule_based_signal.factors.length > 0);

  const a = await analyze(fake(JSON.stringify(GOOD)), facts);
  assert.equal(a.stance, 'leans_bullish');
  assert.equal(a.bull.length, 3); // capped
  assert.equal(fake.last.model, 'claude-opus-5-5');
  assert.equal(fake.last.output_config.effort, 'low');
  assert.equal(fake.last.fallbacks, 'default');
  assert.equal(await analyze(fake('not json'), facts), null);
  assert.equal(await analyze(fake(JSON.stringify({ ...GOOD, stance: 'moon' })), facts), null);
  assert.equal(await analyze(fake(JSON.stringify(GOOD), 'refusal'), facts), null);
  assert.ok(AnalysisSchema.safeParse(GOOD).success);
});

test('only significant, unanalysed events are picked, newest first', () => {
  const ev = [
    f4({ id: 'a', time: '2026-11-01T00:00:00Z' }),
    f4({ id: 'b', time: '2026-11-03T00:00:00Z' }),
    f4({ id: 'c', action: 'sell', value: 50_000 }),
    f4({ id: 'd', ticker: null }),
    { id: 'g', source: 'sched13', activist: false, ticker: 'X', time: '2026-11-05T00:00:00Z' },
  ];
  assert.deepEqual(pickForAnalysis(ev, { b: {} }, { limit: 5 }).map((e) => e.id), ['a']);
});

test('pre-planned sales count half; 13F moves score by kind', () => {
  const sale = f4({ action: 'sell', value: 12_000_000, detail: 'Holds 0 after' });
  const unplanned = scoreEvent(sale).score;
  const planned = scoreEvent({ ...sale, plan: true });
  assert.ok(planned.score > unplanned);
  assert.match(planned.factors.map((x) => x.label).join('|'), /Pre-planned sale/);
  const fund = (kind, action, value = 2e8) => ({ id: `13f:${kind}`, source: '13f', kind, action, value, time: '2026-08-14T21:00:00Z', tradeDate: '2026-06-30', ticker: 'ACME', tags: [kind] });
  assert.ok(scoreEvent(fund('New position', 'buy')).score > 0);
  assert.ok(scoreEvent(fund('Exited', 'sell', 9e8)).score < 0);
});
