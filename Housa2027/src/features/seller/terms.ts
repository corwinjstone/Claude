// Offers for the seller's listing, and the one formula every seller screen uses for cash at close.
import { PLATFORM_FEE } from '@/lib/fees';
import { defaultClosingCosts } from '@/features/calculator/scenarios';
import type { Listing } from '@/features/sell/listing';

export const CHOICE = 'housa.choice.v2'; // the offer being reviewed
export const ACCEPTED = 'housa.accepted.v2'; // the signed choice

export interface AgentCard {
  id: string; name: string; brokerage: string; broker: string;
  rating: number; reviewCount: number; activeHousaClients: number; avgResponseHours: number;
  onTimeReportRate: number; sidesLast12Months: number; medianDaysOnMarket: number; pct: number;
}
export interface Offer { id: string; agent: AgentCard; price: number; pct: number; low: number; high: number; note: string; agreed: boolean; score: number }
export interface Choice { offer: Offer; listing: Listing; signedBy?: string; signedAt?: string }

export interface Net { price: number; payoff: number; equity: number; commission: number; pct: number; platform: number; closing: number; cash: number }
/**
 * Sale price minus mortgage, the total commission, the $995 platform fee and about 1% closing costs.
 * pct is ONE commission for both agents: the seller offers it and the listing agent shares it with the buyer's agent.
 */
export function net(price: number, pct: number, payoff: number): Net {
  const commission = (price * pct) / 100, closing = defaultClosingCosts(price);
  return { price, payoff, equity: price - payoff, commission, pct, platform: PLATFORM_FEE, closing, cash: price - payoff - commission - PLATFORM_FEE - closing };
}
/** A traditional sale: 6% in total and no platform fee. */
export function traditional(price: number, payoff: number): Net {
  const t = net(price, 6, payoff);
  return { ...t, platform: 0, cash: t.cash + PLATFORM_FEE };
}

const r5k = (n: number) => Math.round(n / 5000) * 5000;
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/** Sample bids for a listing. The same listing always gets the same bids. Ranked by service quality, not price. */
export function makeOffers(agents: AgentCard[], l: Listing): Offer[] {
  const factors = [1.04, 1, 1.06, 0.98, 1.02, 1];
  return agents
    .map((agent, i) => {
      const agreed = i === 1;
      const price = agreed ? l.price : r5k(l.price * factors[i % factors.length]);
      const pct = agreed ? l.pct : agent.pct;
      const first = agent.name.split(' ')[0];
      const note = agreed
        ? `Hello, I can sell your home at your price and on your terms. I answer the same day and send a written report every week. ${first}`
        : price > l.price
          ? `Hello, I have looked at homes like yours that sold nearby. I believe we can list at ${usd(price)}, which is ${usd(price - l.price)} more than your price. If these terms work for you, accept them and let's get your home sold. ${first}`
          : price < l.price
            ? `Hello, to sell on your timeline I suggest a price of ${usd(price)}. Homes priced right from day one sell faster and for more. Happy to walk you through the numbers. ${first}`
            : `Hello, your price looks right to me. The commission covers photos, the MLS listing, showings, all the paperwork to closing and the buyer’s agent. ${first}`;
      const score = agent.rating * 10 + agent.onTimeReportRate * 10 - Math.min(agent.avgResponseHours, 12) * 0.5 + Math.min(agent.reviewCount, 100) / 50;
      return { id: `offer-${agent.id}`, agent, price, pct, low: r5k(price * 0.97), high: r5k(price * 1.03), note, agreed, score };
    })
    .sort((a, b) => b.score - a.score);
}

export const contact = (a: AgentCard) => {
  const [first, ...rest] = a.name.toLowerCase().split(' ');
  const n = parseInt(a.id.replace(/\D/g, ''), 10) || 1;
  return { email: `${first}.${rest.join('')}@${a.brokerage.toLowerCase().replace(/[^a-z]+/g, '')}.example.com`, phone: `(214) 555-01${String(n).padStart(2, '0')}` };
};

export function read<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}
export function write(key: string, value: unknown | null) {
  try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* prototype only */ }
}
