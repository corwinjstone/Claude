// The seller's listing, saved in the browser for this prototype. Plain module: usable on the server and in the browser.
export interface Listing {
  address: string; zip: string | null; neighborhood: string;
  hide: boolean;
  beds: string; baths: string; sqft: string; type: string; timeline: string; help: string;
  price: number; payoff: number; pct: number; buyerPct: number;
  savedAt: string | null;
}
export const EMPTY: Listing = {
  address: '', zip: null, neighborhood: '', hide: true,
  beds: '', baths: '', sqft: '', type: 'House', timeline: '', help: '',
  price: 0, payoff: 0, pct: 2.25, buyerPct: 0, savedAt: null,
};
export const STORE = 'housa.listing';
