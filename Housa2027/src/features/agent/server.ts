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
