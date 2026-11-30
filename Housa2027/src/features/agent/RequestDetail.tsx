'use client';
// Screens 3b and 3c: one request, all inside one dark panel.
// Header: the home. Left: the terms (or the area before details unlock). Right: notes to the homeowner, like an email thread.
// Stages: attribution gate -> details unlocked and the bid -> bid sent -> the seller picks you.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Alert, Box, Button, Checkbox, Container, FormControlLabel, IconButton, InputBase, MenuItem, Radio, RadioGroup, Rating, Slider, Stack, TextField,
  ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import ArrowBack from '@mui/icons-material/ArrowBack';
import AttachFile from '@mui/icons-material/AttachFile';
import CheckCircle from '@mui/icons-material/CheckCircle';
import Close from '@mui/icons-material/Close';
import LockOutlined from '@mui/icons-material/LockOutlined';
import Verified from '@mui/icons-material/Verified';
import { NumberField } from '@/components/NumberField';
import { PLATFORM_FEE, PLATFORM_FEE_NAME } from '@/lib/fees';
import { money } from '@/lib/money';
import type { FairShareRules, PackageId } from '@/lib/types';
import { pctText } from '@/features/calculator/scenarios';
import { ACCEPTED, type Choice } from '@/features/seller/terms';
import { AreaMap } from './AreaMap';
import { MY_REQUEST_ID } from './fromListing';
import { BIDS, GATES, PACKAGES, blocks, logView, read, write, type Gate, type Me, type MyBid, type Req } from './types';

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;
const r5k = (n: number) => Math.round(n / 5000) * 5000;
const r250 = (n: number) => Math.round(n / 250) * 250;
// The white cards from the Housa design. Fixed colors, so they read the same in light and dark themes.
const PAPER = { bg: '#ffffff', ink: '#0b1a33', soft: '#4f5b70', link: '#0050d6', line: '#dde3ec' };
const since = (h: number) => (h < 24 ? h + (h === 1 ? ' hour' : ' hours') : Math.round(h / 24) + (Math.round(h / 24) === 1 ? ' day' : ' days'));
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'minmax(110px, auto) 1fr', columnGap: 3, rowGap: 1.25 }}>
      {rows.map(([k, v]) => (
        <Box key={k} sx={{ display: 'contents' }}>
          <Typography component="dt" sx={{ color: 'text.secondary', fontSize: '0.9375rem' }}>{k}</Typography>
          <Typography component="dd" sx={{ m: 0, fontWeight: 800, fontSize: '0.9375rem' }}>{v}</Typography>
        </Box>
      ))}
    </Box>
  );
}

function Initials({ name, size = 48 }: { name: string; size?: number }) {
  return (
    <Box aria-hidden sx={{ width: size, height: size, flexShrink: 0, borderRadius: '50%', bgcolor: '#005FF2', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: size * 0.36 }}>
      {name.split(' ').map((w) => w[0]).join('').slice(0, 2)}
    </Box>
  );
}

/** One message in the thread: a white card, like an email. */
function Note({ from, org, at, subject, files, children }: { from: string; org?: string; at?: string; subject?: string; files?: string[]; children: React.ReactNode }) {
  return (
    <Box component="article" aria-label={'Message from ' + from} sx={{ bgcolor: PAPER.bg, color: PAPER.ink, borderRadius: 1, boxShadow: '0 4px 18px rgba(0,0,0,0.35)' }}>
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ px: { xs: 2, sm: 3 }, py: 2, borderBottom: `1px solid ${PAPER.line}` }}>
        {org ? <Initials name={from} /> : null}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {subject && <Typography sx={{ fontWeight: 800, fontSize: '1.0625rem' }}>{subject}</Typography>}
          <Typography sx={{ fontWeight: 800, color: org ? PAPER.link : PAPER.ink, fontSize: org ? '1.125rem' : '0.8125rem' }}>{from}</Typography>
          {org && <Typography sx={{ fontSize: '0.8125rem', fontWeight: 700, color: PAPER.link }}>{org}</Typography>}
        </Box>
        {at && <Typography sx={{ fontSize: '0.75rem', color: PAPER.soft, textAlign: 'right', maxWidth: 120 }}>{at}</Typography>}
      </Stack>
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 2.5, fontSize: '0.9375rem', lineHeight: 1.75, '& p': { m: 0, mb: 1.5 }, '& p:last-child': { mb: 0 } }}>{children}</Box>
      {files && files.length > 0 && (
        <Box component="ul" aria-label="Attachments" sx={{ listStyle: 'none', m: 0, px: { xs: 2, sm: 3 }, py: 1.5, borderTop: `1px solid ${PAPER.line}` }}>
          {files.map((f) => (
            <Stack key={f} component="li" direction="row" spacing={1} alignItems="center" sx={{ color: PAPER.link, fontWeight: 700, fontSize: '0.875rem', py: 0.25 }}>
              <AttachFile aria-hidden sx={{ fontSize: 18, transform: 'rotate(45deg)' }} /><span>{f}</span>
            </Stack>
          ))}
        </Box>
      )}
    </Box>
  );
}

