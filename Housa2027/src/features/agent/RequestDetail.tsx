'use client';
// Screen 3b and 3c: one request. Stage 1 facts, then the attribution gate, then stage 2 details and the bid form.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Card, Checkbox, Container, FormControlLabel, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import ArrowBack from '@mui/icons-material/ArrowBack';
import CheckCircle from '@mui/icons-material/CheckCircle';
import LockOutlined from '@mui/icons-material/LockOutlined';
import { NumberField } from '@/components/NumberField';
import { PLATFORM_FEE, PLATFORM_FEE_NAME } from '@/lib/fees';
import { money } from '@/lib/money';
import type { FairShareRules, PackageId } from '@/lib/types';
import { pctText } from '@/features/calculator/scenarios';
import { AreaMap } from './AreaMap';
import { BIDS, GATES, PACKAGES, blocks, logView, read, write, type Gate, type Me, type MyBid, type Req } from './types';

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;
const r5k = (n: number) => Math.round(n / 5000) * 5000;

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'minmax(120px, auto) 1fr', columnGap: 3, rowGap: 1.25 }}>
      {rows.map(([k, v]) => (
        <Box key={k} sx={{ display: 'contents' }}>
          <Typography component="dt" sx={{ color: 'text.secondary', fontSize: '0.9375rem' }}>{k}</Typography>
          <Typography component="dd" sx={{ m: 0, fontWeight: 800, fontSize: '0.9375rem' }}>{v}</Typography>
        </Box>
      ))}
    </Box>
  );
}

/**
 * One request. On its own page (pane = false), or in the right column of the workspace like an email reading pane
 * (pane = true), where onClose goes back to the map and listings and onChange tells the inbox to refresh its chips.
 */
