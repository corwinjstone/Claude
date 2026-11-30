// Builds what the agent console may see. Runs on the server only, so exact addresses and owner details stay out of the browser.
import 'server-only';
import { db } from '@/lib/data';
import { DEMO_AGENT_ID, type Me, type Place, type Req } from './types';

const DATA_NOW = Date.parse('2026-11-11T15:00:00Z'); // the moment the dummy data was "taken"
const TIMELINE: Record<string, string> = { asap: 'As soon as possible', '1-3-months': 'In 1–3 months', '3-6-months': 'In 3–6 months', '6-12-months': 'In 6–12 months' };
const CONDITION: Record<string, string> = { 'move-in-ready': 'Move-in ready', 'needs-minor-updates': 'Needs minor updates', 'needs-major-work': 'Needs major work' };
const SERVICES: Record<string, string> = { pricing: 'Pricing', photos: 'Photos', 'mls-listing': 'MLS listing', showings: 'Showings', 'offers-negotiation': 'Offers and negotiation', 'paperwork-to-close': 'Paperwork to closing', 'staging-advice': 'Staging advice' };

export function getMe(): Me {
  const a = db.agents.find((x) => x.id === DEMO_AGENT_ID)!;
  const b = db.brokerages.find((x) => x.id === a.brokerageId)!;
  const team = a.teamId ? db.teams.find((t) => t.id === a.teamId)!.name : null;
  return { id: a.id, name: a.name, brokerage: b.name, broker: b.broker, tier: a.tier, sides: a.sidesLast12Months, zips: a.zipsServed, activeClients: a.activeHousaClients, bidsThisWeek: a.bidsThisWeek, team };
}

export function getRequests(): Req[] {
  const me = db.agents.find((x) => x.id === DEMO_AGENT_ID)!;
  const agentOf = (id: string) => db.agents.find((a) => a.id === id)!;
  return db.requests
    .filter((r) => r.status === 'open' || r.status === 'bidding')
    .map((r): Req => {
      const p = db.properties.find((x) => x.id === r.propertyId)!;
      const bids = db.bids.filter((b) => b.requestId === r.id);
      const hoursAgo = Math.max(1, Math.round((DATA_NOW - Date.parse(r.postedAt)) / 3600e3));
      const lo = Math.floor(p.sqft / 500) * 500;
      const zc = db.zips.find((z) => z.zip === p.address.zip)!;
      const f = r.feePreference;
      return {
        id: r.id, zip: p.address.zip, city: p.address.city, neighborhood: p.neighborhood,
        priceLow: p.estValue.low, priceHigh: p.estValue.high, beds: p.beds, baths: p.baths,
        sqft: lo.toLocaleString('en-US') + '–' + (lo + 500).toLocaleString('en-US') + ' sq ft', sqftLow: lo,
        lat: zc.lat, lng: zc.lng,
        timeline: TIMELINE[r.timeline], photos: p.interiorPhotos, hoursAgo,
        windowLeft: Math.max(0, db.fairShare.risingAgentWindowHours - hoursAgo),
        bids: bids.length, risingBids: bids.filter((b) => agentOf(b.agentId).tier === 'rising').length,
        alreadyBid: bids.some((b) => b.agentId === me.id || (me.teamId != null && agentOf(b.agentId).teamId === me.teamId)),
        stage2: {
          street: p.address.street.replace(/^\d+\s+/, ''), // street name only, never the house number
          condition: CONDITION[r.condition], notes: r.conditionNotes,
          // The seller offers one total commission for both agents.
          feePreference: f.kind === 'percent' ? (f.maxPercent + 2.5) + '% total, for both agents' : f.kind === 'flat' ? '4.5% total, for both agents' : 'Open to offers',
          askPrice: Math.round(p.estValue.mid / 5000) * 5000,
          pct: f.kind === 'percent' ? f.maxPercent + 2.5 : f.kind === 'flat' ? 4.5 : undefined,
          packageWanted: r.packageWanted, services: r.servicesWanted.map((s) => SERVICES[s] ?? s),
        },
      };
    })
    .sort((a, b) => a.hoursAgo - b.hoursAgo);
}

/** Zip code centers, for placing a seller's new listing on the map. */
export function getZips() {
  return db.zips.map((z) => ({ zip: z.zip, city: z.city, neighborhood: z.neighborhood, lat: z.lat, lng: z.lng }));
}

/** City names for the map, placed at the middle of each city's zip codes. */
export function getPlaces(): Place[] {
  const by = new Map<string, { lat: number; lng: number; n: number }>();
  for (const z of db.zips) {
    const c = by.get(z.city) ?? { lat: 0, lng: 0, n: 0 };
    by.set(z.city, { lat: c.lat + z.lat, lng: c.lng + z.lng, n: c.n + 1 });
  }
  return [...by].map(([name, c]) => ({ name, lat: c.lat / c.n, lng: c.lng / c.n }));
}

export interface Review { stars: number; who: string; what: string; text: string }
export interface Profile {
  me: Me; licenseNumber: string; licenseVerified: boolean; licensedSince: number; office: string; bio: string;
  rating: number; reviewCount: number; avgResponseHours: number; saleToListPct: number; medianDaysOnMarket: number; onTimeReportRate: number;
  email: string; phone: string; reviews: Review[];
}

const REVIEW_TEXT = [
  'did the homework before our first call and priced the house right. We had two offers in the first week, and every question got an answer the same day.',
  'sent a written report every Friday, so we always knew where things stood. The paperwork to closing was smooth and nothing surprised us.',
  'was honest about what needed fixing and what didn’t. The photos were great and the showings were easy to schedule around our jobs.',
  'negotiated hard on the inspection repairs and saved us real money. Always reachable, even on weekends.',
  'helped us understand every line of the closing statement. We would work together again without a second thought.',
];

/** The demo agent's public profile. Reviews are made up from templates, the same every time. */
export function getProfile(): Profile {
  const me = getMe();
  const a = db.agents.find((x) => x.id === DEMO_AGENT_ID)!;
  const b = db.brokerages.find((x) => x.id === a.brokerageId)!;
  const first = a.name.split(' ')[0];
  const cities = [...new Set(db.zips.filter((z) => a.zipsServed.includes(z.zip)).map((z) => z.city))];
  const reviews: Review[] = Array.from({ length: Math.min(8, a.reviewCount) }, (_, i) => ({
    stars: i % 3 === 2 ? 4 : 5,
    who: ['M. B.', 'S. K.', 'J. and T. R.', 'D. O.', 'A. P.', 'L. W.', 'C. N.', 'R. H.'][i],
    what: (i % 2 ? 'Sold a home in ' : 'Sold a single-family home in ') + (cities[i % Math.max(1, cities.length)] ?? 'Dallas') + ', ' + (2026 - (i % 3)),
    text: first + ' ' + REVIEW_TEXT[i % REVIEW_TEXT.length],
  }));
  const [f, ...rest] = a.name.toLowerCase().split(' ');
  return {
    me, licenseNumber: a.licenseNumber, licenseVerified: a.licenseVerified, licensedSince: a.licensedSince, office: b.office, bio: a.bio,
    rating: a.rating, reviewCount: a.reviewCount, avgResponseHours: a.avgResponseHours, saleToListPct: a.saleToListPct,
    medianDaysOnMarket: a.medianDaysOnMarket, onTimeReportRate: a.onTimeReportRate,
    email: `${f}.${rest.join('')}@${b.name.toLowerCase().replace(/[^a-z]+/g, '')}.example.com`, phone: '(214) 555-0112', reviews,
  };
}
