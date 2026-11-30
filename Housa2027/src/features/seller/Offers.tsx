'use client';
// Screen 4: offers from agents. A short list; open one to see the agent's terms next to yours and the full breakdown.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Accordion, AccordionDetails, AccordionSummary, Box, Button, Card, Container, Rating, Stack, Typography } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import CheckCircle from '@mui/icons-material/CheckCircle';
import { money } from '@/lib/money';
import { pctText } from '@/features/calculator/scenarios';
import { STORE, type Listing } from '@/features/sell/listing';
import { ACCEPTED, CHOICE, makeOffers, net, read, write, type AgentCard, type Choice, type Offer } from './terms';
import { Breakdown, TermsCompare } from './TermsPanels';

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;
const initials = (name: string) => name.split(' ').map((w) => w[0]).join('').slice(0, 2);

export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  return (
    <Box aria-hidden sx={{ width: size, height: size, flexShrink: 0, borderRadius: '50%', bgcolor: 'primary.main', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: size * 0.36 }}>
      {initials(name)}
    </Box>
  );
}

/**
 * In this prototype both views share the browser. If the agent view sent a bid on this listing, that agent's
 * sample offer is replaced by the real one: their price, their commission and their note.
 */
function withRealBid(offers: Offer[], listing: Listing): Offer[] {
  let b: { kind: 'percent' | 'flat'; fee: number; price: number; plan: string } | undefined;
  try { b = JSON.parse(localStorage.getItem('housa.agent.bids.v2') ?? '{}')['req-mine']; } catch { /* none */ }
  if (!b) return offers;
  return offers.map((o) => {
    if (o.agent.id !== 'agt-012') return o;
    const pct = b.kind === 'percent' ? b.fee : Math.round(((b.fee / b.price) * 100) / 0.05) * 0.05;
    const r5k = (n: number) => Math.round(n / 5000) * 5000;
    return { ...o, price: b.price, pct, note: b.plan, agreed: b.price === listing.price && pct === listing.pct, low: r5k(b.price * 0.97), high: r5k(b.price * 1.03), score: o.score + 100 };
  }).sort((a, z) => z.score - a.score);
}

