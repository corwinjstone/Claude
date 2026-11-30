'use client';
// Screen 7: the seller follows the sale, and can report a problem and send a release notice.
// The rules come from the Listing Representation Addendum (PRD module 8). Housa logs and notifies; it does not decide disputes.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Box, Button, Card, Container, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Radio, RadioGroup, Stack, Typography } from '@mui/material';
import Check from '@mui/icons-material/Check';
import { money } from '@/lib/money';
import { Avatar } from './Offers';
import { ACCEPTED, contact, net, read, write, type Choice } from './terms';

export const PROGRESS = 'housa.progress';

const STEPS = [
  { name: 'Signed', next: 'You and your agent agreed to terms.' },
  { name: 'Listed', next: 'Your agent puts your home on the MLS within 5 days.' },
  { name: 'Under contract', next: 'You accept a buyer’s offer.' },
  { name: 'Inspection', next: 'The buyer inspects your home.' },
  { name: 'Appraisal', next: 'The buyer’s lender confirms the value.' },
  { name: 'Clear to close', next: 'The paperwork is ready.' },
  { name: 'Closed', next: 'The sale is final and you get paid.' },
];

// Reasons written into the addendum. Misrepresentation has no fix window.
const REASONS = [
  { id: 'mls', text: 'My home was not on the MLS within 5 days' },
  { id: 'report', text: 'I did not get a weekly report, twice' },
  { id: 'reply', text: 'No reply for 48 hours, twice' },
  { id: 'services', text: 'Services in my package were not delivered' },
  { id: 'misrep', text: 'My agent misrepresented their license, sales record or plan', noWindow: true },
];

interface Problem { reason: string; reportedAt: string; fixBy: string | null; status: 'open' | 'fixed' | 'released'; skipped?: boolean }
interface State { done: number; dates: string[]; problem: Problem | null; log: { at: string; text: string }[] }

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const stamp = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function addBusinessDays(from: Date, n: number) {
  const d = new Date(from);
  while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n--; }
  return d;
}

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;
const title = { fontSize: { xs: '2rem', sm: '2.8125rem' }, lineHeight: 1.15 } as const;

