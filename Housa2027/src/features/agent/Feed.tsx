'use client';
// Screen 3a: the agent's workspace. Full width, two columns: an inbox of requests on the left,
// a map and a sortable data table on the right. Picking a request in any one of them selects it in all three.
// Everything here is stage 1: area and basics, never the address.
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Box, Button, Card, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TableSortLabel, TextField,
  ToggleButton, ToggleButtonGroup, Typography, InputAdornment,
} from '@mui/material';
import Search from '@mui/icons-material/Search';
import { money, moneyCompact } from '@/lib/money';
import type { FairShareRules } from '@/lib/types';
import { RegionMap } from './RegionMap';
import { RequestDetail } from './RequestDetail';
import { MY_REQUEST_ID, listingToReq, type ZipPoint } from './fromListing';
import { STORE, type Listing } from '@/features/sell/listing';
import { ACCEPTED, type Choice } from '@/features/seller/terms';
import { BIDS, GATES, VIEWLOG, read, type Gate, type Me, type MyBid, type Place, type Req } from './types';

const quiet = { fontSize: '0.75rem', fontWeight: 800, color: 'text.secondary' } as const;
const ago = (h: number) => (h < 24 ? h + 'h' : Math.round(h / 24) + 'd');
type Col = 'area' | 'price' | 'beds' | 'baths' | 'size' | 'timeline' | 'bids' | 'posted';
const TIMELINE_ORDER = ['As soon as possible', 'In 1–3 months', 'In 3–6 months', 'In 6–12 months'];

