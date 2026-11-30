import { Offers } from '@/features/seller/Offers';
import type { AgentCard } from '@/features/seller/terms';
import { EMPTY, type Listing } from '@/features/sell/listing';
import { db } from '@/lib/data';

export const metadata = { title: 'Offers from agents' };

// Screen 4: the seller compares bids. Agents come from the dummy data; bids are made for the seller's own listing.
export default function Page() {
  const agents: AgentCard[] = ['agt-012', 'agt-003', 'agt-017', 'agt-007', 'agt-021'].map((id) => {
    const a = db.agents.find((x) => x.id === id)!;
    const b = db.brokerages.find((x) => x.id === a.brokerageId)!;
    const fee = a.packagePrices['full-service'];
    return {
      id: a.id, name: a.name, brokerage: b.name, broker: b.broker, rating: a.rating, reviewCount: a.reviewCount,
      activeHousaClients: a.activeHousaClients, avgResponseHours: a.avgResponseHours, onTimeReportRate: a.onTimeReportRate,
      sidesLast12Months: a.sidesLast12Months, medianDaysOnMarket: a.medianDaysOnMarket, pct: Math.round(((fee.kind === 'percent' ? fee.value : 1.75) + 2.25) * 20) / 20, // total commission
    };
  });
  const p = db.properties.find((x) => x.id === 'prop-001')!;
  const sample: Listing = {
    ...EMPTY, address: `${p.address.street}, ${p.address.city}, TX ${p.address.zip}`, zip: p.address.zip, neighborhood: p.neighborhood,
    beds: String(p.beds), baths: String(p.baths), price: p.estValue.mid, payoff: p.mortgagePayoff, savedAt: '2026-11-11T15:00:00.000Z',
  };
  return <Offers agents={agents} sample={sample} />;
}
