'use client';
// Screen 5: review the agent's terms, sign two short documents (mock), then the confirmation.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Card, Checkbox, Container, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircle';
import { PLATFORM_FEE, PLATFORM_FEE_NAME } from '@/lib/fees';
import { money } from '@/lib/money';
import { pctText } from '@/features/calculator/scenarios';
import { Avatar } from './Offers';
import { ACCEPTED, CHOICE, contact, net, read, write, type Choice } from './terms';
import { Breakdown, TermsCompare } from './TermsPanels';

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;
const title = { fontSize: { xs: '2rem', sm: '2.8125rem' }, lineHeight: 1.15 } as const;

function Doc({ name, points, checked, onChange }: { name: string; points: string[]; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Box sx={{ borderRadius: 2, border: 1, borderColor: checked ? 'success.main' : 'divider', p: { xs: 2.5, sm: 3 } }}>
      <Typography component="h2" sx={{ fontWeight: 800, fontSize: '1.125rem' }}>{name}</Typography>
      <Box component="ul" sx={{ m: 0, mt: 1.5, pl: 2.5, display: 'grid', rowGap: 0.75, color: 'text.secondary', fontSize: '0.9375rem', lineHeight: 1.6 }}>
        {points.map((p) => <li key={p}>{p}</li>)}
      </Box>
      <FormControlLabel
        sx={{ mt: 1.5 }}
        control={<Checkbox checked={checked} onChange={(e) => onChange(e.target.checked)} sx={{ color: 'text.primary', '&.Mui-checked': { color: 'success.main' } }} />}
        label={<Typography sx={{ fontWeight: 800, fontSize: '0.9375rem' }}>I have read this and I sign it</Typography>}
      />
    </Box>
  );
}

