// The seller's listing, saved in the browser for this prototype. Plain module: usable on the server and in the browser.
export interface Listing {
  address: string; zip: string | null; neighborhood: string;
  hide: boolean;
  beds: string; baths: string; sqft: string; type: string; timeline: string; help: string;
  /** pct is the total commission the seller offers. The listing agent shares it with the buyer's agent. */
  price: number; payoff: number; pct: number;
  savedAt: string | null;
}
export const EMPTY: Listing = {
  address: '', zip: null, neighborhood: '', hide: true,
  beds: '', baths: '', sqft: '', type: 'House', timeline: '', help: '',
  price: 0, payoff: 0, pct: 4.25, savedAt: null,
};
export const STORE = 'housa.listing.v2'; // v2: pct became the total commission