export function Feed({ me, rules, requests: base, places, zips }: { me: Me; rules: FairShareRules; requests: Req[]; places: Place[]; zips: ZipPoint[] }) {
  // The seller's own listing from "Sell my home" (saved in this browser) shows up here as the newest request.
  const [mine, setMine] = useState<Req | null>(null);
  const requests = useMemo(() => (mine ? [mine, ...base] : base), [mine, base]);
  const [gates, setGates] = useState<Record<string, Gate>>({});
  const [bids, setBids] = useState<Record<string, MyBid>>({});
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState(false); // the seller picked this agent for their own listing
  const [scope, setScope] = useState<'all' | 'mine' | 'new'>('all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  // The request shown in the right column, like an email reading pane. Kept in the address (#req-005) so it survives a reload.
  const [open, setOpen] = useState<string | null>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  // Width of the inbox column, set by dragging the divider. Remembered in this browser.
  const [inboxW, setInboxW] = useState(380);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const clampW = (w: number) => Math.round(Math.min(Math.max(w, 280), Math.min(760, (typeof window === 'undefined' ? 1600 : window.innerWidth) - 560)));
  const saveW = (w: number) => { try { localStorage.setItem('housa.agent.split', String(w)); } catch { /* prototype only */ } };
  const [sort, setSort] = useState<{ col: Col; dir: 'asc' | 'desc' }>({ col: 'posted', dir: 'asc' });

  const refresh = () => {
    setPicked(read<Choice | null>(ACCEPTED, null)?.offer.agent.id === me.id);
    setGates(read(GATES, {}));
    setBids(read(BIDS, {}));
    setSeen(new Set(read<{ agentId: string; requestId: string }[]>(VIEWLOG, []).filter((e) => e.agentId === me.id).map((e) => e.requestId)));
  };
  const openReq = (id: string | null) => {
    setOpen(id);
    if (id) setSel(id);
    try { history.replaceState(null, '', id ? '#' + id : location.pathname); } catch { /* ignore */ }
    if (id) requestAnimationFrame(() => { refresh(); if (window.innerWidth < 1200) paneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  };
  useEffect(() => {
    let own: Req | null = null;
    try { own = listingToReq(JSON.parse(localStorage.getItem(STORE) ?? 'null') as Listing, zips, rules.risingAgentWindowHours); } catch { /* none */ }
    setMine(own);
    const id = location.hash.slice(1);
    if (base.some((r) => r.id === id) || (own && own.id === id)) { setOpen(id); setSel(id); }
    try { const w = Number(localStorage.getItem('housa.agent.split')); if (w) setInboxW(clampW(w)); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => refresh(), [me.id]);

  const bidIds = useMemo(() => new Set(requests.filter((r) => r.alreadyBid || bids[r.id]).map((r) => r.id)), [requests, bids]);
  const isNew = (r: Req) => !seen.has(r.id);
  const shown = requests.filter((r) => {
    if (scope === 'mine' && !me.zips.includes(r.zip)) return false;
    if (scope === 'new' && !isNew(r)) return false;
    const t = q.trim().toLowerCase();
    return !t || `${r.neighborhood} ${r.city} ${r.zip}`.toLowerCase().includes(t);
  });
  const selected = shown.find((r) => r.id === sel) ?? null;

  const key = (r: Req, c: Col): number | string =>
    c === 'area' ? r.neighborhood : c === 'price' ? r.priceLow : c === 'beds' ? r.beds : c === 'baths' ? r.baths : c === 'size' ? r.sqftLow
      : c === 'timeline' ? TIMELINE_ORDER.indexOf(r.timeline) : c === 'bids' ? r.bids : r.hoursAgo;
  const rows = [...shown].sort((a, b) => {
    const x = key(a, sort.col), y = key(b, sort.col);
    const d = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
    return sort.dir === 'asc' ? d : -d;
  });
  const sortBy = (col: Col) => setSort((s) => ({ col, dir: s.col === col && s.dir === 'asc' ? 'desc' : 'asc' }));

  const used = me.bidsThisWeek + Object.keys(bids).length;
  const cap = me.team ? rules.activeClientCap.teamMax : rules.activeClientCap.solo;
  const newCount = requests.filter(isNew).length;

  const status = (r: Req) => {
    if (picked && r.id === MY_REQUEST_ID) return <Chip size="small" label="Picked you" sx={{ bgcolor: 'success.main', color: 'success.contrastText', height: 24 }} />;
    if (bidIds.has(r.id)) return <Chip size="small" label="You bid" sx={{ bgcolor: 'success.main', color: 'success.contrastText', height: 24 }} />;
    if (gates[r.id]?.answer === 'yes') return <Chip size="small" variant="outlined" label="Not available" sx={{ height: 24 }} />;
    if (r.bids >= rules.bidSlotsPerRequest) return <Chip size="small" variant="outlined" label="Full" sx={{ height: 24 }} />;
    if (r.windowLeft > 0) return <Chip size="small" variant="outlined" label={'Rising · ' + r.windowLeft + 'h'} sx={{ height: 24 }} />;
    if (gates[r.id]?.answer === 'no') return <Chip size="small" variant="outlined" label="Unlocked" sx={{ height: 24 }} />;
    return null;
  };

  const cols: { col: Col; label: string; num?: boolean }[] = [
    { col: 'area', label: 'Area' }, { col: 'price', label: 'Price range', num: true }, { col: 'beds', label: 'Beds', num: true },
    { col: 'baths', label: 'Baths', num: true }, { col: 'size', label: 'Sq ft' }, { col: 'timeline', label: 'Timeline' },
    { col: 'bids', label: 'Bids', num: true }, { col: 'posted', label: 'Posted', num: true },
  ];

  return (
    <Box sx={{ px: { xs: 2, md: 3 }, pt: { xs: 2, md: 3 } }}>
      {/* Header strip */}
      <Stack direction={{ xs: 'column', lg: 'row' }} alignItems={{ lg: 'center' }} justifyContent="space-between" sx={{ gap: 2, mb: 2 }}>
        <Stack direction="row" alignItems="baseline" sx={{ gap: 2, flexWrap: 'wrap' }}>
          <Typography variant="h1" sx={{ fontSize: { xs: '1.75rem', md: '2rem' }, lineHeight: 1.2 }}>Requests</Typography>
          <Typography>{requests.length} open · {newCount} new</Typography>
        </Stack>
        <Stack direction="row" sx={{ gap: { xs: 2, sm: 4 }, flexWrap: 'wrap' }}>
          {[['Bids this week', used + ' of ' + rules.weeklyBidCap], ['Active clients', me.activeClients + ' of ' + cap], ['Status', me.tier === 'rising' ? 'Rising agent, first ' + rules.risingAgentWindowHours + 'h' : 'Top producer']].map(([k, v]) => (
            <Box key={k}>
              <Typography sx={{ ...quiet, color: 'text.primary', opacity: 0.9 }}>{k}</Typography>
              <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{v}</Typography>
            </Box>
          ))}
        </Stack>
      </Stack>

      <Box sx={{ display: 'grid', rowGap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: `${inboxW}px 16px minmax(0, 1fr)` }, alignItems: 'start' }}>
        {/* ---------- Inbox ---------- */}
        <Card component="section" aria-labelledby="inbox-title" sx={{ display: 'flex', flexDirection: 'column', height: { lg: 'calc(100vh - 190px)' }, minHeight: { lg: 560 } }}>
          <Box sx={{ p: 2, pb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
            <Typography id="inbox-title" component="h2" sx={{ fontWeight: 800, fontSize: '1.125rem' }}>Inbox</Typography>
            <TextField
              size="small" placeholder="Area, city or zip" value={q} onChange={(e) => setQ(e.target.value)} sx={{ mt: 1.5 }}
              slotProps={{ htmlInput: { 'aria-label': 'Search requests' }, input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
            />
            <ToggleButtonGroup exclusive size="small" value={scope} onChange={(_, v) => v && setScope(v)} aria-label="Show" sx={{ mt: 1.5, width: '100%', '& .MuiToggleButton-root': { flex: 1, minHeight: 36 } }}>
              <ToggleButton value="all" sx={{ borderRadius: '7px 0 0 7px' }}>All</ToggleButton>
              <ToggleButton value="new">New ({newCount})</ToggleButton>
              <ToggleButton value="mine" sx={{ borderRadius: '0 7px 7px 0' }}>My zips</ToggleButton>
            </ToggleButtonGroup>
          </Box>
          <Box component="ul" aria-label="Requests" sx={{ listStyle: 'none', m: 0, p: 0, overflowY: 'auto', flex: 1, maxHeight: { xs: 480, lg: 'none' } }}>
            {shown.length === 0 && <Typography component="li" sx={{ p: 2, color: 'text.secondary' }}>No requests match.</Typography>}
            {shown.map((r) => {
              const on = r.id === sel, unread = isNew(r);
              return (
                <Box component="li" key={r.id} sx={{ borderBottom: 1, borderColor: 'divider' }}>
                  <Box
                    component="button" type="button" onClick={() => openReq(r.id)} aria-current={on ? 'true' : undefined}
                    sx={{
                      all: 'unset', boxSizing: 'border-box', cursor: 'pointer', width: '100%', display: 'grid', gridTemplateColumns: '10px 1fr auto', columnGap: 1.25, px: 2, py: 1.5,
                      bgcolor: on ? 'm3.surfaceContainerHighest' : 'transparent', boxShadow: on ? (t) => `inset 3px 0 0 ${t.vars!.palette.success.main}` : 'none',
                      '&:hover': { bgcolor: 'm3.surfaceContainerHigh' }, '&:focus-visible': { outline: '3px solid', outlineColor: 'success.main', outlineOffset: -3 },
                    }}
                  >
                    <Box aria-hidden sx={{ mt: '7px', width: 8, height: 8, borderRadius: '50%', bgcolor: unread ? 'success.main' : 'transparent' }} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontWeight: unread ? 800 : 600, fontSize: '0.9375rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {unread && <Box component="span" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>New: </Box>}
                        {r.address ? r.address.split(',')[0] : r.neighborhood} · {r.zip}
                      </Typography>
                      <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{r.beds} bd · {r.baths} ba · {r.sqft} · {r.timeline.replace('As soon as possible', 'ASAP')}</Typography>
                      <Box sx={{ mt: 0.75, minHeight: 0, display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>{r.id === MY_REQUEST_ID && <Chip size="small" label="Just listed" sx={{ height: 24, bgcolor: 'primary.main', color: 'primary.contrastText' }} />}{status(r)}</Box>
                    </Box>
                    <Box sx={{ textAlign: 'right' }}>
                      <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{ago(r.hoursAgo)}</Typography>
                      <Typography sx={{ fontWeight: 800, fontSize: '0.9375rem', fontVariantNumeric: 'tabular-nums', color: 'success.main' }}>{moneyCompact(r.priceLow)}+</Typography>
                      <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>{r.bids}/{rules.bidSlotsPerRequest} bids</Typography>
                    </Box>
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Card>

        {/* ---------- The divider: drag it, or focus it and use the arrow keys, to set the column widths ---------- */}
        <Box
          role="separator" aria-orientation="vertical" aria-label="Resize the inbox" tabIndex={0}
          aria-valuenow={inboxW} aria-valuemin={280} aria-valuemax={760} aria-valuetext={inboxW + ' pixels'}
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, w: inboxW }; }}
          onPointerMove={(e) => { if (drag.current) setInboxW(clampW(drag.current.w + e.clientX - drag.current.x)); }}
          onPointerUp={() => { drag.current = null; saveW(inboxW); }}
          onDoubleClick={() => { setInboxW(380); saveW(380); }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 80 : 24;
            const next = e.key === 'ArrowLeft' ? inboxW - step : e.key === 'ArrowRight' ? inboxW + step : e.key === 'Home' ? 280 : e.key === 'End' ? 760 : null;
            if (next != null) { e.preventDefault(); const w = clampW(next); setInboxW(w); saveW(w); }
          }}
          title="Drag to resize. Double-click to reset."
          sx={{
            display: { xs: 'none', lg: 'flex' }, alignSelf: 'stretch', justifyContent: 'center', cursor: 'col-resize', touchAction: 'none', borderRadius: 1,
            '&::after': { content: '""', width: 4, borderRadius: 2, my: 1, bgcolor: 'm3.outline', opacity: 0.6, transition: 'opacity .15s, background-color .15s' },
            '&:hover::after, &:focus-visible::after': { opacity: 1, bgcolor: 'success.main' },
            '&:focus-visible': { outline: '3px solid', outlineColor: 'success.main', outlineOffset: -1 },
          }}
        />

        {/* ---------- Right column: the request, like an email reading pane ---------- */}
        {open && requests.some((r) => r.id === open) && (
          <Box ref={paneRef} component="section" aria-label="Request" sx={{ minWidth: 0, height: { lg: 'calc(100vh - 190px)' }, minHeight: { lg: 560 }, overflowY: { lg: 'auto' }, scrollMarginTop: 80 }}>
            <RequestDetail key={open} pane me={me} rules={rules} r={requests.find((r) => r.id === open)!} onClose={() => openReq(null)} onChange={refresh} />
          </Box>
        )}

        {/* ---------- Right column: map and data table ---------- */}
        <Stack spacing={2} sx={{ display: open ? 'none' : 'flex', minWidth: 0, height: { lg: 'calc(100vh - 190px)' }, minHeight: { lg: 560 } }}>
          <Card component="section" aria-labelledby="map-title" sx={{ p: 2, display: 'flex', flexDirection: 'column', flex: { lg: '0 0 50%' }, minHeight: 0 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5, gap: 2, flexWrap: 'wrap' }}>
              <Typography id="map-title" component="h2" sx={{ fontWeight: 800, fontSize: '1.125rem' }}>Map</Typography>
              <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{shown.length} requests · green outline: you bid</Typography>
            </Stack>
            <Box sx={{ position: 'relative', flex: { lg: 1 }, minHeight: 0, height: { xs: 320, sm: 400, lg: 'auto' } }}>
              <RegionMap requests={shown} places={places} selected={sel} onSelect={setSel} bidIds={bidIds} />
              {selected && (
                <Card sx={{ position: 'absolute', left: 12, top: 12, width: { xs: 'calc(100% - 24px)', sm: 280 }, p: 2, boxShadow: 6, bgcolor: 'm3.surfaceContainerLow', zIndex: 4, display: { xs: 'none', sm: 'block' } }} aria-live="polite">
                  <Typography sx={{ fontWeight: 800 }}>{selected.address ?? selected.neighborhood + ' · ' + selected.zip}</Typography>
                  <Typography sx={{ fontWeight: 800, color: 'success.main', fontVariantNumeric: 'tabular-nums' }}>{money(selected.priceLow)} – {money(selected.priceHigh)}</Typography>
                  <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{selected.beds} beds · {selected.baths} baths · {selected.sqft}</Typography>
                  <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{selected.timeline} · {selected.bids} of {rules.bidSlotsPerRequest} bids · posted {ago(selected.hoursAgo)} ago</Typography>
                  <Button onClick={() => openReq(selected.id)} variant="contained" fullWidth sx={{ mt: 1.5 }}>
                    {bidIds.has(selected.id) ? 'View your bid' : 'Open request'}
                  </Button>
                </Card>
              )}
            </Box>
          </Card>

          {selected && (
            <Card sx={{ display: { xs: 'block', sm: 'none' }, p: 2 }}>
              <Typography sx={{ fontWeight: 800 }}>{selected.address ?? selected.neighborhood + ' · ' + selected.zip}</Typography>
              <Typography sx={{ fontWeight: 800, color: 'success.main', fontVariantNumeric: 'tabular-nums' }}>{money(selected.priceLow)} – {money(selected.priceHigh)}</Typography>
              <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{selected.beds} beds · {selected.baths} baths · {selected.sqft} · {selected.timeline}</Typography>
              <Button onClick={() => openReq(selected.id)} variant="contained" fullWidth sx={{ mt: 1.5 }}>{bidIds.has(selected.id) ? 'View your bid' : 'Open request'}</Button>
            </Card>
          )}
          <Card component="section" aria-labelledby="table-title" sx={{ p: 2, display: 'flex', flexDirection: 'column', flex: { lg: 1 }, minHeight: 0 }}>
            <Typography id="table-title" component="h2" sx={{ fontWeight: 800, fontSize: '1.125rem', mb: 1 }}>Listings</Typography>
            <TableContainer sx={{ flex: 1, minHeight: 0, overflow: 'auto', maxHeight: { xs: 420, lg: 'none' } }}>
              <Table size="small" stickyHeader aria-labelledby="table-title" sx={{ minWidth: 720, '& td, & th': { borderColor: 'divider', whiteSpace: 'nowrap', px: 1.25 } }}>
                <TableHead>
                  <TableRow>
                    {cols.map((c) => (
                      <TableCell key={c.col} align={c.num ? 'right' : 'left'} sortDirection={sort.col === c.col ? sort.dir : false} sx={{ bgcolor: 'm3.surfaceContainerLow', fontWeight: 800, fontSize: '0.8125rem' }}>
                        <TableSortLabel active={sort.col === c.col} direction={sort.col === c.col ? sort.dir : 'asc'} onClick={() => sortBy(c.col)}>{c.label}</TableSortLabel>
                      </TableCell>
                    ))}
                    <TableCell sx={{ bgcolor: 'm3.surfaceContainerLow', fontWeight: 800, fontSize: '0.8125rem' }}>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((r) => {
                    const on = r.id === sel;
                    return (
                      <TableRow key={r.id} hover selected={on} onClick={() => setSel(r.id)} sx={{ cursor: 'pointer', '&.Mui-selected, &.Mui-selected:hover': { bgcolor: 'm3.surfaceContainerHighest' } }}>
                        <TableCell sx={{ fontWeight: isNew(r) ? 800 : 400 }}>
                          <Box component={Link} href={'/agent#' + r.id} onClick={(e) => { e.preventDefault(); e.stopPropagation(); openReq(r.id); }} sx={{ color: 'inherit', textDecorationColor: 'currentColor', textUnderlineOffset: 3 }}>
                            {r.address ? r.address.split(',')[0] : r.neighborhood}
                          </Box>
                          <Box component="span" sx={{ color: 'text.secondary', ml: 0.75 }}>{r.zip}</Box>
                        </TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{moneyCompact(r.priceLow)} – {moneyCompact(r.priceHigh)}</TableCell>
                        <TableCell align="right">{r.beds}</TableCell>
                        <TableCell align="right">{r.baths}</TableCell>
                        <TableCell>{r.sqft.replace(' sq ft', '')}</TableCell>
                        <TableCell>{r.timeline.replace('As soon as possible', 'ASAP').replace('In ', '')}</TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.bids} / {rules.bidSlotsPerRequest}</TableCell>
                        <TableCell align="right">{ago(r.hoursAgo)}</TableCell>
                        <TableCell>{status(r)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </Stack>
      </Box>
    </Box>
  );
}
