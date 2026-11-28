import test from 'node:test';
import assert from 'node:assert/strict';
import { sparqlByCik, sparqlByTicker, parseSparql, articleTitle, wikiAbout, secAbout } from '../lib/about.mjs';

const row = (key, item, extra = {}) => ({ key: { value: key }, item: { value: item }, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { value: v }])) });

test('queries pad CIKs and strip quotes', () => {
  assert.match(sparqlByCik(['1045810']), /"0001045810"/);
  assert.match(sparqlByTicker(['NV"DA']), /VALUES \?key \{ "NVDA" \}/);
  assert.match(sparqlByTicker(['X']), /wd:Q82059/);
});

test('sparql rows merge per company; ambiguous keys are dropped', () => {
  const m = parseSparql({ results: { bindings: [
    row('0001045810', 'Q182477', { article: 'https://en.wikipedia.org/wiki/Nvidia', inception: '1993-04-05T00:00:00Z', employees: '36000', ceoLabel: 'Jensen Huang', hqLabel: 'Santa Clara' }),
    row('0001045810', 'Q182477', { employees: '42000', inception: '1994-01-01T00:00:00Z', hqLabel: 'Somewhere else' }),
    row('ABC', 'Q1'), row('ABC', 'Q2'),
  ] } });
  assert.deepEqual(m.get('0001045810'), { article: 'https://en.wikipedia.org/wiki/Nvidia', founded: '1993', employees: 42000, ceo: 'Jensen Huang', hq: 'Santa Clara' });
  assert.equal(m.has('ABC'), false);
  assert.equal(articleTitle('https://en.wikipedia.org/wiki/Apple_Inc.'), 'Apple_Inc.');
  assert.equal(articleTitle('https://en.wikipedia.org/wiki/AT%26T'), 'AT&T');
});

test('wikipedia extract is cut at a sentence boundary', () => {
  const s = (n) => `Sentence ${n} ${'x'.repeat(150)}.`;
  const a = wikiAbout({ extract: [1, 2, 3, 4].map(s).join(' '), description: 'Chipmaker', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/X' } } });
  assert.equal(a.about, [1, 2].map(s).join(' ')); // a third ~163-char sentence would pass 480
  assert.equal(a.tagline, 'Chipmaker');
  assert.equal(wikiAbout({ type: 'disambiguation', extract: 'X may refer to:' }), null);
  assert.equal(wikiAbout({}), null);
  const meta = wikiAbout({ extract: 'Meta Platforms, Inc., doing business as Meta, is an American company. It owns Facebook.' });
  assert.equal(meta.about, 'Meta Platforms, Inc., doing business as Meta, is an American company. It owns Facebook.');
});

test('SEC fallback sentence', () => {
  assert.equal(secAbout({ industry: 'SERVICES-PREPACKAGED SOFTWARE', city: 'SAN JOSE', region: 'CA', incorporated: 'Delaware' }, 'Zscaler, Inc.'),
    'Zscaler, Inc. is registered with the SEC under the industry code for prepackaged software, with its business address in San Jose, CA. It is incorporated in Delaware.');
  assert.equal(secAbout({}, 'X'), null);
  assert.match(secAbout({ industry: 'SEMICONDUCTORS & RELATED DEVICES' }, 'NVIDIA CORP /DE/'), /^Nvidia Corp is registered/);
});
