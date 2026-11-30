// Company overviews: Wikidata finds the company (by SEC CIK, else by US ticker),
// Wikipedia supplies the plain-English description. SEC registration data is
// the fallback when there is no article.

// NASDAQ, NYSE, NYSE American.
const US_EXCHANGES = ['wd:Q82059', 'wd:Q13677', 'wd:Q846626'];
const FIELDS = `
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
  OPTIONAL { ?item wdt:P571 ?inception . }
  OPTIONAL { ?item wdt:P1128 ?employees . }
  OPTIONAL { ?item wdt:P169 ?ceo . ?ceo rdfs:label ?ceoLabel . FILTER(LANG(?ceoLabel) = "en") }
  OPTIONAL { ?item wdt:P159 ?hq . ?hq rdfs:label ?hqLabel . FILTER(LANG(?hqLabel) = "en") }`;
const q = (s) => `"${String(s).replace(/["\\]/g, '')}"`;

export function sparqlByCik(ciks) {
  return `SELECT ?key ?item ?article ?inception ?employees ?ceoLabel ?hqLabel WHERE {
  VALUES ?key { ${ciks.map((c) => q(String(c).padStart(10, '0'))).join(' ')} }
  ?item wdt:P5531 ?key .${FIELDS}
}`;
}
export function sparqlByTicker(tickers) {
  return `SELECT ?key ?item ?article ?inception ?employees ?ceoLabel ?hqLabel WHERE {
  VALUES ?key { ${tickers.map(q).join(' ')} }
  VALUES ?exchange { ${US_EXCHANGES.join(' ')} }
  ?item p:P414 ?listing . ?listing ps:P414 ?exchange ; pq:P249 ?key .${FIELDS}
}`;
}

/**
 * SPARQL JSON -> Map(key -> facts). Several rows come back per company when it
 * has more than one CEO or headquarters on record; keep the first of each, the
 * earliest founding date and the largest headcount. A key matching more than
 * one company is ambiguous and dropped.
 */
export function parseSparql(json) {
  const byKey = new Map();
  for (const b of json?.results?.bindings ?? []) {
    const key = b.key?.value;
    if (!key) continue;
    const r = byKey.get(key) ?? { items: new Set() };
    r.items.add(b.item?.value);
    r.article ??= b.article?.value;
    const inc = b.inception?.value?.slice(0, 4);
    if (inc && /^\d{4}$/.test(inc) && (!r.founded || inc < r.founded)) r.founded = inc;
    const emp = Number(b.employees?.value);
    if (emp > 0 && (!r.employees || emp > r.employees)) r.employees = emp;
    r.ceo ??= b.ceoLabel?.value;
    r.hq ??= b.hqLabel?.value;
    byKey.set(key, r);
  }
  const out = new Map();
  for (const [k, r] of byKey) {
    if (r.items.size > 1) continue;
    const { items, ...facts } = r;
    out.set(k, facts);
  }
  return out;
}

export const articleTitle = (url) => (url ? decodeURIComponent(url.split('/wiki/')[1] ?? '') : null);

/** Wikipedia REST summary -> the first few sentences, kept under ~480 characters. */
export function wikiAbout(summary, max = 480) {
  const text = String(summary?.extract ?? '').replace(/\s+/g, ' ').trim();
  if (!text || summary?.type === 'disambiguation') return null;
  // A sentence ends at . ! or ? followed by a space and a capital, so "Inc., doing business as" stays whole.
  const sentences = text.split(/(?<=[.!?])\s+(?=["“(]?[A-Z0-9])/);
  let out = '';
  for (const s of sentences) {
    if (out && (out + ' ' + s).length > max) break;
    out += (out ? ' ' : '') + s;
  }
  return {
    about: out.trim().slice(0, max + 120),
    tagline: summary?.description ?? null,
    aboutUrl: summary?.content_urls?.desktop?.page ?? null,
  };
}

const titleCase = (s) => String(s ?? '').toLowerCase().replace(/(^|[\s-/&])([a-z])/g, (m, p, c) => p + c.toUpperCase());

/** One sentence from SEC registration data, for companies without an article. */
const KEEP = new Set(['LLC', 'LP', 'PLC', 'NV', 'SA', 'AG', 'SE', 'II', 'III', 'USA', 'US']);
const tidyName = (n) => (/[a-z]/.test(n) ? n : String(n).replace(/\s*\/[A-Z]{2,3}\/?\s*$/, '').split(' ').map((w) => (KEEP.has(w.replace(/\W/g, '')) || w.length === 1 ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' '));

export function secAbout(p, displayName) {
  if (!p?.industry) return null;
  displayName = tidyName(displayName);
  const where = [p.city && titleCase(p.city), p.region].filter(Boolean).join(', ');
  const ind = p.industry.toLowerCase().replace(/^services-/, '').replace(/, nec$/, '').replace(/ \(no .*\)$/, '');
  return `${displayName} is registered with the SEC under the industry code for ${ind}${where ? `, with its business address in ${where}` : ''}.` +
    (p.incorporated ? ` It is incorporated in ${p.incorporated}.` : '');
}