export function Offers({ agents, sample }: { agents: AgentCard[]; sample: Listing }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [listing, setListing] = useState<Listing | null>(null);
  const [accepted, setAccepted] = useState<Choice | null>(null);
  const [open, setOpen] = useState<string | false>(false);

  useEffect(() => {
    const l = read<Listing>(STORE);
    setListing(l?.savedAt ? l : null);
    setAccepted(read<Choice>(ACCEPTED));
    setReady(true);
  }, []);

  if (!ready) return <Container maxWidth="md" sx={{ pt: 6, minHeight: 400 }} />;

  // ---------- No listing yet ----------
  if (!listing) {
    return (
      <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
        <Card sx={{ p: { xs: 3, sm: 7 }, textAlign: 'center' }}>
          <Typography variant="h1" sx={{ fontSize: { xs: '2rem', sm: '2.8125rem' }, lineHeight: 1.15 }}>No offers yet</Typography>
          <Typography sx={{ mt: 1.5, color: 'text.secondary' }}>List your home and agents will bid to sell it.</Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="center" sx={{ mt: 5 }}>
            <Button component={Link} href="/sell" variant="contained" size="large" sx={{ minWidth: 220 }}>Sell my home</Button>
            <Button variant="text" size="large" onClick={() => { write(STORE, sample); setListing(sample); }}>Use a sample home</Button>
          </Stack>
        </Card>
      </Container>
    );
  }

  const offers = withRealBid(makeOffers(agents, listing), listing);
  const mine = net(listing.price, listing.pct, listing.payoff);
  const review = (o: Offer) => { write(CHOICE, { offer: o, listing } satisfies Choice); router.push('/seller/accept'); };

  return (
    <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
      <Typography variant="h1" sx={{ fontSize: { xs: '2rem', sm: '2.8125rem' }, lineHeight: 1.15 }}>Offers from agents</Typography>
      <Typography sx={{ mt: 1.5 }}>
        {offers.length} agents want to sell {listing.address.split(',')[0]}. Ranked by service, not price.
      </Typography>

      {accepted && (
        <Card sx={{ mt: 3, p: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <CheckCircle aria-hidden sx={{ color: 'success.main' }} />
          <Typography sx={{ flex: 1, minWidth: 200, fontWeight: 800 }}>You chose {accepted.offer.agent.name}</Typography>
          <Button component={Link} href="/seller/progress" variant="text">Track your sale</Button>
        </Card>
      )}

      {/* Your terms, as one quiet line */}
      <Card sx={{ mt: 3, px: 2.5, py: 2, display: 'flex', alignItems: 'center', columnGap: 3, rowGap: 1, flexWrap: 'wrap' }}>
        <Typography sx={quiet}>Your terms</Typography>
        <Typography sx={{ flex: 1, minWidth: 220, fontVariantNumeric: 'tabular-nums' }}>
          {money(listing.price)} · {pctText(listing.pct)} total commission · <Box component="strong" sx={{ color: 'success.main' }}>{money(mine.cash)}</Box> cash at close
        </Typography>
        <Button component={Link} href="/sell" variant="text" size="small">Edit</Button>
      </Card>

      <Box sx={{ mt: 3 }}>
        {offers.map((o) => {
          const n = net(o.price, o.pct, listing.payoff);
          const diff = n.cash - mine.cash;
          const a = o.agent;
          return (
            <Accordion
              key={o.id} expanded={open === o.id} onChange={(_, x) => setOpen(x ? o.id : false)} disableGutters elevation={0}
              sx={{ mb: 1.5, borderRadius: '5px !important', border: 1, borderColor: open === o.id ? 'success.main' : 'm3.outlineVariant', bgcolor: 'm3.surfaceContainerLow', '&::before': { display: 'none' } }}
            >
              <AccordionSummary expandIcon={<ExpandMore />} sx={{ px: { xs: 2, sm: 3 }, py: 1, '& .MuiAccordionSummary-content': { alignItems: 'center', gap: 2, my: 1.5, minWidth: 0 } }}>
                <Avatar name={a.name} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography component="span" sx={{ display: 'block', fontSize: { xs: '1.0625rem', sm: '1.25rem' }, lineHeight: 1.25, color: 'success.main' }}>{a.name}</Typography>
                  <Typography component="span" sx={{ display: 'block', fontSize: '0.8125rem', color: 'text.secondary' }}>{a.brokerage}</Typography>
                  <Stack direction="row" alignItems="center" spacing={0.75} component="span" sx={{ mt: 0.25 }}>
                    <Rating value={a.rating} precision={0.1} readOnly size="small" sx={{ color: 'text.primary', '& .MuiRating-iconEmpty': { color: 'text.secondary' } }} />
                    <Typography component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{a.rating} ({a.reviewCount})</Typography>
                  </Stack>
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  <Typography component="span" sx={{ display: 'block', fontWeight: 800, fontVariantNumeric: 'tabular-nums', fontSize: { xs: '1.25rem', sm: '1.75rem' }, lineHeight: 1.2 }}>{money(n.cash)}</Typography>
                  <Typography component="span" sx={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: o.agreed ? 'text.secondary' : diff >= 0 ? 'success.main' : 'error.main' }}>
                    {o.agreed ? 'Agreed to your terms' : `${diff >= 0 ? '+' : '−'}${money(Math.abs(diff))} vs your terms`}
                  </Typography>
                </Box>
              </AccordionSummary>
              <AccordionDetails sx={{ px: { xs: 2, sm: 3 }, pb: 4 }}>
                <Stack spacing={4}>
                  <Typography sx={{ lineHeight: 1.7 }}>{o.note}</Typography>

                  <TermsCompare mine={mine} theirs={n} />

                  <Box>
                    <Typography sx={{ ...quiet, mb: 1 }}>Full breakdown</Typography>
                    <Breakdown cols={[{ name: 'Your terms', n: mine }, { name: 'Agent terms', n, strong: true }]} />
                  </Box>

                  <Box>
                    <Typography sx={{ ...quiet, mb: 1.5 }}>Your cash at close if it sells for</Typography>
                    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1.5 }}>
                      {[o.low, o.price, o.high].map((p, i) => (
                        <Box key={p} sx={{ borderRadius: 2, p: 1.5, textAlign: 'center', bgcolor: i === 1 ? 'm3.surfaceContainerHighest' : 'transparent', border: 1, borderColor: i === 1 ? 'transparent' : 'divider' }}>
                          <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{money(p)}</Typography>
                          <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums', fontSize: { xs: '0.9375rem', sm: '1.125rem' } }}>{money(net(p, o.pct, listing.payoff).cash)}</Typography>
                        </Box>
                      ))}
                    </Box>
                  </Box>

                  <Typography sx={{ fontSize: '0.875rem', color: 'text.secondary', lineHeight: 1.7 }}>
                    {a.activeHousaClients} active Housa client{a.activeHousaClients === 1 ? '' : 's'} · {a.sidesLast12Months} homes sold in the last 12 months · sells in about {a.medianDaysOnMarket} days · replies in about {Math.max(1, Math.round(a.avgResponseHours))} hour{Math.round(a.avgResponseHours) > 1 ? 's' : ''}
                  </Typography>

                  <Box sx={{ textAlign: 'center' }}>
                    <Button variant="contained" size="large" onClick={() => review(o)} sx={{ minWidth: { xs: '100%', sm: 320 }, fontSize: '1.125rem' }}>Accept these terms</Button>
                    <Typography sx={{ mt: 1.5, fontSize: '0.75rem', color: 'text.secondary' }}>You will review everything once more before you sign.</Typography>
                  </Box>
                </Stack>
              </AccordionDetails>
            </Accordion>
          );
        })}
      </Box>
    </Container>
  );
}
