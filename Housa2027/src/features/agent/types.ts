// Shared by the agent console's server pages and browser components. Plain module.
import type { FairShareRules, PackageId } from '@/lib/types';

/** The agent you are signed in as in this prototype. */
export const DEMO_AGENT_ID = 'agt-012';

export interface Me {
  id: string; name: string; brokerage: string; broker: string; tier: 'rising' | 'top-producer';
  sides: number; zips: string[]; activeClients: number; bidsThisWeek: number; team: string | null;
}

/** What an agent may know about a request. Stage 3 (exact address, owner, contact) is never sent to the browser. */
export interface Req {
  id: string;
  // Stage 1: browse
  zip: string; city: string; neighborhood: string; priceLow: number; priceHigh: number;
  beds: number; baths: number; sqft: string; sqftLow: number; timeline: string; photos: number;
  /** The center of the zip code, never the home. Used to place the request on the map. */
  lat: number; lng: number;
  /** Full address, only when the seller chose to show it. */
  address?: string;
  hoursAgo: number; windowLeft: number; bids: number; risingBids: number; alreadyBid: boolean;
  // Stage 2: after the attribution gate
  stage2: {
    street: string; condition: string; notes: string; feePreference: string; packageWanted: PackageId; services: string[];
    /** The seller's price and total commission, as numbers, for the side-by-side terms. pct is absent when the seller is open to offers. */
    askPrice: number; pct?: number;
  };
}

/** A city label for the map. */
export interface Place { name: string; lat: number; lng: number }

export const PACKAGES: { id: PackageId; name: string; agent: string; seller: string; kind: 'percent' | 'flat'; start: number }[] = [
  { id: 'full-service', name: 'Full service', agent: 'Pricing, photos, MLS, showings, offers, negotiation, paperwork to closing', seller: 'Nothing extra', kind: 'percent', start: 4 },
  { id: 'list-negotiate', name: 'List & Negotiate', agent: 'Pricing, MLS listing, offers, negotiation, paperwork to closing', seller: 'Shows the home', kind: 'flat', start: 4500 },
  { id: 'price-negotiate', name: 'Price & Negotiate', agent: 'Pricing report, reviews and negotiates offers, paperwork to closing', seller: 'Lists and shows the home', kind: 'flat', start: 2500 },
  { id: 'contract-to-close', name: 'Contract to Close', agent: 'Writes the contract, tracks deadlines, handles inspection and closing', seller: 'Already found a buyer', kind: 'flat', start: 1500 },
  { id: 'pricing-consult', name: 'Pricing Consult', agent: 'One pricing report and a 1-hour walk-through', seller: 'Everything else', kind: 'flat', start: 400 },
];

// Browser storage for this prototype
export const GATES = 'housa.agent.gates';
export const BIDS = 'housa.agent.bids.v2';
export const VIEWLOG = 'housa.viewlog';
export interface Gate { answer: 'yes' | 'no'; signedBy?: string; at: string; proof?: string }
export interface MyBid { packageId: PackageId; kind: 'percent' | 'flat'; fee: number; price: number; coversFee: boolean; plan: string; at: string; files?: string[] }

/** Why this agent cannot bid right now, from the fair-share rules. Empty means they can. */
export function blocks(me: Me, r: Req, rules: FairShareRules, myBidsThisWeek: number): string[] {
  const out: string[] = [];
  const rising = me.tier === 'rising';
  const cap = me.team ? rules.activeClientCap.teamMax : rules.activeClientCap.solo;
  if (r.alreadyBid) out.push(me.team ? 'Your team already bid on this request. One bid per team.' : 'You already bid on this request.');
  if (!rising && r.windowLeft > 0) out.push('Rising agents bid first. You can bid in ' + r.windowLeft + (r.windowLeft === 1 ? ' hour.' : ' hours.'));
  if (r.bids >= rules.bidSlotsPerRequest) out.push('All ' + rules.bidSlotsPerRequest + ' bid slots are taken.');
  else if (!rising && r.bids - r.risingBids >= rules.bidSlotsPerRequest - rules.reservedRisingSlots) out.push('The slots left are held for rising agents.');
  if (myBidsThisWeek >= rules.weeklyBidCap) out.push('You have used all ' + rules.weeklyBidCap + ' bids for this week.');
  if (me.activeClients >= cap) out.push('You have ' + me.activeClients + ' active Housa clients, the most allowed. Close one to bid again.');
  return out;
}

export function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
}
export function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* prototype only */ }
}
/** Housa logs every view, both ways, with a time. The admin screen reads this. */
export function logView(agentId: string, requestId: string, stage: 1 | 2) {
  const log = read<{ at: string; agentId: string; requestId: string; stage: number }[]>(VIEWLOG, []);
  const last = log[0];
  if (last && last.requestId === requestId && last.stage === stage && Date.now() - Date.parse(last.at) < 60_000) return;
  write(VIEWLOG, [{ at: new Date().toISOString(), agentId, requestId, stage }, ...log].slice(0, 200));
}
