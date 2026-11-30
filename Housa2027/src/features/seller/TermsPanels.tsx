'use client';
import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { HelpTip } from '@/components/HelpTip';
import { PLATFORM_FEE_NAME } from '@/lib/fees';
import type { GlossaryKey } from '@/lib/glossary';
import { money } from '@/lib/money';
import { pctText } from '@/features/calculator/scenarios';
import type { Net } from './terms';

const quiet = { fontSize: '0.8125rem', fontWeight: 800, color: 'text.secondary' } as const;

/** Your terms next to the agent's terms: two quiet cards, the agent's in full strength. */
export function TermsCompare({ mine, theirs }: { mine: Net; theirs: Net }) {
  const card = (title: string, n: Net, muted: boolean) => (
    <Box sx={{ borderRadius: 2, p: { xs: 2.5, sm: 4 }, textAlign: 'center', bgcolor: muted ? 'transparent' : 'm3.surfaceContainerHighest', border: 1, borderColor: muted ? 'divider' : 'transparent', color: muted ? 'text.secondary' : 'text.primary' }}>
      <Typography sx={{ ...quiet, color: 'inherit' }}>{title}</Typography>
      <Typography component="p" sx={{ mt: 1.5, fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1, fontSize: { xs: '1.75rem', sm: '2.5rem' }, color: muted ? 'inherit' : 'success.main' }}>{money(n.cash)}</Typography>
      <Typography sx={{ fontSize: '0.8125rem' }}>Estimated cash at close</Typography>
      <Box component="dl" sx={{ m: 0, mt: 3, display: 'grid', rowGap: 1.5 }}>
        {[['Home price', money(n.price)], ['Commission to agent', `${money(n.agent)} · ${pctText(n.pct)}`]].map(([k, v]) => (
          <Box key={k}>
            <Typography component="dt" sx={{ fontSize: '0.75rem' }}>{k}</Typography>
            <Typography component="dd" sx={{ m: 0, fontWeight: 800, fontSize: { xs: '1rem', sm: '1.25rem' }, fontVariantNumeric: 'tabular-nums' }}>{v}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: { xs: 1.5, sm: 3 } }}>
      {card('Your terms', mine, true)}
      {card('Agent terms', theirs, false)}
    </Box>
  );
}

/** The full breakdown, line by line, for one or more sets of terms. */
export function Breakdown({ cols }: { cols: { name: string; n: Net; strong?: boolean }[] }) {
  const rows: { k: string; help?: GlossaryKey; v: (n: Net) => string; total?: boolean; sub?: (n: Net) => string }[] = [
    { k: 'Sale price', v: (n) => money(n.price) },
    { k: 'Mortgage balance', help: 'payoff', v: (n) => `− ${money(n.payoff)}` },
    { k: 'Your agent', help: 'listingFee', v: (n) => `− ${money(n.agent)}`, sub: (n) => pctText(n.pct) },
    { k: "Buyer's agent", help: 'buyerAgent', v: (n) => (n.buyer ? `− ${money(n.buyer)}` : '$0'), sub: (n) => (n.buyer ? pctText(n.buyerPct) : '') },
    { k: PLATFORM_FEE_NAME, help: 'platformFee', v: (n) => (n.platform ? `− ${money(n.platform)}` : "$0") },
    { k: 'Estimated closing costs', help: 'closingCosts', v: (n) => `− ${money(n.closing)}` },
    { k: 'Cash at close', help: 'cashAtClose', v: (n) => money(n.cash), total: true },
  ];
  const cell = { py: 1.25, px: { xs: 0.75, sm: 2 }, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', borderColor: 'divider' } as const;
  return (
    <Table size="small" aria-label="Full breakdown" sx={{ tableLayout: 'fixed', width: '100%' }}>
      <TableHead>
        <TableRow>
          <TableCell sx={{ px: 0, py: 1, borderColor: 'divider', width: { xs: '40%', sm: '46%' } }}><Box component="span" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Item</Box></TableCell>
          {cols.map((c) => <TableCell key={c.name} sx={{ ...cell, py: 1, fontWeight: 800, whiteSpace: 'normal', color: c.strong ? 'success.main' : 'text.secondary' }}>{c.name}</TableCell>)}
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.k}>
            <TableCell component="th" scope="row" sx={{ px: 0, py: 1.25, borderColor: 'divider', fontWeight: r.total ? 800 : 400, fontSize: r.total ? '1rem' : '0.875rem', lineHeight: 1.3 }}>
              {r.k}{r.help && <> <HelpTip k={r.help} /></>}
            </TableCell>
            {cols.map((c) => (
              <TableCell key={c.name} sx={{ ...cell, fontWeight: r.total ? 800 : 400, fontSize: r.total ? { xs: '1rem', sm: '1.25rem' } : { xs: '0.8125rem', sm: '0.9375rem' }, color: r.total && c.strong ? 'success.main' : c.strong ? 'text.primary' : 'text.secondary' }}>
                {r.v(c.n)}
                {r.sub?.(c.n) && <Typography component="span" sx={{ display: 'block', fontSize: '0.75rem', color: 'text.secondary' }}>{r.sub(c.n)}</Typography>}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
