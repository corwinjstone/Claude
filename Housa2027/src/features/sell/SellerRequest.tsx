'use client';
// Screen 2: seller request, kept minimal. One panel: address, a row of details, two sliders,
// one big number, one button. Layout follows the "My listings" frame in the Housa Figma file.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Card, Checkbox, Collapse, Container, FormControlLabel, MenuItem, Select, Slider, Stack, Typography } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircle';
import { AddressSearch } from '@/components/AddressSearch';
import { HelpTip } from '@/components/HelpTip';
import { NumberField } from '@/components/NumberField';
import { estimate as lookupEstimate } from '@/lib/addressService';
import { PLATFORM_FEE } from '@/lib/fees';
import { money } from '@/lib/money';
import type { AddressSuggestion } from '@/lib/types';
import { defaultClosingCosts, pctText } from '@/features/calculator/scenarios';
import { EMPTY, STORE, type Listing } from './listing';
import { net } from '@/features/seller/terms';
import { Breakdown } from '@/features/seller/TermsPanels';

const DEFAULT_BOUNDS = { price: { min: 100_000, max: 1_000_000 }, pct: { min: 1, max: 4 } };

const opts = (...v: string[]) => v.map((x) => ({ value: x, label: x }));
const BEDS = [...['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: `${v} bed${v === '1' ? '' : 's'}` })), { value: '6', label: '6+ beds' }];
const BATHS = [...['1', '1.5', '2', '2.5', '3', '3.5'].map((v) => ({ value: v, label: `${v} bath${v === '1' ? '' : 's'}` })), { value: '4', label: '4+ baths' }];
const SQFT = opts('Under 1,500 sq ft', '1,500–2,000 sq ft', '2,000–2,500 sq ft', '2,500–3,000 sq ft', '3,000–4,000 sq ft', 'Over 4,000 sq ft');
const TYPES = opts('House', 'Townhome', 'Condo');
const TIMELINES = opts('As soon as possible', 'In 1–3 months', 'In 3–6 months', 'In 6–12 months');
const HELP = opts('Full service', 'List & Negotiate', 'Price & Negotiate', 'Contract to Close', 'Pricing Consult');
const sqftRange = (n: number) => SQFT[n < 1500 ? 0 : n < 2000 ? 1 : n < 2500 ? 2 : n < 3000 ? 3 : n < 4000 ? 4 : 5].value;

/** A quiet dropdown: shows its name until you pick something. */
function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <Select
      size="small" displayEmpty value={value} onChange={(e) => onChange(e.target.value)}
      SelectDisplayProps={{ 'aria-label': label }}
      renderValue={(v) => (v ? options.find((o) => o.value === v)?.label ?? v : label)}
      sx={{ minHeight: 44, minWidth: 120, fontSize: '0.9375rem', color: value ? 'text.primary' : 'text.secondary', '& .MuiSelect-select': { py: 1.25 } }}
    >
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </Select>
  );
}

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;