/** A white terms card: the seller's terms (muted) or yours. */
function TermsCard({ title, price, pct, flat, muted, label }: { title: string; price: number; pct?: number; flat?: number; muted?: boolean; label: string }) {
  const dollars = flat ?? (pct != null ? (price * pct) / 100 : null);
  const share = flat != null ? (flat / price) * 100 : pct;
  const ink = muted ? PAPER.soft : PAPER.ink;
  return (
    <Box>
      <Typography sx={{ ...quiet, textAlign: 'center', mb: 1 }}>{title}</Typography>
      <Box role="group" aria-label={label} sx={{ bgcolor: PAPER.bg, color: ink, borderRadius: 1, px: 1.5, py: 2.5, textAlign: 'center', fontVariantNumeric: 'tabular-nums', outline: muted ? 'none' : '3px solid', outlineColor: 'success.main' }}>
        <Typography sx={{ fontWeight: 800, fontSize: { xs: '1.625rem', sm: '2rem' }, lineHeight: 1.1, color: 'inherit' }}>{dollars != null ? money(dollars) : 'Open'}</Typography>
        <Typography sx={{ fontSize: '0.8125rem', color: PAPER.soft }}>{dollars != null ? 'Total commission' : 'to offers'}</Typography>
        <Typography sx={{ mt: 2, fontSize: '0.75rem', color: PAPER.soft }}>Home price</Typography>
        <Typography sx={{ fontWeight: 800, fontSize: '1.125rem', color: 'inherit' }}>{money(price)}</Typography>
        <Typography sx={{ mt: 1, fontSize: '0.75rem', color: PAPER.soft }}>Commission</Typography>
        <Typography sx={{ fontWeight: 800, fontSize: '1.125rem', color: 'inherit' }}>{share != null ? pctText(share) + (flat != null ? ' (flat fee)' : '') : 'Not set'}</Typography>
      </Box>
    </Box>
  );
}

