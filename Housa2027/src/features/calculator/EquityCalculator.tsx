'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert, Box, Button, Card, Chip, Collapse, Container,
  Skeleton, Slider, Stack, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import EditOutlined from '@mui/icons-material/EditOutlined';
import ExpandMore from '@mui/icons-material/ExpandMore';
import LockOutlined from '@mui/icons-material/LockOutlined';
import NotificationsActiveOutlined from '@mui/icons-material/NotificationsActiveOutlined';
import { AddressSearch } from '@/components/AddressSearch';
import { HelpTip } from '@/components/HelpTip';
import { NumberField } from '@/components/NumberField';
import { PLATFORM_FEE, PLATFORM_FEE_NAME } from '@/lib/fees';
import { money } from '@/lib/money';
import type { AddressSuggestion, Fee, HomeEstimate } from '@/lib/types';
import { SaveHomeDialog } from './SaveHomeDialog';
import { buildScenarios, defaultClosingCosts, pctText } from './scenarios';
import { EquityBars } from './EquityBars';
import { FeeZoom } from './FeeZoom';
import { CompareTable } from './CompareTable';
import { estimate as lookupEstimate } from '@/lib/addressService';


export interface Sample { id: string; label: string; secondary: string }

export function EquityCalculator({ typical, samples }: { typical: { value: number; sampleSize: number }; samples: Sample[] }) {
  const router = useRouter();
  const [estimate, setEstimate] = useState<HomeEstimate | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [price, setPrice] = useState(0);
  const [payoff, setPayoff] = useState(0);
  const [buyerPct, setBuyerPct] = useState(3);
  // Estimated closing costs start at about 1% of the price and follow it until you type your own number.
  const [closingOverride, setClosingOverride] = useState<number | null>(null);
  // Slider ranges start from the estimate and stretch to include any number you type.
  const [bounds, setBounds] = useState({ price: { min: 0, max: 1 }, payoff: { min: 0, max: 1 }, agentPct: { min: 0.5, max: 3 }, agentFlat: { min: 1000, max: 20000 }, buyerPct: { min: 0, max: 3 }, closing: { min: 0, max: 30000 } });
  type BoundKey = keyof typeof bounds;
  const stretch = (k: BoundKey, v: number) =>
    setBounds((b) => (v < b[k].min || v > b[k].max ? { ...b, [k]: { min: Math.min(b[k].min, v), max: Math.max(b[k].max, v) } } : b));
  const closingCosts = closingOverride ?? defaultClosingCosts(price);
  const [customKind, setCustomKind] = useState<Fee['kind']>('percent');
  const [customPct, setCustomPct] = useState(typical.value); // starts at the typical Housa bid
  const [customFlat, setCustomFlat] = useState(6000);
  const [open, setOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [chartView, setChartView] = useState<'zoom' | 'whole'>('zoom');

  async function choose(s: AddressSuggestion) {
    setLoading(true);
    setError(null);
    try {
      const e = await lookupEstimate(s);
      setEstimate(e);
      setPrice(e.mid);
      setPayoff(e.payoffGuess);
      const r5k = (n: number) => Math.round(n / 5000) * 5000;
      const priceMax = r5k(e.high * 1.15);
      setBounds((b) => ({ ...b, price: { min: r5k(e.low * 0.85), max: priceMax }, payoff: { min: 0, max: Math.max(priceMax, e.payoffGuess) } }));
    } catch {
      setError('We could not look up that address. Check it and try again.');
    } finally {
      setLoading(false);
    }
  }

  // Carry the numbers to the seller request without putting the address in the URL.
  useEffect(() => {
    if (!estimate) return;
    try {
      sessionStorage.setItem('housa.calc', JSON.stringify({ estimate, price, payoff, buyerPct }));
    } catch { /* storage blocked */ }
  }, [estimate, price, payoff, buyerPct]);

  const sc = useMemo(() => {
    if (!estimate) return null;
    const customFee: Fee = customKind === 'percent' ? { kind: 'percent', value: customPct } : { kind: 'flat', value: customFlat };
    return buildScenarios({ price, payoff, buyerPct, typicalPct: typical.value, customFee, closingCosts });
  }, [estimate, price, payoff, buyerPct, customKind, customPct, customFlat, typical.value, closingCosts]);


  // ---------- Step 1: address ----------
  if (!estimate) {
    return (
      <Container maxWidth="md" sx={{ pt: { xs: 4, md: 8 } }}>
        <Typography variant="overline" color="text.primary" component="p">Free · No sign-up · Dallas–Fort Worth</Typography>
        <Typography variant="h1" sx={{ mt: 1, fontSize: { xs: '2rem', md: '2.8125rem' }, lineHeight: 1.2 }}>
          How much would you keep if you sold your home?
        </Typography>
        <Typography variant="body1" color="text.primary" sx={{ mt: 2, mb: 4, maxWidth: 560 }}>
          Enter your address. We will show your home’s value, what you owe, and the cash you could keep at different agent fees.
        </Typography>
        <Card sx={{ p: { xs: 2, sm: 3 }, bgcolor: 'm3.surfaceContainer' }}>
          <AddressSearch onSelect={choose} />
          {loading && <Skeleton variant="rounded" height={48} sx={{ mt: 2 }} aria-label="Looking up your home" />}
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
          <Typography variant="body2" color="text.secondary" sx={{ mt: 3, mb: 1 }} id="samples-label">
            Just looking? Try a sample home:
          </Typography>
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} role="group" aria-labelledby="samples-label">
            {samples.map((s) => (
              <Chip key={s.id} label={s.label} variant="outlined" onClick={() => choose({ ...s, source: 'housa' })} sx={{ minHeight: 40 }} />
            ))}
          </Stack>
        </Card>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 3, color: 'text.primary' }}>
          <LockOutlined fontSize="small" aria-hidden />
          <Typography variant="body2">Your address stays private. Agents only see it if you accept their bid.</Typography>
        </Stack>
      </Container>
    );
  }

  // ---------- Step 2: results, kept minimal. The full breakdown is one click away. ----------
  const all = sc!;
  const list = [all.traditional, all.housa, all.custom];
  const you = all.custom;
  const isTypical = customKind === 'percent' && Math.abs(customPct - typical.value) < 0.001;
  const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;
  const caption = { fontSize: '0.75rem', fontWeight: 800 } as const;

  return (
    <Container maxWidth="lg" sx={{ pt: { xs: 3, md: 6 } }}>
      <Card sx={{ p: { xs: 2.5, sm: 5, md: 7 } }}>
        {/* Address */}
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" flexWrap="wrap" sx={{ columnGap: 2, rowGap: 1 }}>
          <Box>
            <Typography variant="h1" sx={{ fontSize: { xs: '1.25rem', sm: '1.5rem' }, lineHeight: 1.3 }}>{estimate.label}</Typography>
            <Typography sx={{ mt: 0.5, fontSize: '0.875rem', color: 'text.secondary' }}>
              Worth about {money(estimate.low)} – {money(estimate.high)}
              <HelpTip k="homeValue" />
            </Typography>
          </Box>
          <Button variant="text" startIcon={<EditOutlined />} onClick={() => setEstimate(null)} sx={{ ml: 'auto' }}>Change address</Button>
        </Stack>

        {/* Sliders and the answer */}
        <Box sx={{ mt: { xs: 4, md: 7 }, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, columnGap: 10, rowGap: 6, alignItems: 'center' }}>
          <Stack spacing={4}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Stack direction="row" alignItems="center" spacing={0.25}>
                <Typography sx={quiet}>Mortgage balance</Typography>
                <HelpTip k="payoff" />
              </Stack>
              <NumberField inline label="Mortgage balance" unit="money" value={payoff} max={100_000_000} onChange={setPayoff} sx={{ width: 170 }} />
            </Stack>

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography sx={quiet}>Home sale price</Typography>
                <NumberField inline label="Home sale price" unit="money" value={price} max={100_000_000} onChange={(v) => { setPrice(v); stretch('price', v); }} sx={{ width: 170 }} />
              </Stack>
              <Slider aria-label="Home sale price" getAriaValueText={(v) => money(v)} value={price} min={bounds.price.min} max={bounds.price.max} step={5000} onChange={(_, v) => setPrice(v as number)} sx={{ display: 'block', py: '16px' }} />
              <Stack direction="row" justifyContent="space-between" sx={caption}><span>{money(bounds.price.min)}</span><span>{money(bounds.price.max)}</span></Stack>
            </Box>

            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Stack direction="row" alignItems="center" spacing={0.25}>
                  <Typography sx={quiet}>Commission to agent</Typography>
                  <HelpTip k="listingFee" />
                </Stack>
                {customKind === 'percent' ? (
                  <NumberField inline label="Commission to agent, percent" unit="percent" value={customPct} max={20} onChange={(v) => { setCustomPct(v); stretch('agentPct', v); }} sx={{ width: 120 }} />
                ) : (
                  <NumberField inline label="Commission to agent, flat fee" unit="money" value={customFlat} max={10_000_000} onChange={(v) => { setCustomFlat(v); stretch('agentFlat', v); }} sx={{ width: 170 }} />
                )}
              </Stack>
              {customKind === 'percent' ? (
                <Slider aria-label="Commission to agent" getAriaValueText={(v) => `${v}%`} value={customPct} min={bounds.agentPct.min} max={bounds.agentPct.max} step={0.05} onChange={(_, v) => setCustomPct(v as number)} sx={{ display: 'block', py: '16px' }} />
              ) : (
                <Slider aria-label="Commission to agent" getAriaValueText={(v) => money(v)} value={customFlat} min={bounds.agentFlat.min} max={bounds.agentFlat.max} step={250} onChange={(_, v) => setCustomFlat(v as number)} sx={{ display: 'block', py: '16px' }} />
              )}
              <Stack direction="row" justifyContent="space-between" sx={caption}>
                {customKind === 'percent'
                  ? <><span>{pctText(bounds.agentPct.min)}</span><span>{money(you.agent)}</span><span>{pctText(bounds.agentPct.max)}</span></>
                  : <><span>{money(bounds.agentFlat.min)}</span><span>{pctText((customFlat / price) * 100)}</span><span>{money(bounds.agentFlat.max)}</span></>}
              </Stack>
              <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" sx={{ mt: 2, gap: 1 }}>
                <ToggleButtonGroup exclusive size="small" value={customKind} onChange={(_, v) => v && setCustomKind(v)} aria-label="Fee type">
                  <ToggleButton value="percent" sx={{ px: 2, minHeight: 40, borderRadius: '7px 0 0 7px' }}>Percent</ToggleButton>
                  <ToggleButton value="flat" sx={{ px: 2, minHeight: 40, borderRadius: '0 7px 7px 0' }}>Flat fee</ToggleButton>
                </ToggleButtonGroup>
                {isTypical
                  ? <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>This is the typical Housa bid<HelpTip k="typicalHousa" /></Typography>
                  : <Button variant="text" size="small" onClick={() => { setCustomKind('percent'); setCustomPct(typical.value); }}>Use the typical Housa bid ({pctText(typical.value)})</Button>}
              </Stack>
            </Box>
          </Stack>

          <Box sx={{ textAlign: 'center' }}>
            <Stack direction="row" alignItems="center" justifyContent="center" spacing={0.25}>
              <Typography sx={quiet}>Estimated cash at close</Typography>
              <HelpTip k="cashAtClose" />
            </Stack>
            <Typography component="p" aria-live="polite" sx={{ color: 'success.main', fontWeight: 800, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em', lineHeight: 1.05, fontSize: { xs: '3.25rem', sm: '4.5rem' }, my: 1 }}>
              {money(you.youKeep)}
            </Typography>
            <Typography sx={{ fontWeight: 800 }}>
              {you.vsTraditional >= 0 ? `${money(you.vsTraditional)} more` : `${money(-you.vsTraditional)} less`} than a traditional 6% sale
            </Typography>
            <Button variant="contained" size="large" fullWidth onClick={() => router.push('/sell?from=calculator')} sx={{ mt: 4, maxWidth: 420, fontSize: '1.125rem' }}>
              Get offers from local agents
            </Button>
            <Box>
              <Button variant="text" startIcon={<NotificationsActiveOutlined />} onClick={() => setSaveOpen(true)} sx={{ mt: 1.5 }}>Email me a monthly update</Button>
            </Box>
          </Box>
        </Box>

        {/* The full breakdown, closed until asked for */}
        <Box sx={{ mt: { xs: 5, md: 7 }, borderTop: 1, borderColor: 'divider', pt: 1 }}>
          <Button
            variant="text" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="full-breakdown"
            endIcon={<ExpandMore sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />}
            sx={{ color: 'text.primary', px: 0, fontSize: '1rem' }}
          >
            {open ? 'Hide the full breakdown' : 'See the full breakdown'}
          </Button>
          <Collapse in={open} id="full-breakdown" unmountOnExit>
            <Stack spacing={6} sx={{ pt: 3 }}>
              {/* The other numbers that go into the math */}
              <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(3, minmax(0, 1fr))' }, alignItems: 'start' }}>
                <NumberField
                  label="Offer to the buyer’s agent" unit="percent" value={buyerPct} max={20} onChange={setBuyerPct}
                  helperText={buyerPct === 0 ? '$0. The buyer pays their own agent.' : `= ${money((price * buyerPct) / 100)}. A traditional sale is 3%.`}
                />
                <NumberField
                  label="Estimated closing costs" unit="money" value={closingCosts} max={10_000_000} onChange={setClosingOverride}
                  helperText={closingOverride == null ? 'Starts at about 1% of the price.' : <Box component="button" type="button" onClick={() => setClosingOverride(null)} sx={{ all: 'unset', cursor: 'pointer', textDecoration: 'underline', color: 'success.main', '&:focus-visible': { outline: '2px solid', outlineOffset: 2 } }}>Reset to about 1% of the price</Box>}
                />
                <Box>
                  <Stack direction="row" alignItems="center" spacing={0.25}>
                    <Typography sx={{ fontSize: '0.875rem', fontWeight: 800 }}>{PLATFORM_FEE_NAME}</Typography>
                    <HelpTip k="platformFee" />
                  </Stack>
                  <Typography sx={{ mt: 0.75, fontSize: '1.25rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(PLATFORM_FEE)}</Typography>
                  <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary', lineHeight: 1.6 }}>A flat fee, paid from your sale money at closing.</Typography>
                </Box>
              </Box>

              <Box>
                <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1.5} sx={{ mb: 2 }}>
                  <Typography variant="h6" component="h2">How much fees eat your cash</Typography>
                  <ToggleButtonGroup exclusive size="small" value={chartView} onChange={(_, v) => v && setChartView(v)} aria-label="Chart view">
                    <ToggleButton value="zoom" sx={{ px: 2, minHeight: 40, borderRadius: '7px 0 0 7px' }}>Zoom on fees</ToggleButton>
                    <ToggleButton value="whole" sx={{ px: 2, minHeight: 40, borderRadius: '0 7px 7px 0' }}>Whole equity</ToggleButton>
                  </ToggleButtonGroup>
                </Stack>
                {chartView === 'zoom' ? <FeeZoom scenarios={list} selected="custom" /> : <EquityBars scenarios={list} selected="custom" />}
              </Box>

              <Box>
                <Typography variant="h6" component="h2" sx={{ mb: 2 }}>The math, line by line</Typography>
                <CompareTable scenarios={list} price={price} selected="custom" />
              </Box>

              <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary', lineHeight: 1.7 }}>
                These are estimates, not an appraisal or an offer. Housa does not set agent fees; agents set their own when they bid. The typical Housa bid is the middle of {typical.sampleSize} sample full-service bids.
              </Typography>
            </Stack>
          </Collapse>
        </Box>
      </Card>

      <SaveHomeDialog open={saveOpen} onClose={() => setSaveOpen(false)} estimate={estimate} youKeep={you.youKeep} onStartRequest={() => router.push('/sell?from=calculator')} />
    </Container>
  );
}