export function SellerRequest() {
  const [l, setL] = useState<Listing>(EMPTY);
  const [bounds, setBounds] = useState(DEFAULT_BOUNDS);
  const [view, setView] = useState<'form' | 'done'>('form');
  const [error, setError] = useState<string | null>(null);
  const [searchKey, setSearchKey] = useState(0);
  const [showMath, setShowMath] = useState(false);
  const set = (patch: Partial<Listing>) => setL((x) => ({ ...x, ...patch }));
  const fit = (x: Listing) =>
    setBounds((b) => ({
      price: x.price > 0 ? { min: Math.min(b.price.min, x.price), max: Math.max(b.price.max, x.price) } : b.price,
      pct: { min: Math.min(b.pct.min, x.pct), max: Math.max(b.pct.max, x.pct) },
    }));

  // Pick up a saved listing, or the numbers carried over from the calculator.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORE);
      if (saved) { const x = { ...EMPTY, ...JSON.parse(saved) } as Listing; setL(x); fit(x); setSearchKey((k) => k + 1); return; }
      const calc = JSON.parse(sessionStorage.getItem('housa.calc') ?? 'null');
      if (calc?.estimate) {
        const d = calc.estimate.details;
        const x: Listing = {
          ...EMPTY, address: calc.estimate.label, zip: calc.estimate.zip, neighborhood: d?.neighborhood ?? '',
          beds: d?.beds ? String(Math.min(d.beds, 6)) : '', baths: d?.baths ? String(Math.min(d.baths, 4)) : '', sqft: d?.sqft ? sqftRange(d.sqft) : '',
          price: calc.price, payoff: calc.payoff, buyerPct: calc.buyerPct ?? 0,
        };
        setL(x);
        setSearchKey((k) => k + 1);
        setBounds({ ...DEFAULT_BOUNDS, price: { min: Math.min(calc.estimate.low * 0.85, x.price), max: Math.max(calc.estimate.high * 1.15, x.price) } });
      }
    } catch { /* storage blocked */ }
  }, []);

  async function choose(s: AddressSuggestion) {
    setError(null);
    try {
      const e = await lookupEstimate(s);
      const d = e.details;
      set({
        address: e.label, zip: e.zip, neighborhood: d?.neighborhood ?? '', price: e.mid, payoff: e.payoffGuess,
        beds: d?.beds ? String(Math.min(d.beds, 6)) : l.beds, baths: d?.baths ? String(Math.min(d.baths, 4)) : l.baths, sqft: d?.sqft ? sqftRange(d.sqft) : l.sqft,
      });
      const r5k = (n: number) => Math.round(n / 5000) * 5000;
      setBounds((b) => ({ ...b, price: { min: r5k(e.low * 0.85), max: r5k(e.high * 1.15) } }));
    } catch {
      setError('We could not look up that address. Check it and try again.');
    }
  }

  // Same rules as the calculator: agent fees, the $995 platform fee and about 1% closing costs all come out.
  const agent = (l.price * l.pct) / 100;
  const buyer = (l.price * l.buyerPct) / 100;
  const closing = l.price > 0 ? defaultClosingCosts(l.price) : 0;
  const cash = l.price > 0 ? l.price - l.payoff - agent - buyer - PLATFORM_FEE - closing : 0;

  function save() {
    if (!l.address) return setError('Add your home address first.');
    if (l.price <= 0) return setError('Add a sale price.');
    const x = { ...l, savedAt: new Date().toISOString() };
    setL(x);
    try { localStorage.setItem(STORE, JSON.stringify(x)); } catch { /* prototype only */ }
    setError(null);
    setView('done');
  }
  function remove() {
    try { localStorage.removeItem(STORE); sessionStorage.removeItem('housa.calc'); } catch { /* prototype only */ }
    setL(EMPTY); setBounds(DEFAULT_BOUNDS); setError(null); setSearchKey((k) => k + 1);
  }

  const cashFigure = (
    <Typography component="p" aria-live="polite" sx={{ color: 'success.main', fontWeight: 800, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em', lineHeight: 1.05, fontSize: { xs: '3.25rem', sm: '4.5rem' }, my: 1 }}>
      {money(cash)}
    </Typography>
  );

  // ---------- After "Create listing" ----------
  if (view === 'done') {
    const area = [l.neighborhood, l.zip].filter(Boolean).join(', ') || 'your area';
    return (
      <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
        <Card sx={{ p: { xs: 3, sm: 7 }, textAlign: 'center' }}>
          <CheckCircle aria-hidden sx={{ fontSize: 48, color: 'primary.main', bgcolor: '#fff', borderRadius: '50%' }} />
          <Typography variant="h1" sx={{ mt: 2, fontSize: { xs: '2rem', sm: '2.8125rem' }, lineHeight: 1.15 }}>Your home is listed</Typography>
          <Typography sx={{ mt: 1.5, color: 'text.secondary' }}>
            {l.hide ? `Agents can now bid. They see ${area}, not your address.` : 'Agents can now bid on your home.'}
          </Typography>
          <Typography sx={{ ...quiet, mt: 6 }}>Estimated cash at close</Typography>
          {cashFigure}
          <Typography sx={{ color: 'text.secondary' }}>
            {money(l.price)} sale price · {pctText(l.pct)} to your agent
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="center" sx={{ mt: 6 }}>
            <Button component={Link} href="/seller/bids" variant="contained" size="large" sx={{ minWidth: 240 }}>See offers from agents</Button>
            <Button variant="text" size="large" onClick={() => setView('form')}>Edit listing</Button>
          </Stack>
        </Card>
      </Container>
    );
  }

  // ---------- The listing ----------
  return (
    <Container maxWidth="lg" sx={{ pt: { xs: 3, md: 6 } }}>
      <Card sx={{ p: { xs: 2.5, sm: 5, md: 7 } }}>
        <Typography variant="h1" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>Sell my home</Typography>

        {/* Address */}
        <AddressSearch key={searchKey} onSelect={choose} compact defaultText={l.address} />
        <Stack direction="row" justifyContent="flex-end" sx={{ mt: 0.5 }}>
          <FormControlLabel
            sx={{ mr: 0, ml: 'auto' }}
            control={<Checkbox checked={l.hide} onChange={(e) => set({ hide: e.target.checked })} sx={{ color: 'text.primary', '&.Mui-checked': { color: 'success.main' } }} />}
            label={<Typography sx={{ fontSize: '0.875rem', fontWeight: 800 }}>Hide address (recommended)</Typography>}
          />
        </Stack>

        {/* Details */}
        <Stack direction="row" justifyContent="space-between" alignItems="flex-end" flexWrap="wrap" sx={{ mt: 3, gap: 3 }}>
          <Box>
            <Typography sx={{ ...quiet, mb: 1 }} id="details-label">Property details</Typography>
            <Stack direction="row" flexWrap="wrap" useFlexGap gap={1} role="group" aria-labelledby="details-label">
              <Pick label="Beds" value={l.beds} onChange={(v) => set({ beds: v })} options={BEDS} />
              <Pick label="Baths" value={l.baths} onChange={(v) => set({ baths: v })} options={BATHS} />
              <Pick label="Sq. ft." value={l.sqft} onChange={(v) => set({ sqft: v })} options={SQFT} />
              <Pick label="Home type" value={l.type} onChange={(v) => set({ type: v })} options={TYPES} />
              <Pick label="When to sell" value={l.timeline} onChange={(v) => set({ timeline: v })} options={TIMELINES} />
              <Pick label="Help wanted" value={l.help} onChange={(v) => set({ help: v })} options={HELP} />
            </Stack>
          </Box>
          <Box sx={{ ml: { md: 'auto' } }}>
            <Typography sx={{ ...quiet, mb: 1, textAlign: { md: 'right' } }}>Mortgage balance</Typography>
            <NumberField inline label="Mortgage balance" unit="money" value={l.payoff} max={100_000_000} onChange={(v) => set({ payoff: v })} sx={{ width: 170 }} />
          </Box>
        </Stack>

        {/* Sliders and the answer */}
        <Box sx={{ mt: { xs: 5, md: 9 }, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, columnGap: 10, rowGap: 6, alignItems: 'center' }}>
          <Stack spacing={4}>
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography sx={quiet}>Home sale price</Typography>
                <NumberField inline label="Home sale price" unit="money" value={l.price} max={100_000_000} onChange={(v) => { set({ price: v }); fit({ ...l, price: v }); }} sx={{ width: 170 }} />
              </Stack>
              <Slider aria-label="Home sale price" getAriaValueText={money} value={l.price} min={bounds.price.min} max={bounds.price.max} step={5000} onChange={(_, v) => set({ price: v as number })} sx={{ display: 'block', py: '16px' }} />
              <Stack direction="row" justifyContent="space-between" sx={{ fontSize: '0.75rem', fontWeight: 800 }}>
                <span>{money(bounds.price.min)}</span><span>{money(bounds.price.max)}</span>
              </Stack>
            </Box>
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Stack direction="row" alignItems="center" spacing={0.25}>
                  <Typography sx={quiet}>Commission to agent</Typography>
                  <HelpTip k="listingFee" />
                </Stack>
                <NumberField inline label="Commission to agent, percent" unit="percent" value={l.pct} max={20} onChange={(v) => { set({ pct: v }); fit({ ...l, pct: v }); }} sx={{ width: 120 }} />
              </Stack>
              <Slider aria-label="Commission to agent" getAriaValueText={(v) => `${v}%`} value={l.pct} min={bounds.pct.min} max={bounds.pct.max} step={0.05} onChange={(_, v) => set({ pct: v as number })} sx={{ display: 'block', py: '16px' }} />
              <Stack direction="row" justifyContent="space-between" sx={{ fontSize: '0.75rem', fontWeight: 800 }}>
                <span>{pctText(bounds.pct.min)}</span><span>{money(agent)}</span><span>{pctText(bounds.pct.max)}</span>
              </Stack>
            </Box>
          </Stack>

          <Box sx={{ textAlign: 'center' }}>
            <Typography sx={quiet}>Estimated cash at close</Typography>
            {cashFigure}
            {error && <Alert severity="error" sx={{ mt: 2, textAlign: 'left' }}>{error}</Alert>}
            <Button variant="contained" size="large" fullWidth onClick={save} sx={{ mt: 3, maxWidth: 420, fontSize: '1.125rem' }}>
              {l.savedAt ? 'Save listing' : 'Create listing'}
            </Button>
            {l.savedAt && (
              <Box><Button variant="text" onClick={remove} sx={{ mt: 2, color: 'error.main' }}>Delete listing</Button></Box>
            )}
          </Box>
        </Box>

        {/* The one line of fine print */}
        <Typography sx={{ mt: { xs: 5, md: 8 }, fontSize: '0.8125rem', lineHeight: 1.7, color: 'text.secondary' }}>
          {l.price > 0 ? (
            <>
              After your mortgage, {money(agent)} to your agent{buyer > 0 ? `, ${money(buyer)} to the buyer’s agent` : ''}, the {money(PLATFORM_FEE)} platform fee
              <HelpTip k="platformFee" /> and about {money(closing)} in closing costs.{' '}
            </>
          ) : 'Free to list. Agents bid, you choose. '}
          {l.price > 0 && (
            <Box component="button" type="button" onClick={() => setShowMath((x) => !x)} aria-expanded={showMath} aria-controls="sell-breakdown" sx={{ all: 'unset', cursor: 'pointer', color: 'success.main', textDecoration: 'underline', '&:focus-visible': { outline: '3px solid', outlineOffset: 2 } }}>
              {showMath ? 'Hide the full breakdown' : 'See the full breakdown'}
            </Box>
          )}
        </Typography>
        <Collapse in={showMath && l.price > 0} id="sell-breakdown" unmountOnExit>
          <Box sx={{ mt: 2 }}>
            <Breakdown
              cols={[
                // A traditional sale: 3% to each agent and no platform fee.
                { name: 'Traditional 6%', n: (() => { const t = net(l.price, 3, l.payoff, 3); return { ...t, platform: 0, cash: t.cash + PLATFORM_FEE }; })() },
                { name: 'Your terms', n: net(l.price, l.pct, l.payoff, l.buyerPct), strong: true },
              ]}
            />
          </Box>
        </Collapse>
      </Card>
    </Container>
  );
}