export function Progress() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [s, setS] = useState<State | null>(null);
  const [picking, setPicking] = useState(false);
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const c = read<Choice>(ACCEPTED);
    setChoice(c);
    if (c) {
      const at = c.signedAt ?? new Date().toISOString();
      setS(read<State>(PROGRESS) ?? { done: 1, dates: [at], problem: null, log: [{ at, text: 'You signed the addendum and the payment instruction.' }] });
    }
    setReady(true);
  }, []);
  const save = (next: State) => { setS(next); write(PROGRESS, next); };

  if (!ready) return <Container maxWidth="md" sx={{ pt: 6, minHeight: 400 }} />;
  if (!choice || !s) {
    return (
      <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
        <Card sx={{ p: { xs: 3, sm: 7 }, textAlign: 'center' }}>
          <Typography variant="h1" sx={title}>No sale to track yet</Typography>
          <Typography sx={{ mt: 1.5, color: 'text.secondary' }}>Choose an agent and your milestones will show here.</Typography>
          <Button component={Link} href="/seller/bids" variant="contained" size="large" sx={{ mt: 4 }}>See offers from agents</Button>
        </Card>
      </Container>
    );
  }

  const { offer: o, listing: l } = choice;
  const a = o.agent, c = contact(a);
  const street = l.address.split(',')[0];
  const cash = net(o.price, o.pct, l.payoff, l.buyerPct).cash;
  const p = s.problem;
  const now = () => new Date().toISOString();
  const closed = s.done >= STEPS.length;
  const canRelease = p?.status === 'open' && (!p.fixBy || p.skipped || new Date(p.fixBy) <= new Date());

  const advance = () => { const at = now(); save({ ...s, done: s.done + 1, dates: [...s.dates, at], log: [{ at, text: `${a.name} marked “${STEPS[s.done].name}” done.` }, ...s.log] }); };
  const report = () => {
    const r = REASONS.find((x) => x.id === reason)!; const at = now();
    const fixBy = r.noWindow ? null : addBusinessDays(new Date(), 3).toISOString();
    save({ ...s, problem: { reason: r.text, reportedAt: at, fixBy, status: 'open' }, log: [{ at, text: `You reported a problem: ${r.text}. ${a.name} and ${a.broker} were told.` }, ...s.log] });
    setPicking(false); setReason('');
  };
  const fixed = () => { const at = now(); save({ ...s, problem: { ...p!, status: 'fixed' }, log: [{ at, text: 'You marked the problem as fixed.' }, ...s.log] }); };
  const release = () => { const at = now(); save({ ...s, problem: { ...p!, status: 'released' }, log: [{ at, text: `Release notice, signed by you, sent to ${a.name} and ${a.broker}.` }, ...s.log] }); setConfirming(false); };
  const reopen = () => { write(ACCEPTED, null); write(PROGRESS, null); router.push('/seller/bids'); };

  return (
    <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
      <Card sx={{ p: { xs: 2.5, sm: 7 } }}>
        <Typography variant="h1" sx={title}>Your sale</Typography>
        <Typography sx={{ mt: 1, color: 'text.secondary' }}>{l.address}</Typography>

        {/* Agent */}
        <Stack direction="row" spacing={2} alignItems="center" sx={{ mt: 4 }}>
          <Avatar name={a.name} />
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '1.25rem', lineHeight: 1.25, color: 'success.main' }}>{a.name}</Typography>
            <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', overflowWrap: 'anywhere' }}>{a.brokerage} · {c.phone} · {c.email}</Typography>
          </Box>
        </Stack>

        {/* Milestones */}
        <Typography component="h2" sx={{ ...quiet, mt: 6, mb: 2 }}>Milestones</Typography>
        <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {STEPS.map((st, i) => {
            const done = i < s.done, current = i === s.done && p?.status !== 'released';
            return (
              <Box component="li" key={st.name} aria-current={current ? 'step' : undefined} sx={{ display: 'flex', gap: 2, position: 'relative', pb: i < STEPS.length - 1 ? 3 : 0 }}>
                {i < STEPS.length - 1 && <Box aria-hidden sx={{ position: 'absolute', left: 13, top: 30, bottom: 2, width: 2, bgcolor: done ? 'success.main' : 'divider' }} />}
                <Box aria-hidden sx={{ width: 28, height: 28, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: done ? 'success.main' : 'transparent', color: 'success.contrastText', border: 2, borderColor: done ? 'success.main' : current ? 'text.primary' : 'divider' }}>
                  {done && <Check sx={{ fontSize: 18 }} />}
                </Box>
                <Box sx={{ pt: '2px' }}>
                  <Typography sx={{ fontWeight: done || current ? 800 : 400, color: done || current ? 'text.primary' : 'text.secondary' }}>
                    {st.name}
                    <Box component="span" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{done ? ', done' : current ? ', next' : ', not started'}</Box>
                  </Typography>
                  {done && <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{day(s.dates[i])}</Typography>}
                  {current && <Typography sx={{ fontSize: '0.875rem', color: 'text.secondary' }}>Next: {st.next}</Typography>}
                </Box>
              </Box>
            );
          })}
        </Box>
        {!closed && p?.status !== 'released' && (
          <Button variant="text" size="small" onClick={advance} sx={{ mt: 2 }}>Prototype: agent marks “{STEPS[s.done].name}” done</Button>
        )}

        {/* Money */}
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" sx={{ mt: 5, pt: 3, borderTop: 1, borderColor: 'divider', gap: 1 }}>
          <Box>
            <Typography sx={quiet}>{closed ? 'Cash at close' : 'Estimated cash at close'}</Typography>
            <Typography sx={{ color: 'success.main', fontWeight: 800, fontSize: { xs: '1.75rem', sm: '2.25rem' }, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>{money(cash)}</Typography>
          </Box>
          <Button component={Link} href="/seller/accept" variant="text">See the full breakdown</Button>
        </Stack>

        {/* Problems */}
        <Box sx={{ mt: 4, pt: 3, borderTop: 1, borderColor: 'divider' }}>
          {(!p || p.status === 'fixed') && (
            <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" sx={{ gap: 1.5 }}>
              <Typography sx={{ color: 'text.secondary', flex: 1, minWidth: 220 }}>
                {p?.status === 'fixed' ? 'Your last problem was marked fixed.' : 'Is your agent not keeping their promises?'}
              </Typography>
              {!closed && <Button variant="outlined" onClick={() => setPicking(true)}>Report a problem</Button>}
            </Stack>
          )}

          {p?.status === 'open' && (
            <Box role="status" sx={{ borderRadius: 2, border: 2, borderColor: 'error.main', p: { xs: 2.5, sm: 3 } }}>
              <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1.125rem' }}>Problem reported</Typography>
              <Typography sx={{ mt: 0.5 }}>{p.reason}.</Typography>
              <Typography sx={{ mt: 1.5, color: 'text.secondary', lineHeight: 1.6 }}>
                Reported {day(p.reportedAt)}. {a.name} and {a.broker}, the broker, have been told.{' '}
                {p.fixBy
                  ? canRelease ? `The 3 business days to fix it ended ${day(p.fixBy)}.` : `They have until ${day(p.fixBy)} to fix it (3 business days).`
                  : 'For this reason there is no waiting time.'}
              </Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 2.5 }}>
                {canRelease
                  ? <Button variant="contained" color="error" onClick={() => setConfirming(true)}>Send release notice</Button>
                  : <Button variant="text" size="small" onClick={() => save({ ...s, problem: { ...p, skipped: true } })}>Prototype: skip to {day(p.fixBy!)}</Button>}
                <Button variant="outlined" onClick={fixed}>It’s fixed</Button>
              </Stack>
            </Box>
          )}

          {p?.status === 'released' && (
            <Box role="status" sx={{ borderRadius: 2, border: 1, borderColor: 'divider', p: { xs: 2.5, sm: 3 } }}>
              <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1.125rem' }}>Release notice sent</Typography>
              <Typography sx={{ mt: 1, color: 'text.secondary', lineHeight: 1.6 }}>
                Housa sent the addendum’s standard notice, signed by you, to {a.name} and {a.broker}. The broker releases the listing under the addendum.
                Any disagreement is between you and the broker. Housa keeps the record but does not decide disputes.
              </Typography>
              <Button variant="contained" onClick={reopen} sx={{ mt: 2.5 }}>Reopen bidding</Button>
            </Box>
          )}
        </Box>

        {/* The record */}
        <Typography component="h2" sx={{ ...quiet, mt: 5, mb: 1 }}>Record</Typography>
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', rowGap: 1 }}>
          {s.log.map((e, i) => (
            <Box component="li" key={i} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '150px 1fr' }, columnGap: 2, fontSize: '0.875rem' }}>
              <Box component="span" sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{stamp(e.at)}</Box>
              <span>{e.text}</span>
            </Box>
          ))}
        </Box>
      </Card>

      {/* Pick a reason */}
      <Dialog open={picking} onClose={() => setPicking(false)} aria-labelledby="problem-title" fullWidth maxWidth="sm">
        <DialogTitle id="problem-title" sx={{ fontWeight: 800 }}>What went wrong?</DialogTitle>
        <DialogContent>
          <Typography sx={{ color: 'text.secondary', mb: 1.5, fontSize: '0.9375rem' }}>These are the reasons in your addendum. We will log it and tell {a.name} and their broker.</Typography>
          <RadioGroup aria-labelledby="problem-title" value={reason} onChange={(e) => setReason(e.target.value)}>
            {REASONS.map((r) => (
              <FormControlLabel key={r.id} value={r.id} label={r.text} sx={{ alignItems: 'flex-start', py: 0.5, '& .MuiFormControlLabel-label': { pt: '9px' } }} control={<Radio sx={{ color: 'text.primary', '&.Mui-checked': { color: 'success.main' } }} />} />
            ))}
          </RadioGroup>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="text" onClick={() => setPicking(false)}>Cancel</Button>
          <Button variant="contained" disabled={!reason} onClick={report}>Report it</Button>
        </DialogActions>
      </Dialog>

      {/* Confirm the release notice */}
      <Dialog open={confirming} onClose={() => setConfirming(false)} aria-labelledby="release-title" fullWidth maxWidth="xs">
        <DialogTitle id="release-title" sx={{ fontWeight: 800 }}>Send the release notice?</DialogTitle>
        <DialogContent>
          <Typography sx={{ color: 'text.secondary', lineHeight: 1.6 }}>
            This tells {a.name} and {a.broker} that you are ending the listing for {street} under your addendum. You cannot undo it here.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="text" onClick={() => setConfirming(false)}>Not yet</Button>
          <Button variant="contained" color="error" onClick={release}>Send notice</Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}
