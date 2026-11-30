// Turns the seller's own listing (made in "Sell my home", saved in this browser) into a request agents can see.
// In a real build this would come from the server; in the prototype both views share the browser.
import { pctText } from '@/features/calculator/scenarios';
import type { Listing } from '@/features/sell/listing';
import type { PackageId } from '@/lib/types';
import { PACKAGES, type Req } from './types';

export const MY_REQUEST_ID = 'req-mine';
export interface ZipPoint { zip: string; city: string; neighborhood: string; lat: number; lng: number }

const DFW_CENTER = { lat: 32.85, lng: -96.95 };
const r5k = (n: number) => Math.round(n / 5000) * 5000;

export function listingToReq(l: Listing, zips: ZipPoint[], windowHours: number): Req | null {
  if (!l.savedAt || !l.address || l.price <= 0) return null;
  const z = zips.find((x) => x.zip === l.zip);
  const parts = l.address.split(',').map((s) => s.trim());
  const street = parts[0] ?? '';
  const city = z?.city ?? parts[1] ?? 'Dallas–Fort Worth';
  const hoursAgo = Math.max(1, Math.round((Date.now() - Date.parse(l.savedAt)) / 3600e3));
  const pkg = PACKAGES.find((p) => p.name === l.help) ?? PACKAGES[0];
  const services: Record<PackageId, string[]> = {
    'full-service': ['Pricing', 'Photos', 'MLS listing', 'Showings', 'Offers and negotiation', 'Paperwork to closing'],
    'list-negotiate': ['Pricing', 'MLS listing', 'Offers and negotiation', 'Paperwork to closing'],
    'price-negotiate': ['Pricing', 'Offers and negotiation', 'Paperwork to closing'],
    'contract-to-close': ['Paperwork to closing'],
    'pricing-consult': ['Pricing'],
  };
  const sqftLow = Number((l.sqft.match(/[\d,]+/)?.[0] ?? '0').replace(/,/g, ''));
  return {
    id: MY_REQUEST_ID,
    zip: l.zip ?? '', city, neighborhood: l.neighborhood || z?.neighborhood || city,
    priceLow: r5k(l.price * 0.97), priceHigh: r5k(l.price * 1.03),
    beds: Number(l.beds) || 0, baths: Number(l.baths) || 0, sqft: l.sqft || 'Size not given', sqftLow,
    timeline: l.timeline || 'Not given', photos: 0, hoursAgo, windowLeft: Math.max(0, windowHours - hoursAgo),
    bids: 0, risingBids: 0, alreadyBid: false,
    lat: z?.lat ?? DFW_CENTER.lat, lng: z?.lng ?? DFW_CENTER.lng,
    // The seller unticked "Hide address", so agents may see it from the start.
    address: l.hide ? undefined : l.address,
    stage2: {
      street: l.hide ? street.replace(/^\d+\s+/, '') : street,
      condition: 'Not given', notes: l.type ? 'Home type: ' + l.type.toLowerCase() + '.' : 'None yet.',
      feePreference: pctText(l.pct) + ' total, for both agents',
      askPrice: l.price, pct: l.pct,
      packageWanted: pkg.id, services: services[pkg.id],
    },
  };
}