/** A value with a slider under it and a typeable box beside the label. */
function SliderRow({ label, value, onChange, min, max, step, unit, ends, disabled }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; unit: 'money' | 'percent'; ends: [string, string]; disabled?: boolean;
}) {
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ gap: 2 }}>
        <Typography sx={{ ...quiet, color: 'text.primary' }}>{label}</Typography>
        <NumberField inline disabled={disabled} label={label} unit={unit} value={value} max={unit === 'money' ? 100_000_000 : 20} onChange={onChange} sx={{ width: 170 }} />
      </Stack>
      <Slider
        disabled={disabled} aria-label={label} value={Math.min(max, Math.max(min, value))} min={min} max={max} step={step}
        getAriaValueText={(v) => (unit === 'money' ? money(v) : v + '%')} onChange={(_, v) => onChange(v as number)} sx={{ display: 'block', py: '16px' }}
      />
      <Stack direction="row" justifyContent="space-between" sx={{ fontSize: '0.75rem', fontWeight: 800 }}><span>{ends[0]}</span><span>{ends[1]}</span></Stack>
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
  const [won, setWon] = useState<Choice | null>(null);
  const [stars, setStars] = useState<number | null>(null);
  const [otherBids, setOtherBids] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const proofRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);
  // Two columns when the panel itself is wide enough, wherever it sits.
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= 860));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  // The bid being written
  const wanted = PACKAGES.find((p) => p.id === r.stage2.packageWanted)!;
  const ask = r.stage2.askPrice, askPct = r.stage2.pct;
  const [terms, setTerms] = useState<'agree' | 'change'>(askPct != null ? 'agree' : 'change');
  const [packageId, setPackageId] = useState<PackageId>(wanted.id);
  const [kind, setKind] = useState<'percent' | 'flat'>('percent');
  const [fee, setFee] = useState(askPct ?? 4);
  const [price, setPrice] = useState(ask);
  const [coversFee, setCoversFee] = useState(false);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<string[]>([]);

  useEffect(() => {
    const allBids = read<Record<string, MyBid>>(BIDS, {});
    setGate(read<Record<string, Gate>>(GATES, {})[r.id] ?? null);
    setBid(allBids[r.id] ?? null);
    setOtherBids(Object.keys(allBids).filter((k) => k !== r.id).length);
    // The seller's own listing: did they pick this agent on "Offers from agents"?
    const acc = r.id === MY_REQUEST_ID ? read<Choice | null>(ACCEPTED, null) : null;
    setWon(acc && acc.offer.agent.id === me.id ? acc : null);
    try { setStars(Number(localStorage.getItem('housa.agent.rated.' + r.id)) || null); } catch { /* ignore */ }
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
  const agree = () => { setTerms('agree'); setPackageId(wanted.id); setKind('percent'); setFee(askPct ?? 4); setPrice(ask); };
  const switchKind = (k: 'percent' | 'flat') => {
    // Keep the same dollars when switching between percent and flat.
    setFee(k === 'flat' ? r250((price * fee) / 100) : Math.round(((fee / price) * 100) / 0.05) * 0.05);
    setKind(k);
  };
  const feeDollars = kind === 'percent' ? (price * fee) / 100 : fee;
  const send = () => {
    if (fee <= 0) return setError('Enter the total commission.');
    if (price <= 0) return setError('Enter the sale price you suggest.');
    if (note.trim().length < 40) return setError('Write the homeowner a short note about your plan (at least 40 letters).');
    saveBid({ packageId, kind, fee, price, coversFee, plan: note.trim(), files, at: new Date().toISOString() });
    setError(null);
  };

  const used = me.bidsThisWeek + otherBids;
  const why = bid ? [] : blocks(me, r, rules, used);
  const pkg = PACKAGES.find((p) => p.id === packageId)!;
  const band = money(r.priceLow) + ' – ' + money(r.priceHigh);
  const unlocked = gate?.answer === 'no';
  const composing = ready && unlocked && !bid && !won && why.length === 0;
  const title = won ? won.listing.address.split(',')[0] : r.address ? r.address.split(',')[0] : unlocked ? r.stage2.street : r.neighborhood;
  const lo = r5k(r.priceLow * 0.8), hi = r5k(r.priceHigh * 1.25);

  // ---------- The thread on the right: newest first ----------
  const sellerNote = (
    <Note from="Homeowner" subject={'Selling ' + (r.address ? r.address.split(',')[0] : r.stage2.street)} at={'Posted ' + since(r.hoursAgo) + ' ago'}>
      <p>Hello agents,</p>
      <p>
        I want to sell my {r.beds}-bedroom home {r.timeline === 'As soon as possible' ? 'as soon as possible' : r.timeline.toLowerCase()}. I’m asking about {money(ask)} and I offer {r.stage2.feePreference.toLowerCase()}.
      </p>
      <p>I’d like help with: {r.stage2.services.join(', ').toLowerCase()} ({wanted.name}).</p>
      <p>Condition: {r.stage2.condition.toLowerCase()}. {r.stage2.notes}</p>
    </Note>
  );
  const myNote = bid && (
    <Note from={me.name} org={me.brokerage} at={when(bid.at)} files={bid.files}>
      {bid.plan.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}
    </Note>
  );

  // ---------- Left column ----------
  let left: React.ReactNode;
  let right: React.ReactNode;
  if (!ready) {
    left = <Box sx={{ minHeight: 240 }} />; right = null;
  } else if (!unlocked) {
    left = (
      <>
        <AreaMap seed={r.id} label={'Approximate area in ' + r.neighborhood} height={200} />
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1.5, color: 'text.secondary' }}>
          <LockOutlined fontSize="small" aria-hidden />
          <Typography sx={{ fontSize: '0.8125rem' }}>{r.address ? 'The seller chose to show their address.' : 'Approximate area. You get the address only if the seller picks you.'}</Typography>
        </Stack>
        <Box sx={{ mt: 3 }}>
          <Facts rows={[...(r.address ? [['Address', r.address] as [string, string]] : []), ['Price range', band], ['Beds', r.beds], ['Baths', r.baths], ['Size', r.sqft], ['Timeline', r.timeline], ['Photos', r.photos ? r.photos + ' interior photos' : 'None yet']]} />
        </Box>
      </>
    );
    right = gate?.answer === 'yes' ? (
      <Box>
        <Typography component="h3" sx={{ fontWeight: 800, fontSize: '1.5rem' }}>You can’t view this request</Typography>
        <Typography sx={{ mt: 1.5, color: 'text.secondary', lineHeight: 1.6 }}>
          You said this property or owner is already your client, referral or prospect. If you have proof, such as a listing agreement or dated emails, send it and Housa will review it.
        </Typography>
        {gate.proof
          ? <Alert severity="success" sx={{ mt: 2 }}>Sent: {gate.proof}. Housa will review it.</Alert>
          : (
            <Box sx={{ mt: 3 }}>
              <Button variant="outlined" onClick={() => proofRef.current?.click()}>Upload proof</Button>
              <input ref={proofRef} type="file" accept=".pdf,image/*" hidden tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) saveGate({ ...gate, proof: f.name }); }} />
            </Box>
          )}
        <Box><Button variant="text" size="small" onClick={() => saveGate(null)} sx={{ mt: 2 }}>Prototype: answer again</Button></Box>
      </Box>
    ) : !signing ? (
      <Box>
        <Typography sx={quiet}>Before you see more</Typography>
        <Typography component="h3" sx={{ mt: 1, fontWeight: 800, fontSize: { xs: '1.25rem', sm: '1.5rem' }, lineHeight: 1.3 }}>
          Is this property or its owner already your client, a referral sent to you, or a prospect you have contacted?
        </Typography>
        <Stack direction="row" spacing={1.5} sx={{ mt: 3 }}>
          <Button variant="contained" size="large" onClick={() => { setSigning(true); setError(null); }} sx={{ minWidth: 120 }}>No</Button>
          <Button variant="outlined" size="large" onClick={() => saveGate({ answer: 'yes', at: new Date().toISOString() })} sx={{ minWidth: 120 }}>Yes</Button>
        </Stack>
      </Box>
    ) : (
      <Box>
        <Typography sx={quiet}>Before you see more</Typography>
        <Typography component="h3" sx={{ mt: 1, fontWeight: 800, fontSize: '1.5rem' }}>Attribution Agreement</Typography>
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
      </Box>
    );
  } else if (won) {
    // ---------- The seller picked you ----------
    const total = (won.offer.price * won.offer.pct) / 100;
    left = (
      <Box sx={{ textAlign: 'center', py: { xs: 1, sm: 3 } }} role="status">
        <Stack direction="row" spacing={1} justifyContent="center" alignItems="center">
          <Typography component="h3" sx={{ fontWeight: 800, fontSize: { xs: '2rem', sm: '2.75rem' }, lineHeight: 1.1 }}>Congratulations!</Typography>
          <Verified aria-hidden sx={{ fontSize: 36, color: 'success.main' }} />
        </Stack>
        <Typography sx={{ mt: 1.5, fontSize: { xs: '1.125rem', sm: '1.375rem' }, lineHeight: 1.4 }}>
          The owners at <strong>{won.listing.address.split(',')[0]}</strong> picked you to sell their home.
        </Typography>
        <Stack direction="row" justifyContent="center" sx={{ mt: 3, columnGap: 3, rowGap: 0.5, flexWrap: 'wrap', color: 'success.main', fontWeight: 800 }}>
          <span>{won.signedBy ?? 'The homeowner'}</span><span>{won.listing.address}</span>
        </Stack>
        <Typography sx={{ mt: 4, ...quiet }}>Total commission to sell the home</Typography>
        <Typography variant="moneyHero" component="p" sx={{ fontSize: { xs: '3rem', sm: '4.5rem' }, lineHeight: 1.05 }}>{money(total)}</Typography>
        <Typography sx={{ mt: 2, ...quiet }}>Home sale price</Typography>
        <Typography sx={{ fontWeight: 800, fontSize: '1.75rem', fontVariantNumeric: 'tabular-nums' }}>{money(won.offer.price)}</Typography>
        <Box sx={{ mt: 5 }}>
          <Typography id={'rate-' + r.id} sx={{ fontWeight: 800, fontSize: '1.375rem', color: 'success.main' }}>How did we do?</Typography>
          <Typography sx={{ fontSize: '0.875rem', color: 'text.secondary' }}>Rate your Housa experience so far.</Typography>
          <Rating
            name={'rate-' + r.id} value={stars} size="large" aria-labelledby={'rate-' + r.id}
            onChange={(_, v) => { setStars(v); try { localStorage.setItem('housa.agent.rated.' + r.id, String(v ?? '')); } catch { /* ignore */ } }}
            sx={{ mt: 1, color: 'success.main', '& .MuiRating-iconEmpty': { color: 'text.secondary' } }}
          />
          {stars ? <Typography role="status" sx={{ fontSize: '0.875rem' }}>Thanks for the feedback.</Typography> : null}
        </Box>
      </Box>
    );
    right = (
      <Stack spacing={3}>
        <Note from="Homeowner" subject={'Re: ' + won.listing.address.split(',')[0]} at={won.signedAt ? when(won.signedAt) : undefined}>
          <p>Hello {me.name.split(' ')[0]},</p>
          <p>I accept your terms: {money(won.offer.price)} and a {pctText(won.offer.pct)} total commission. Let’s get my home sold.</p>
          <p>Thank you, {won.signedBy?.split(' ')[0] ?? 'the homeowner'}</p>
        </Note>
        {myNote}
        {sellerNote}
      </Stack>
    );
  } else if (bid) {
    // ---------- Bid sent ----------
    left = (
      <Box>
        <Box role="status">
          <Typography component="h3" sx={{ fontWeight: 300, fontSize: { xs: '1.75rem', sm: '2.25rem' }, lineHeight: 1.2 }}>
            Your bid has been sent to the homeowner at <Box component="strong" sx={{ fontWeight: 800 }}>{title}</Box>
          </Typography>
          <Typography sx={{ mt: 2, fontWeight: 800, fontSize: '1.125rem' }}>The homeowner will now review your bid and consider your offer.</Typography>
          <Typography sx={{ mt: 1, fontSize: '0.875rem', color: 'text.secondary' }}>{me.broker}, your broker, approves bids before sellers see them. In this prototype it goes straight to the seller.</Typography>
        </Box>
        <Box sx={{ mt: 3, maxWidth: 300 }}>
          <TermsCard title="Your terms" label="Your terms" price={bid.price} pct={bid.kind === 'percent' ? bid.fee : undefined} flat={bid.kind === 'flat' ? bid.fee : undefined} />
        </Box>
        <Box sx={{ mt: 2 }}>
          <Facts rows={[['Package', PACKAGES.find((p) => p.id === bid.packageId)!.name], ['Platform fee', bid.coversFee ? 'You credit the seller ' + money(PLATFORM_FEE) : 'Paid by the seller']]} />
        </Box>
        <Button variant="text" size="small" onClick={() => saveBid(null)} sx={{ mt: 2, color: 'error.main' }}>Withdraw bid</Button>
      </Box>
    );
    right = <Stack spacing={3}>{myNote}{sellerNote}</Stack>;
  } else if (why.length > 0) {
    left = (
      <Box>
        <Typography component="h3" sx={{ fontWeight: 800, fontSize: '1.5rem' }}>You can’t bid on this one</Typography>
        <Box component="ul" sx={{ mt: 1.5, mb: 0, pl: 2.5, display: 'grid', rowGap: 1, lineHeight: 1.6 }}>{why.map((w) => <li key={w}>{w}</li>)}</Box>
        <Typography sx={{ mt: 2, fontSize: '0.8125rem', color: 'text.secondary' }}>These fair-share rules give every agent a fair chance at requests.</Typography>
      </Box>
    );
    right = sellerNote;
  } else {
    // ---------- Write the bid ----------
    left = (
      <Stack spacing={3}>
        <Stack direction="row" alignItems="center" spacing={1}>
          <CheckCircle aria-hidden sx={{ color: 'success.main' }} />
          <Typography sx={quiet}>Details unlocked · signed by {gate!.signedBy}</Typography>
        </Stack>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2 }}>
          <TermsCard muted title="Seller’s terms" label="Seller’s terms" price={ask} pct={askPct} />
          <TermsCard title="Your terms" label="Your terms" price={price} pct={kind === 'percent' ? fee : undefined} flat={kind === 'flat' ? fee : undefined} />
        </Box>
        <RadioGroup row aria-label="Terms" value={terms} onChange={(e) => (e.target.value === 'agree' ? agree() : setTerms('change'))} sx={{ justifyContent: 'center', columnGap: 2 }}>
          <FormControlLabel value="agree" disabled={askPct == null} control={<Radio sx={{ color: 'text.primary', '&.Mui-checked': { color: 'success.main' } }} />} label="Agree to terms" />
          <FormControlLabel value="change" control={<Radio sx={{ color: 'text.primary', '&.Mui-checked': { color: 'success.main' } }} />} label="Change terms" />
        </RadioGroup>

        <SliderRow label="Home sale price" unit="money" value={price} onChange={(v) => { setTerms('change'); setPrice(v); }} min={lo} max={hi} step={5000} ends={[money(lo), money(hi)]} disabled={terms === 'agree'} />
        {kind === 'percent'
          ? <SliderRow label="Total commission" unit="percent" value={fee} onChange={(v) => { setTerms('change'); setFee(v); }} min={1} max={6} step={0.05} ends={['1%', '6%']} disabled={terms === 'agree'} />
          : <SliderRow label="Total commission, flat" unit="money" value={fee} onChange={(v) => { setTerms('change'); setFee(v); }} min={1000} max={r250(price * 0.06)} step={250} ends={[money(1000), money(r250(price * 0.06))]} disabled={terms === 'agree'} />}
        {terms === 'change' && (
          <ToggleButtonGroup exclusive size="small" value={kind} onChange={(_, v) => v && switchKind(v)} aria-label="Commission type">
            <ToggleButton value="percent" sx={{ px: 2, minHeight: 40, borderRadius: '7px 0 0 7px' }}>Percent</ToggleButton>
            <ToggleButton value="flat" sx={{ px: 2, minHeight: 40, borderRadius: '0 7px 7px 0' }}>Flat fee</ToggleButton>
          </ToggleButtonGroup>
        )}
        <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', lineHeight: 1.6 }}>
          {money(feeDollars)} is the whole commission for both sides ({pctText((feeDollars / price) * 100)} of the price). You agree the buyer’s agent’s share with them and pay it out of this. Housa takes none of it: the seller pays the {money(PLATFORM_FEE)} {PLATFORM_FEE_NAME}.
        </Typography>

        <Box>
          <TextField select label="Package" value={packageId} disabled={terms === 'agree'} onChange={(e) => { setTerms('change'); setPackageId(e.target.value as PackageId); }}>
            {PACKAGES.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}{p.id === wanted.id ? ' (what the seller wants)' : ''}</MenuItem>)}
          </TextField>
          <Typography sx={{ mt: 1, fontSize: '0.875rem', color: 'text.secondary', lineHeight: 1.6 }}>
            <strong>You do:</strong> {pkg.agent}. <strong>Seller does:</strong> {pkg.seller.toLowerCase()}.
          </Typography>
        </Box>
        <FormControlLabel
          control={<Checkbox checked={coversFee} onChange={(e) => setCoversFee(e.target.checked)} sx={{ color: 'text.primary', '&.Mui-checked': { color: 'success.main' } }} />}
          label={<Typography sx={{ fontSize: '0.9375rem' }}>Credit the seller {money(PLATFORM_FEE)} to cover the platform fee (optional)</Typography>}
        />
      </Stack>
    );
    right = (
      <Stack spacing={3}>
        {/* Your reply, written in place like an email */}
        <Box sx={{ bgcolor: PAPER.bg, color: PAPER.ink, borderRadius: 1, boxShadow: '0 4px 18px rgba(0,0,0,0.35)', '&:focus-within': { outline: '3px solid', outlineColor: 'success.main' } }}>
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ px: { xs: 2, sm: 3 }, py: 2, borderBottom: `1px solid ${PAPER.line}` }}>
            <Initials name={me.name} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 800, color: PAPER.link, fontSize: '1.125rem' }}>{me.name}</Typography>
              <Typography sx={{ fontSize: '0.8125rem', fontWeight: 700, color: PAPER.link }}>{me.brokerage}</Typography>
            </Box>
            <Typography sx={{ fontSize: '0.75rem', color: PAPER.soft }}>Draft</Typography>
          </Stack>
          <InputBase
            multiline minRows={7} fullWidth value={note} onChange={(e) => setNote(e.target.value)}
            placeholder={'Hello homeowner,\n\nTell them how you would sell this home, and why your price.'}
            inputProps={{ 'aria-label': 'Note to the homeowner', 'aria-describedby': 'note-help' }}
            sx={{ px: { xs: 2, sm: 3 }, py: 2.5, color: PAPER.ink, fontSize: '0.9375rem', lineHeight: 1.75, bgcolor: 'transparent', borderRadius: 0, minHeight: 0, alignItems: 'flex-start', '& textarea::placeholder': { color: PAPER.soft, opacity: 1 } }}
          />
          {files.length > 0 && (
            <Box component="ul" aria-label="Attachments" sx={{ listStyle: 'none', m: 0, px: { xs: 2, sm: 3 }, py: 1, borderTop: `1px solid ${PAPER.line}` }}>
              {files.map((f) => (
                <Stack key={f} component="li" direction="row" spacing={1} alignItems="center" sx={{ color: PAPER.link, fontWeight: 700, fontSize: '0.875rem' }}>
                  <AttachFile aria-hidden sx={{ fontSize: 18, transform: 'rotate(45deg)' }} /><Box component="span" sx={{ flex: 1 }}>{f}</Box>
                  <IconButton aria-label={'Remove ' + f} onClick={() => setFiles((x) => x.filter((y) => y !== f))} sx={{ color: PAPER.soft }}><Close fontSize="small" /></IconButton>
                </Stack>
              ))}
            </Box>
          )}
        </Box>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: '12px !important', gap: 2, flexWrap: 'wrap' }}>
          <Button variant="text" startIcon={<AttachFile sx={{ transform: 'rotate(45deg)' }} />} onClick={() => filesRef.current?.click()} sx={{ ml: -1 }}>Add attachment</Button>
          <input ref={filesRef} type="file" multiple hidden tabIndex={-1} aria-hidden onChange={(e) => { const n = [...(e.target.files ?? [])].map((f) => f.name); setFiles((x) => [...new Set([...x, ...n])]); e.target.value = ''; }} />
          <Typography id="note-help" sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>The homeowner reads this first. Comps and a pricing report help.</Typography>
        </Stack>
        <Box>
          <Typography sx={quiet}>Every bid promises</Typography>
          <Box component="ul" sx={{ mt: 1, mb: 0, pl: 2.5, display: 'grid', rowGap: 0.5, fontSize: '0.9375rem', color: 'text.secondary', lineHeight: 1.6 }}>
            <li>On the MLS within 5 days</li>
            <li>A written report every week, and replies within 24 hours</li>
            <li>You do the work yourself. No hand-offs without the seller’s written OK</li>
          </Box>
        </Box>
        {sellerNote}
      </Stack>
    );
  }

  const panel = (
    <Box ref={box} component="article" aria-labelledby={'req-title-' + r.id} sx={{ bgcolor: 'm3.surfaceContainerLow', borderRadius: 1, overflow: 'hidden', border: 1, borderColor: 'm3.outlineVariant' }}>
      {/* Header */}
      <Stack direction="row" alignItems="center" sx={{ bgcolor: 'm3.surfaceContainerLowest', px: { xs: 2, sm: 3.5 }, py: 2.5, gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1, minWidth: 220 }}>
          <Typography id={'req-title-' + r.id} variant="h1" component={pane ? 'h2' : 'h1'} sx={{ fontSize: { xs: '1.5rem', sm: '1.875rem' }, lineHeight: 1.2 }}>{title}</Typography>
          <Typography sx={{ mt: 0.5, fontWeight: 700, fontSize: '0.9375rem' }}>
            {r.city}, TX · {r.beds} bd / {r.baths} ba · {r.sqft}
          </Typography>
          <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>
            {r.zip} · posted {since(r.hoursAgo)} ago · {r.bids} of {rules.bidSlotsPerRequest} bid slots taken
          </Typography>
        </Box>
        {pane && <Button variant="text" startIcon={<ArrowBack />} onClick={onClose} sx={{ color: 'text.primary' }}>Map and listings</Button>}
      </Stack>

      {/* Body: two columns when there is room */}
      <Box sx={{ display: 'grid', gridTemplateColumns: wide ? 'minmax(0, 5fr) minmax(0, 7fr)' : 'minmax(0, 1fr)' }}>
        <Box component="section" aria-label={unlocked ? 'Terms' : 'Area and basics'} sx={{ p: { xs: 2, sm: 3.5 }, borderRight: wide ? 1 : 0, borderBottom: wide ? 0 : 1, borderColor: 'm3.outlineVariant' }}>{left}</Box>
        <Box component="section" aria-labelledby={'notes-' + r.id} sx={{ p: { xs: 2, sm: 3.5 } }}>
          <Typography id={'notes-' + r.id} component="h3" sx={{ ...quiet, mb: 1.5 }}>{unlocked ? 'Notes to the homeowner' : 'Attribution'}</Typography>
          {right}
        </Box>
      </Box>

      {/* Footer: send */}
      {composing && (
        <Box sx={{ borderTop: 1, borderColor: 'm3.outlineVariant', px: { xs: 2, sm: 3.5 }, py: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
          <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', flex: 1, minWidth: 220 }}>
            Bid {used + 1} of {rules.weeklyBidCap} this week · {rules.bidSlotsPerRequest - r.bids} slots left · one bid per {me.team ? 'team' : 'agent'}. {me.broker}, your broker, approves it before the seller sees it.
          </Typography>
          {error && <Alert severity="error" sx={{ flexBasis: '100%', order: -1 }}>{error}</Alert>}
          <Button variant="contained" size="large" onClick={send} sx={{ minWidth: 220, fontSize: '1.0625rem' }}>Send to owner</Button>
        </Box>
      )}
    </Box>
  );

  if (pane) return panel;
  return (
    <Container maxWidth="xl" sx={{ pt: { xs: 2, md: 3 } }}>
      <Button component={Link} href="/agent" variant="text" startIcon={<ArrowBack />} sx={{ color: 'text.primary', ml: -1, mb: 1 }}>Requests</Button>
      {panel}
    </Container>
  );
}
