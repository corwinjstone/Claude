'use client';
// The agent's profile, in one dark panel: who they are and their license on the left, ratings and reviews on the right.
// "Edit profile" lets the agent change their description. Saved in this browser only.
import { useEffect, useState } from 'react';
import { Box, Button, Container, Rating, Stack, TextField, Typography } from '@mui/material';
import Verified from '@mui/icons-material/Verified';
import type { Profile as P } from './server';

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;
const KEY = 'housa.agent.bio';

function Block({ title, lines }: { title: string; lines: React.ReactNode[] }) {
  return (
    <Box>
      <Typography component="h3" sx={{ fontWeight: 800, fontSize: '0.9375rem', mb: 0.5 }}>{title}</Typography>
      {lines.map((l, i) => <Typography key={i} sx={{ fontSize: '0.9375rem', lineHeight: 1.6 }}>{l}</Typography>)}
    </Box>
  );
}

export function Profile({ p }: { p: P }) {
  const [bio, setBio] = useState(p.bio);
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { try { const b = localStorage.getItem(KEY); if (b) setBio(b); } catch { /* ignore */ } }, []);
  const save = () => { const b = (draft ?? '').trim() || p.bio; setBio(b); setDraft(null); try { localStorage.setItem(KEY, b); } catch { /* ignore */ } };
  const initials = p.me.name.split(' ').map((w) => w[0]).join('').slice(0, 2);

  return (
    <Container maxWidth="xl" sx={{ pt: { xs: 2, md: 3 } }}>
      <Box component="article" aria-labelledby="profile-name" sx={{ bgcolor: 'm3.surfaceContainerLow', borderRadius: 1, border: 1, borderColor: 'm3.outlineVariant', display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 5fr) minmax(0, 7fr)' } }}>
        {/* ---------- Who ---------- */}
        <Box sx={{ p: { xs: 2.5, sm: 4 }, borderRight: { md: 1 }, borderBottom: { xs: 1, md: 0 }, borderColor: { xs: 'm3.outlineVariant', md: 'm3.outlineVariant' } }}>
          <Stack direction="row" alignItems="flex-end" spacing={1.5}>
            <Box sx={{ position: 'relative' }}>
              <Box aria-hidden sx={{ width: 88, height: 88, borderRadius: '50%', bgcolor: 'primary.main', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: '2rem', border: 3, borderColor: 'common.white' }}>{initials}</Box>
              {p.licenseVerified && <Verified aria-hidden sx={{ position: 'absolute', right: -6, bottom: -2, fontSize: 32, color: 'success.main', bgcolor: 'm3.surfaceContainerLow', borderRadius: '50%' }} />}
            </Box>
            <Typography sx={{ fontWeight: 800, fontSize: '0.875rem', color: 'success.main', pb: 0.5 }}>{p.licenseVerified ? 'Status: active, licensed' : 'License not checked yet'}</Typography>
          </Stack>
          <Typography id="profile-name" variant="h1" sx={{ mt: 2, fontSize: { xs: '2.25rem', sm: '2.75rem' }, lineHeight: 1.05 }}>{p.me.name}</Typography>
          <Typography sx={{ mt: 0.5, fontWeight: 800, fontSize: '1.25rem' }}>{p.me.brokerage}</Typography>
          <Typography sx={{ fontWeight: 800, fontSize: '1.0625rem' }}>{p.office}{p.me.team ? ' · ' + p.me.team : ''}</Typography>

          <Box sx={{ mt: 4, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 3 }}>
            <Block title="Agent information" lines={[p.me.name, p.email, p.phone, 'Broker: ' + p.me.broker]} />
            <Block title="License" lines={['Number: ' + p.licenseNumber, 'Licensed since ' + p.licensedSince, p.licenseVerified ? 'Status: active' : 'Status: not checked', 'Checked by Housa against the state license list']} />
          </Box>

          <Box sx={{ mt: 4 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography component="h3" sx={{ fontWeight: 800, fontSize: '0.9375rem' }}>Description</Typography>
              {draft == null && <Button variant="outlined" size="small" onClick={() => setDraft(bio)}>Edit profile</Button>}
            </Stack>
            {draft == null
              ? <Typography sx={{ mt: 0.5, fontSize: '0.9375rem', lineHeight: 1.7 }}>{bio}</Typography>
              : (
                <Box sx={{ mt: 1 }}>
                  <TextField label="Description" multiline minRows={4} value={draft} onChange={(e) => setDraft(e.target.value)} helperText="Sellers read this when they compare offers." />
                  <Stack direction="row" spacing={1.5} sx={{ mt: 2 }}>
                    <Button variant="contained" onClick={save}>Save</Button>
                    <Button variant="text" onClick={() => setDraft(null)}>Cancel</Button>
                  </Stack>
                </Box>
              )}
          </Box>

          <Box component="dl" sx={{ mt: 4, mb: 0, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2 }}>
            {[['Replies in about', Math.max(1, Math.round(p.avgResponseHours)) + ' hours'], ['Weekly reports on time', Math.round(p.onTimeReportRate * 100) + '%'], ['Sale price vs list price', p.saleToListPct + '%'], ['Days to sell (median)', String(p.medianDaysOnMarket)]].map(([k, v]) => (
              <Box key={k} sx={{ borderRadius: 1, bgcolor: 'm3.surfaceContainer', p: 2 }}>
                <Typography component="dt" sx={quiet}>{k}</Typography>
                <Typography component="dd" sx={{ m: 0, fontWeight: 800, fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}>{v}</Typography>
              </Box>
            ))}
          </Box>
        </Box>

        {/* ---------- Reviews ---------- */}
        <Box component="section" aria-labelledby="reviews-title" sx={{ p: { xs: 2.5, sm: 4 } }}>
          <Stack direction="row" alignItems="baseline" spacing={1.5}>
            <Typography sx={{ fontWeight: 800, fontSize: '2.75rem', lineHeight: 1 }}>{p.rating}<Box component="span" sx={{ fontSize: '1.25rem', color: 'text.secondary' }}>/5</Box></Typography>
            <Rating value={p.rating} precision={0.1} readOnly aria-label={p.rating + ' out of 5 stars'} sx={{ color: 'success.main', '& .MuiRating-iconEmpty': { color: 'text.secondary' } }} />
          </Stack>
          <Typography id="reviews-title" component="h2" sx={{ fontWeight: 800, fontSize: { xs: '2rem', sm: '2.5rem' }, lineHeight: 1.15 }}>{p.reviewCount} reviews</Typography>
          <Typography sx={{ mt: 1, fontWeight: 800, fontSize: '1.25rem', lineHeight: 1.3 }}>{p.me.sides} homes sold<br />in the last 12 months</Typography>
          <Typography sx={{ mt: 1, fontSize: '0.8125rem', color: 'text.secondary' }}>Reviews from sellers who used Housa. Prototype: made-up reviews.</Typography>

          <Box component="ul" sx={{ listStyle: 'none', m: 0, mt: 3, p: 0 }}>
            {p.reviews.map((r, i) => (
              <Box component="li" key={i} sx={{ py: 2.5, borderTop: 1, borderColor: 'm3.outlineVariant' }}>
                <Stack direction="row" alignItems="center" spacing={1}>
                  <Rating value={r.stars} readOnly size="small" aria-label={r.stars + ' out of 5 stars'} sx={{ color: 'success.main', '& .MuiRating-iconEmpty': { color: 'text.secondary' } }} />
                  <Typography sx={{ fontWeight: 800, fontSize: '0.875rem' }}>{r.stars === 5 ? 'Would recommend' : 'Likely to recommend'}</Typography>
                </Stack>
                <Typography sx={{ mt: 0.5, fontSize: '0.8125rem', fontWeight: 800 }}>{r.who}</Typography>
                <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{r.what}</Typography>
                <Typography sx={{ mt: 1.25, fontSize: '0.9375rem', lineHeight: 1.7 }}>{r.text}</Typography>
              </Box>
            ))}
          </Box>
        </Box>
      </Box>
    </Container>
  );
}