export function RequestDetail({ me, rules, r, pane = false, onClose, onChange }: {
  me: Me; rules: FairShareRules; r: Req; pane?: boolean; onClose?: () => void; onChange?: () => void;
}) {
  const [ready, setReady] = useState(false);
  const [gate, setGate] = useState<Gate | null>(null);
  const [signing, setSigning] = useState(false);
  const [name, setName] = useState('');
  const [bid, setBid] = useState<MyBid | null>(null);
  const [otherBids, setOtherBids] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // The bid being written
  const wanted = PACKAGES.find((p) => p.id === r.stage2.packageWanted)!;
  const [packageId, setPackageId] = useState<PackageId>(wanted.id);
  const [kind, setKind] = useState<'percent' | 'flat'>(wanted.kind);
  const [fee, setFee] = useState(wanted.start);
  const [price, setPrice] = useState(r5k((r.priceLow + r.priceHigh) / 2));
  const [coversFee, setCoversFee] = useState(false);
  const [plan, setPlan] = useState('');

  useEffect(() => {
    const allBids = read<Record<string, MyBid>>(BIDS, {});
    setGate(read<Record<string, Gate>>(GATES, {})[r.id] ?? null);
    setBid(allBids[r.id] ?? null);
    setOtherBids(Object.keys(allBids).filter((k) => k !== r.id).length);
    logView(me.id, r.id, 1);
    setReady(true);
  }, [me.id, r.id]);

  const saveGate = (g: Gate | null) => {
    const all = read<Record<string, Gate>>(GATES, {});
    if (g) all[r.id] = g; else delete all[r.id];
    write(GATES, all); setGate(g); onChange?.();
  };
  const saveBid = (b: MyBid | null) => {
    const all = read<Record<string, MyBid>>(BIDS, {});
    if (b) all[r.id] = b; else delete all[r.id];
    write(BIDS, all); setBid(b); onChange?.();
  };

  const sign = () => {
    if (name.trim().length < 3) return setError('Type your full name to sign.');
    saveGate({ answer: 'no', signedBy: name.trim(), at: new Date().toISOString() });
    logView(me.id, r.id, 2); setError(null); setSigning(false);
  };
  const pick = (id: PackageId) => { const p = PACKAGES.find((x) => x.id === id)!; setPackageId(id); setKind(p.kind); setFee(p.start); };
  const switchKind = (k: 'percent' | 'flat') => {
    // Keep the same dollars when switching between percent and flat.
    setFee(k === 'flat' ? Math.round((price * fee) / 100 / 50) * 50 : Math.round(((fee / price) * 100) / 0.05) * 0.05);
    setKind(k);
  };
  const feeDollars = kind === 'percent' ? (price * fee) / 100 : fee;
  const send = () => {
    if (fee <= 0) return setError('Enter the total commission.');
    if (price <= 0) return setError('Enter the list price you suggest.');
    if (plan.trim().length < 40) return setError('Tell the seller your plan in a sentence or two (at least 40 letters).');
    saveBid({ packageId, kind, fee, price, coversFee, plan: plan.trim(), at: new Date().toISOString() });
    setError(null);
  };

  const used = me.bidsThisWeek + otherBids;
  const why = bid ? [] : blocks(me, r, rules, used);
  const pkg = PACKAGES.find((p) => p.id === packageId)!;
  const band = money(r.priceLow) + ' – ' + money(r.priceHigh);

  return (
    <Container maxWidth={pane ? false : 'lg'} disableGutters={pane} sx={{ pt: pane ? 0 : { xs: 2, md: 4 } }}>
      {pane
        ? <Button variant="text" startIcon={<ArrowBack />} onClick={onClose} sx={{ color: 'text.primary', ml: -1 }}>Map and listings</Button>
        : <Button component={Link} href="/agent" variant="text" startIcon={<ArrowBack />} sx={{ color: 'text.primary', ml: -1 }}>Requests</Button>}
      <Typography variant="h1" component={pane ? 'h2' : 'h1'} sx={{ mt: 1, fontSize: pane ? { xs: '1.5rem', sm: '2rem' } : { xs: '1.75rem', sm: '2.5rem' }, lineHeight: 1.15 }}>{r.address ?? `${r.neighborhood}, ${r.city} ${r.zip}`}</Typography>
      <Typography sx={{ mt: 1 }}>Posted {r.hoursAgo < 24 ? r.hoursAgo + ' hours' : Math.round(r.hoursAgo / 24) + ' days'} ago · {r.bids} of {rules.bidSlotsPerRequest} bid slots taken</Typography>

      <Box sx={{ mt: 3, display: 'grid', gap: pane ? 2 : 3, alignItems: 'start', gridTemplateColumns: pane ? { xs: 'minmax(0, 1fr)', xl: 'minmax(0, 5fr) minmax(0, 7fr)' } : { xs: 'minmax(0, 1fr)', md: 'minmax(0, 5fr) minmax(0, 7fr)' } }}>
        {/* Stage 1: what every verified agent sees */}
        <Card sx={{ p: { xs: 2.5, sm: 3 } }}>
          <AreaMap seed={r.id} label={'Approximate area in ' + r.neighborhood} height={220} />
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1.5, color: 'text.secondary' }}>
            <LockOutlined fontSize="small" aria-hidden />
            <Typography sx={{ fontSize: '0.8125rem' }}>{r.address ? 'The seller chose to show their address.' : 'Approximate area. You get the address only if the seller accepts your bid.'}</Typography>
          </Stack>
          <Box sx={{ mt: 3 }}>
            <Facts rows={[...(r.address ? [['Address', r.address] as [string, string]] : []), ['Price range', band], ['Beds', r.beds], ['Baths', r.baths], ['Size', r.sqft], ['Timeline', r.timeline], ['Photos', r.photos ? r.photos + ' interior photos' : 'None yet']]} />
          </Box>
        </Card>

        <Stack spacing={3}>
          {!ready ? <Card sx={{ p: 3, minHeight: 240 }} /> : !gate ? (
            // ---------- The attribution gate ----------
            <Card sx={{ p: { xs: 2.5, sm: 4 } }}>
              <Typography sx={quiet}>Before you see more</Typography>
              {!signing ? (
                <>
                  <Typography component="h2" sx={{ mt: 1, fontWeight: 800, fontSize: { xs: '1.25rem', sm: '1.5rem' }, lineHeight: 1.3 }}>
                    Is this property or its owner already your client, a referral sent to you, or a prospect you have contacted?
                  </Typography>
                  <Stack direction="row" spacing={1.5} sx={{ mt: 3 }}>
                    <Button variant="contained" size="large" onClick={() => { setSigning(true); setError(null); }} sx={{ minWidth: 120 }}>No</Button>
                    <Button variant="outlined" size="large" onClick={() => saveGate({ answer: 'yes', at: new Date().toISOString() })} sx={{ minWidth: 120 }}>Yes</Button>
                  </Stack>
                </>
              ) : (
                <>
                  <Typography component="h2" sx={{ mt: 1, fontWeight: 800, fontSize: '1.5rem' }}>Attribution Agreement</Typography>
                  <Box component="ul" sx={{ mt: 1.5, mb: 0, pl: 2.5, display: 'grid', rowGap: 1, lineHeight: 1.6 }}>
                    <li>Housa is the first touch for this seller and this property.</li>
                    <li>For 12 months, any listing or sale of this property by you or {me.brokerage} runs through Housa, so the seller’s {money(PLATFORM_FEE)} platform fee applies.</li>
                    <li>If you break this, you are removed from Housa and owe a fixed platform-breach charge. It is never a share of your commission.</li>
                    <li>Housa logs this view with the time.</li>
                  </Box>
                  <TextField sx={{ mt: 3 }} label="Type your full name to sign" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
                  {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
                  <Stack direction="row" spacing={1.5} sx={{ mt: 3 }}>
                    <Button variant="contained" size="large" onClick={sign}>Sign and see details</Button>
                    <Button variant="text" size="large" onClick={() => { setSigning(false); setError(null); }}>Back</Button>
                  </Stack>
                  <Typography sx={{ mt: 2, fontSize: '0.75rem', color: 'text.secondary' }}>Prototype: this is a practice signature. Nothing is sent.</Typography>
                </>
              )}
            </Card>
          ) : gate.answer === 'yes' ? (
            // ---------- Blocked ----------
            <Card sx={{ p: { xs: 2.5, sm: 4 } }}>
              <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1.5rem' }}>You can’t view this request</Typography>
              <Typography sx={{ mt: 1.5, color: 'text.secondary', lineHeight: 1.6 }}>
                You said this property or owner is already your client, referral or prospect. If you have proof, such as a listing agreement or dated emails, send it and Housa will review it.
              </Typography>
              {gate.proof
                ? <Alert severity="success" sx={{ mt: 2 }}>Sent: {gate.proof}. Housa will review it.</Alert>
                : (
                  <Box sx={{ mt: 3 }}>
                    <Button variant="outlined" onClick={() => fileRef.current?.click()}>Upload proof</Button>
                    <input ref={fileRef} type="file" accept=".pdf,image/*" hidden tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) saveGate({ ...gate, proof: f.name }); }} />
                  </Box>
                )}
              <Box><Button variant="text" size="small" onClick={() => saveGate(null)} sx={{ mt: 2 }}>Prototype: answer again</Button></Box>
            </Card>
          ) : (
            <>
              {/* ---------- Stage 2: details ---------- */}
              <Card sx={{ p: { xs: 2.5, sm: 4 } }}>
                <Stack direction="row" alignItems="center" spacing={1}>
                  <CheckCircle aria-hidden sx={{ color: 'success.main' }} />
                  <Typography sx={quiet}>Details unlocked · signed by {gate.signedBy}</Typography>
                </Stack>
                <Box sx={{ mt: 2.5 }}>
                  <Facts rows={[
                    ['Street', r.stage2.street], ['Condition', r.stage2.condition], ['Seller’s notes', r.stage2.notes],
                    ['Commission offered', r.stage2.feePreference], ['Help they want', wanted.name], ['Services', r.stage2.services.join(', ')],
                  ]} />
                </Box>
              </Card>

              {/* ---------- The bid ---------- */}
              <Card sx={{ p: { xs: 2.5, sm: 4 } }}>
                {bid ? (
                  <>
                    <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1.5rem' }}>Bid sent</Typography>
                    <Typography sx={{ mt: 1, color: 'text.secondary', lineHeight: 1.6 }}>Waiting for {me.broker}, your broker, to approve it. The seller sees it after that.</Typography>
                    <Box sx={{ mt: 3 }}>
                      <Facts rows={[
                        ['Package', PACKAGES.find((p) => p.id === bid.packageId)!.name],
                        ['Total commission', bid.kind === 'percent' ? pctText(bid.fee) + ' · ' + money((bid.price * bid.fee) / 100) : money(bid.fee) + ' flat'],
                        ['List price', money(bid.price)],
                        ['Platform fee', bid.coversFee ? 'You credit the seller ' + money(PLATFORM_FEE) : 'Paid by the seller'],
                        ['Your plan', bid.plan],
                      ]} />
                    </Box>
                    <Button variant="text" size="small" onClick={() => saveBid(null)} sx={{ mt: 3, color: 'error.main' }}>Withdraw bid</Button>
                  </>
                ) : why.length > 0 ? (
                  <>
                    <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1.5rem' }}>You can’t bid on this one</Typography>
                    <Box component="ul" sx={{ mt: 1.5, mb: 0, pl: 2.5, display: 'grid', rowGap: 1, lineHeight: 1.6 }}>{why.map((w) => <li key={w}>{w}</li>)}</Box>
                    <Typography sx={{ mt: 2, fontSize: '0.8125rem', color: 'text.secondary' }}>These fair-share rules give every agent a fair chance at requests.</Typography>
                  </>
                ) : (
                  <>
                    <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1.5rem' }}>Your bid</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: '0.875rem', color: 'text.secondary' }}>
                      Bid {used + 1} of {rules.weeklyBidCap} this week · {rules.bidSlotsPerRequest - r.bids} slots left · one bid per {me.team ? 'team' : 'agent'}
                    </Typography>

                    <Stack spacing={3} sx={{ mt: 3 }}>
                      <Box>
                        <TextField select label="Package" value={packageId} onChange={(e) => pick(e.target.value as PackageId)}>
                          {PACKAGES.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}{p.id === wanted.id ? ' (what the seller wants)' : ''}</MenuItem>)}
                        </TextField>
                        <Typography sx={{ mt: 1, fontSize: '0.875rem', color: 'text.secondary', lineHeight: 1.6 }}>
                          <strong>You do:</strong> {pkg.agent}. <strong>Seller does:</strong> {pkg.seller.toLowerCase()}.
                        </Typography>
                      </Box>

                      <Box>
                        <ToggleButtonGroup exclusive size="small" value={kind} onChange={(_, v) => v && switchKind(v)} aria-label="Fee type" sx={{ mb: 2 }}>
                          <ToggleButton value="percent" sx={{ px: 2, minHeight: 40, borderRadius: '7px 0 0 7px' }}>Percent</ToggleButton>
                          <ToggleButton value="flat" sx={{ px: 2, minHeight: 40, borderRadius: '0 7px 7px 0' }}>Flat fee</ToggleButton>
                        </ToggleButtonGroup>
                        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '1fr 1fr' } }}>
                          <NumberField
                            label={kind === 'percent' ? 'Total commission, percent' : 'Total commission, flat'} unit={kind === 'percent' ? 'percent' : 'money'} value={fee} max={kind === 'percent' ? 20 : 10_000_000} onChange={setFee}
                            helperText={'Seller offers: ' + r.stage2.feePreference.toLowerCase()}
                          />
                          <NumberField label="List price you suggest" unit="money" value={price} max={100_000_000} onChange={setPrice} helperText={'Estimate: ' + band} />
                        </Box>
                        <Box role="status" sx={{ mt: 2, borderRadius: 2, px: 2.5, py: 1.75, bgcolor: 'm3.surfaceContainerHighest', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 1 }}>
                          <Typography sx={{ fontSize: '0.9375rem' }}>Total commission at this price</Typography>
                          <Typography sx={{ fontWeight: 800, fontSize: '1.375rem', fontVariantNumeric: 'tabular-nums' }}>
                            {money(feeDollars - (coversFee ? PLATFORM_FEE : 0))}
                            <Box component="span" sx={{ ml: 1, fontWeight: 400, fontSize: '0.875rem', color: 'text.secondary' }}>{pctText((feeDollars / price) * 100)} of the price</Box>
                          </Typography>
                        </Box>
                        <Typography sx={{ mt: 1, fontSize: '0.8125rem', color: 'text.secondary' }}>This is the whole commission for both sides. You agree the buyer’s agent’s share with them and pay it out of this. Housa takes none of it: the seller pays the {money(PLATFORM_FEE)} {PLATFORM_FEE_NAME}.</Typography>
                      </Box>

                      <FormControlLabel
                        control={<Checkbox checked={coversFee} onChange={(e) => setCoversFee(e.target.checked)} sx={{ color: 'text.primary', '&.Mui-checked': { color: 'success.main' } }} />}
                        label={<Typography sx={{ fontSize: '0.9375rem' }}>Credit the seller {money(PLATFORM_FEE)} to cover the platform fee (optional)</Typography>}
                      />

                      <TextField label="Your plan for this home" multiline minRows={3} value={plan} onChange={(e) => setPlan(e.target.value)} helperText="Two or three plain sentences. The seller reads this first." />

                      <Box>
                        <Typography sx={quiet}>Every bid promises</Typography>
                        <Box component="ul" sx={{ mt: 1, mb: 0, pl: 2.5, display: 'grid', rowGap: 0.5, fontSize: '0.9375rem', color: 'text.secondary', lineHeight: 1.6 }}>
                          <li>On the MLS within 5 days</li>
                          <li>A written report every week, and replies within 24 hours</li>
                          <li>You do the work yourself. No hand-offs without the seller’s written OK</li>
                        </Box>
                      </Box>

                      {error && <Alert severity="error">{error}</Alert>}
                      <Box>
                        <Button variant="contained" size="large" onClick={send} sx={{ minWidth: 240, fontSize: '1.125rem' }}>Send bid</Button>
                        <Typography sx={{ mt: 1.5, fontSize: '0.8125rem', color: 'text.secondary' }}>{me.broker}, your broker, approves it before the seller sees it.</Typography>
                      </Box>
                    </Stack>
                  </>
                )}
              </Card>
            </>
          )}
        </Stack>
      </Box>
    </Container>
  );
}