export function Accept() {
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [step, setStep] = useState<'review' | 'sign' | 'done'>('review');
  const [agree, setAgree] = useState(false);
  const [signed, setSigned] = useState({ addendum: false, escrow: false });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const pending = read<Choice>(CHOICE), done = read<Choice>(ACCEPTED);
    if (pending) setChoice(pending);
    else if (done) { setChoice(done); setStep('done'); }
    setReady(true);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  if (!ready) return <Container maxWidth="md" sx={{ pt: 6, minHeight: 400 }} />;
  if (!choice) {
    return (
      <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
        <Card sx={{ p: { xs: 3, sm: 7 }, textAlign: 'center' }}>
          <Typography variant="h1" sx={title}>Pick an offer first</Typography>
          <Button component={Link} href="/seller/bids" variant="contained" size="large" sx={{ mt: 4 }}>See offers from agents</Button>
        </Card>
      </Container>
    );
  }

  const { offer: o, listing: l } = choice;
  const a = o.agent;
  const mine = net(l.price, l.pct, l.payoff);
  const theirs = net(o.price, o.pct, l.payoff);
  const street = l.address.split(',')[0];

  const agentLine = (
    <Stack direction="row" spacing={2} alignItems="center" justifyContent="center" sx={{ mt: 3 }}>
      <Avatar name={a.name} />
      <Box sx={{ textAlign: 'left' }}>
        <Typography sx={{ fontSize: '1.25rem', lineHeight: 1.25, color: 'success.main' }}>{a.name}</Typography>
        <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{a.brokerage}</Typography>
      </Box>
    </Stack>
  );

  // ---------- 3. Done ----------
  if (step === 'done') {
    const c = contact(a);
    return (
      <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
        <Card sx={{ p: { xs: 3, sm: 7 }, textAlign: 'center' }}>
          <Typography variant="h1" sx={title}>Congratulations!</Typography>
          <Typography sx={{ mt: 1.5, fontSize: { xs: '1.125rem', sm: '1.5rem' }, lineHeight: 1.35 }}>
            You’ve selected <strong>{a.name}</strong> to sell <strong>{street}</strong>
            <CheckCircle aria-hidden sx={{ ml: 1, verticalAlign: 'middle', color: 'primary.main', bgcolor: '#fff', borderRadius: '50%' }} />
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="center" sx={{ mt: 2, columnGap: 3, rowGap: 0.5, color: 'success.main', fontWeight: 800, fontSize: '0.9375rem' }}>
            <span>{a.name}</span><span>{c.email}</span><span>{c.phone}</span>
          </Stack>

          <Typography sx={{ ...quiet, mt: 6 }}>Estimated cash at close</Typography>
          <Typography component="p" sx={{ color: 'success.main', fontWeight: 800, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em', lineHeight: 1.05, fontSize: { xs: '3.25rem', sm: '4.5rem' }, my: 1 }}>{money(theirs.cash)}</Typography>
          <Typography sx={{ color: 'text.secondary' }}>{money(o.price)} home price · {money(theirs.commission)} total commission · {pctText(o.pct)}</Typography>

          <Box sx={{ mt: 6, textAlign: 'left', maxWidth: 560, mx: 'auto' }}>
            <Typography sx={{ ...quiet, mb: 1.5 }}>What happens next</Typography>
            <Box component="ol" sx={{ m: 0, pl: 2.5, display: 'grid', rowGap: 1, lineHeight: 1.6 }}>
              <li>{a.name} can now see your address and contact details.</li>
              <li>{a.broker}, the broker at {a.brokerage}, signs the addendum.</li>
              <li>Your home goes on the MLS within 5 days.</li>
            </Box>
          </Box>

          <Box sx={{ mt: 6, textAlign: 'left' }}>
            <Typography sx={{ ...quiet, mb: 1 }}>Full breakdown</Typography>
            <Breakdown cols={[{ name: 'Agreed terms', n: theirs, strong: true }]} />
          </Box>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="center" sx={{ mt: 5 }}>
            <Button component={Link} href="/seller/progress" variant="contained" size="large" sx={{ minWidth: 240 }}>Track your sale</Button>
            <Button variant="text" size="large" sx={{ color: 'error.main' }} onClick={() => { write(ACCEPTED, null); write(CHOICE, null); write('housa.progress.v2', null); setChoice(null); }}>Start over (prototype)</Button>
          </Stack>
        </Card>
      </Container>
    );
  }

  // ---------- 2. Sign ----------
  if (step === 'sign') {
    const finish = () => {
      if (!signed.addendum || !signed.escrow) return setError('Tick both boxes to sign both documents.');
      if (name.trim().length < 3) return setError('Type your full name to sign.');
      const done: Choice = { ...choice, signedBy: name.trim(), signedAt: new Date().toISOString() };
      write(ACCEPTED, done); write(CHOICE, null); setChoice(done); setError(null); setStep('done');
    };
    return (
      <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
        <Card sx={{ p: { xs: 2.5, sm: 7 } }}>
          <Typography variant="h1" sx={{ ...title, textAlign: 'center' }}>Sign two short documents</Typography>
          <Typography sx={{ mt: 1.5, textAlign: 'center', color: 'text.secondary' }}>Here is what each one says, in plain words.</Typography>
          <Stack spacing={2.5} sx={{ mt: 5 }}>
            <Doc
              name="Listing Representation Addendum" checked={signed.addendum} onChange={(v) => setSigned((s) => ({ ...s, addendum: v }))}
              points={[
                `${a.name} sells your home for a total commission of ${pctText(o.pct)}, about ${money(theirs.commission)} at ${money(o.price)}.`,
                `That is the whole commission. ${a.name} pays the buyer’s agent out of it.`,
                'Your home is on the MLS within 5 days.',
                'You get a written report every week, and replies within 24 hours.',
                'If these promises are broken, you can end the listing.',
                `${a.broker}, the broker at ${a.brokerage}, signs it too.`,
              ]}
            />
            <Doc
              name="Irrevocable Escrow Payment Instruction" checked={signed.escrow} onChange={(v) => setSigned((s) => ({ ...s, escrow: v }))}
              points={[
                `It tells the title company that closes your sale to pay Housa’s ${money(PLATFORM_FEE)} ${PLATFORM_FEE_NAME} from your sale money.`,
                'You pay it only if your home sells.',
                'It is not recorded and it is not a lien on your home.',
              ]}
            />
          </Stack>
          <TextField sx={{ mt: 4 }} label="Type your full name to sign" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
          <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={1.5} justifyContent="center" sx={{ mt: 4 }}>
            <Button variant="text" size="large" onClick={() => { setError(null); setStep('review'); }}>Back</Button>
            <Button variant="contained" size="large" onClick={finish} sx={{ minWidth: 280, fontSize: '1.125rem' }}>Sign and finish</Button>
          </Stack>
          <Typography sx={{ mt: 3, textAlign: 'center', fontSize: '0.75rem', color: 'text.secondary' }}>Prototype: this is a practice signature. Nothing is sent.</Typography>
        </Card>
      </Container>
    );
  }

  // ---------- 1. Review ----------
  return (
    <Container maxWidth="md" sx={{ pt: { xs: 3, md: 6 } }}>
      <Card sx={{ p: { xs: 2.5, sm: 7 } }}>
        <Typography variant="h1" sx={{ ...title, textAlign: 'center' }}>Review the terms</Typography>
        {agentLine}
        <Box sx={{ mt: 5 }}><TermsCompare mine={mine} theirs={theirs} /></Box>
        <Box sx={{ mt: 5 }}>
          <Typography sx={{ ...quiet, mb: 1 }}>Full breakdown</Typography>
          <Breakdown cols={[{ name: 'Your terms', n: mine }, { name: 'Agent terms', n: theirs, strong: true }]} />
        </Box>
        <Box sx={{ mt: 5, textAlign: 'center' }}>
          <FormControlLabel
            control={<Checkbox checked={agree} onChange={(e) => { setAgree(e.target.checked); setError(null); }} sx={{ color: 'text.primary', '&.Mui-checked': { color: 'success.main' } }} />}
            label={<Typography sx={{ fontWeight: 800 }}>I accept these terms and choose this agent</Typography>}
          />
          {error && <Alert severity="error" sx={{ mt: 2, textAlign: 'left' }}>{error}</Alert>}
          <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={1.5} justifyContent="center" sx={{ mt: 2 }}>
            <Button component={Link} href="/seller/bids" variant="text" size="large">Back to offers</Button>
            <Button variant="contained" size="large" sx={{ minWidth: 280, fontSize: '1.125rem' }} onClick={() => (agree ? (setError(null), setStep('sign')) : setError('Tick the box to accept these terms.'))}>
              Accept these terms
            </Button>
          </Stack>
        </Box>
      </Card>
    </Container>
  );
}
