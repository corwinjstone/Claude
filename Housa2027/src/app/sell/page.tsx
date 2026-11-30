import { SellerRequest } from '@/features/sell/SellerRequest';

export const metadata = { title: 'Sell my home' };

// Screen 2: the seller request. One quiet panel, in the style of the original Housa designs.
export default function Page() {
  return <SellerRequest />;
}
