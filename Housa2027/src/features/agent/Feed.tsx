'use client';
// Screen 3a: the request feed at stage 1. Agents see the area and the basics, never the address.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Box, Card, CardActionArea, Chip, Container, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { moneyCompact } from '@/lib/money';
import type { FairShareRules } from '@/lib/types';
import { AreaMap } from './AreaMap';
import { BIDS, GATES, read, type Gate, type Me, type MyBid, type Req } from './types';

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;

export function Feed({ me, rules, requests }: { me: Me; rules: FairShareRules; requests: Req[] }) {
  const [gates, setGates] = useState<Record<string, Gate>>({});
  const [bids, setBids] = useState<Record<string, MyBid>>({});
  const [show, setShow] = useState<'all' | 'mine'>('all');
  useEffect(() => { setGates(read(GATES, {})); setBids(read(BIDS, {})); }, []);

  const used = me.bidsThisWeek + Object.keys(bids).length;
  const cap = me.team ? rules.activeClientCap.teamMax : rules.activeClientCap.solo;
  const list = requests.filter((r) => show === 'all' || me.zips.includes(r.zip));
  const stat = (label: string, value: string) => (
    <Box>
      <Typography sx={quiet}>{label}</Typography>
      <Typography sx={{ fontWeight: 800, fontSize: '1.25rem', fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  );

  return (
    <Container maxWidth="lg" sx={{ pt: { xs: 3, md: 6 } }}>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ md: 'flex-end' }} spacing={3}>
        <Box>
          <Typography variant="h1" sx={{ fontSize: { xs: '2rem', sm: '2.8125rem' }, lineHeight: 1.15 }}>Requests</Typography>
          <Typography sx={{ mt: 1.5 }}>{requests.length} sellers want an agent. You see the area, not the address.</Typography>
        </Box>
        <ToggleButtonGroup exclusive size="small" value={show} onChange={(_, v) => v && setShow(v)} aria-label="Which requests to show">
          <ToggleButton value="all" sx={{ px: 2, minHeight: 40, borderRadius: '7px 0 0 7px', bgcolor: 'm3.surfaceContainerLow' }}>All</ToggleButton>
          <ToggleButton value="mine" sx={{ px: 2, minHeight: 40, borderRadius: '0 7px 7px 0', bgcolor: 'm3.surfaceContainerLow' }}>My zip codes</ToggleButton>
        </ToggleButtonGroup>
      </Stack>

      {/* Where you stand under the fair-share rules */}
      <Card sx={{ mt: 3, px: 3, py: 2.5, display: 'flex', flexWrap: 'wrap', columnGap: 6, rowGap: 2, alignItems: 'center' }}>
        {stat('Bids this week', used + ' of ' + rules.weeklyBidCap)}
        {stat('Active Housa clients', me.activeClients + ' of ' + cap)}
        <Box sx={{ flex: 1, minWidth: 240 }}>
          <Typography sx={quiet}>{me.tier === 'rising' ? 'Rising agent' : 'Top producer'}</Typography>
          <Typography sx={{ fontSize: '0.9375rem' }}>
            {me.tier === 'rising'
              ? 'You see new requests ' + rules.risingAgentWindowHours + ' hours before larger teams, and ' + rules.reservedRisingSlots + ' of ' + rules.bidSlotsPerRequest + ' bid slots are held for agents like you.'
              : 'New requests open to you after ' + rules.risingAgentWindowHours + ' hours.'}
          </Typography>
        </Box>
      </Card>

      {list.length === 0 && <Typography sx={{ mt: 4 }}>No requests in your zip codes right now. Choose “All” to see every request.</Typography>}

      <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mt: 3, display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' } }}>
        {list.map((r) => {
          const g = gates[r.id];
          const mine = r.alreadyBid || Boolean(bids[r.id]);
          return (
            <Box component="li" key={r.id}>
              <Card sx={{ height: '100%' }}>
                <CardActionArea component={Link} href={'/agent/requests/' + r.id} sx={{ height: '100%', display: 'block', p: 2 }}>
                  <AreaMap seed={r.id} label={'Approximate area in ' + r.neighborhood} height={130} />
                  <Typography component="h2" sx={{ mt: 2, fontWeight: 800, fontSize: '1.125rem', lineHeight: 1.3 }}>{r.neighborhood} · {r.zip}</Typography>
                  <Typography sx={{ fontWeight: 800, fontSize: '1.375rem', fontVariantNumeric: 'tabular-nums', color: 'success.main' }}>{moneyCompact(r.priceLow)} – {moneyCompact(r.priceHigh)}</Typography>
                  <Typography sx={{ fontSize: '0.9375rem', color: 'text.secondary' }}>{r.beds} beds · {r.baths} baths · {r.sqft}</Typography>
                  <Typography sx={{ fontSize: '0.9375rem', color: 'text.secondary' }}>{r.timeline}</Typography>
                  <Stack direction="row" flexWrap="wrap" useFlexGap gap={0.75} sx={{ mt: 1.5, minHeight: 32 }}>
                    {mine && <Chip size="small" label="You bid" sx={{ bgcolor: 'success.main', color: 'success.contrastText' }} />}
                    {!mine && g?.answer === 'no' && <Chip size="small" label="Details unlocked" variant="outlined" />}
                    {g?.answer === 'yes' && <Chip size="small" label="Not available to you" variant="outlined" />}
                    {r.windowLeft > 0 && <Chip size="small" variant="outlined" label={'Rising agents only · ' + r.windowLeft + 'h left'} />}
                  </Stack>
                  <Stack direction="row" justifyContent="space-between" sx={{ mt: 1.5, fontSize: '0.8125rem', color: 'text.secondary' }}>
                    <span>Posted {r.hoursAgo < 24 ? r.hoursAgo + 'h' : Math.round(r.hoursAgo / 24) + 'd'} ago</span>
                    <span>{r.bids} of {rules.bidSlotsPerRequest} bids</span>
                  </Stack>
                </CardActionArea>
              </Card>
            </Box>
          );
        })}
      </Box>
    </Container>
  );
}
