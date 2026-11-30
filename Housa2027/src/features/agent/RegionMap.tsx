'use client';
// A drawn map of Dallas–Fort Worth with one blurred circle per request, placed at the zip code's center (never the home).
// It is a schematic, not a real map: real map tiles are not reachable from this prototype's sandbox.
// The drawing is laid out in the map's real pixel size, so it fills whatever space it is given.
import { useEffect, useRef, useState } from 'react';
import { Box, Typography, useTheme } from '@mui/material';
import { moneyCompact } from '@/lib/money';
import type { Place, Req } from './types';

const PAD = 48, MIN_GAP = 34;
// Main roads, as straight lines between cities: I-30, US-75, the Dallas North Tollway, I-35E and SH-114.
const ROADS = [['Fort Worth', 'Arlington'], ['Arlington', 'Dallas'], ['Dallas', 'Plano'], ['Plano', 'Allen'], ['Allen', 'McKinney'], ['Dallas', 'Frisco'], ['Dallas', 'Irving'], ['Irving', 'Coppell'], ['Coppell', 'Southlake'], ['Southlake', 'Keller'], ['Dallas', 'Garland']];

export function RegionMap({ requests, places, selected, onSelect, bidIds }: {
  requests: Req[]; places: Place[]; selected: string | null; onSelect: (id: string) => void; bidIds: Set<string>;
}) {
  const v = useTheme().vars!.palette;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 400 });
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(200, e.contentRect.width), h: Math.max(160, e.contentRect.height) }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const { w: W, h: H } = size;

  // Fit every city and request inside the box, same scale on both axes.
  const pts = [...requests.map((r) => [r.lat, r.lng]), ...places.map((p) => [p.lat, p.lng])];
  const lat = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))];
  const lng = [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  const s = Math.min((W - 2 * PAD) / (lng[1] - lng[0] || 1), (H - 2 * PAD) / (lat[1] - lat[0] || 1));
  const ox = (W - (lng[1] - lng[0]) * s) / 2, oy = (H - (lat[1] - lat[0]) * s) / 2;
  const x = (g: number) => ox + (g - lng[0]) * s;
  const y = (a: number) => H - oy - (a - lat[0]) * s;

  // Pins that would overlap are pushed apart so each stays big enough to tap. A thin line joins a moved pin to its true spot.
  const pins = requests.map((r) => ({ id: r.id, x0: x(r.lng), y0: y(r.lat), x: x(r.lng), y: y(r.lat) }));
  for (let it = 0; it < 150; it++) {
    let moved = false;
    for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) {
      const a = pins[i], b = pins[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= MIN_GAP) continue;
      if (d < 0.01) { dx = 1; dy = 0; }
      const n = Math.hypot(dx, dy), push = (MIN_GAP - d) / 2;
      a.x -= (dx / n) * push; a.y -= (dy / n) * push; b.x += (dx / n) * push; b.y += (dy / n) * push;
      moved = true;
    }
    for (const p of pins) { p.x = Math.min(W - 18, Math.max(18, p.x)); p.y = Math.min(H - 18, Math.max(18, p.y)); }
    if (!moved) break;
  }
  const pinOf = (id: string) => pins.find((p) => p.id === id)!;
  const at = (name: string) => places.find((p) => p.name === name);
  const roads = ROADS.map(([a, b]) => [at(a), at(b)]).filter((r): r is [Place, Place] => Boolean(r[0] && r[1]));

  return (
    <Box ref={box} sx={{ position: 'relative', width: '100%', height: '100%', minHeight: 220, borderRadius: 1, overflow: 'hidden', bgcolor: 'm3.surfaceContainerHighest' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden style={{ display: 'block', position: 'absolute', inset: 0 }}>
        <defs><filter id="region-blur"><feGaussianBlur stdDeviation="8" /></filter></defs>
        <g stroke={v.m3.outline} strokeWidth="2.5" strokeLinecap="round" opacity="0.45">
          {roads.map(([a, b]) => <line key={a.name + b.name} x1={x(a.lng)} y1={y(a.lat)} x2={x(b.lng)} y2={y(b.lat)} />)}
        </g>
        {places.map((p) => (
          <g key={p.name}>
            <circle cx={x(p.lng)} cy={y(p.lat)} r="3" fill={v.text.secondary} />
            <text x={x(p.lng) + 7} y={y(p.lat) - 7} fontSize="13" fontWeight="700" fill={v.text.secondary} style={{ fontFamily: 'inherit' }}>{p.name}</text>
          </g>
        ))}
        {/* Blurred areas: the agent sees "about here", never the home */}
        <g filter="url(#region-blur)">
          {requests.map((r) => <circle key={r.id} cx={x(r.lng)} cy={y(r.lat)} r={r.id === selected ? 34 : 24} fill={r.id === selected ? v.success.main : v.primary.main} opacity={r.id === selected ? 0.6 : 0.5} />)}
        </g>
        <g stroke={v.text.primary} strokeWidth="1.5" opacity="0.6">
          {pins.filter((p) => Math.hypot(p.x - p.x0, p.y - p.y0) > 4).map((p) => <line key={p.id} x1={p.x0} y1={p.y0} x2={p.x} y2={p.y} />)}
        </g>
      </svg>

      {/* One button per request, on top of the drawing. 28px round, so each is easy to tap. */}
      {requests.map((r) => {
        const on = r.id === selected, p = pinOf(r.id), bid = bidIds.has(r.id);
        return (
          <Box
            key={r.id} component="button" type="button" onClick={() => onSelect(r.id)}
            aria-label={`${r.address ? r.address.split(',')[0] + ', ' : ''}${r.neighborhood} ${r.zip}, ${moneyCompact(r.priceLow)} to ${moneyCompact(r.priceHigh)}${bid ? ', you bid' : ''}`} aria-pressed={on}
            sx={{
              all: 'unset', cursor: 'pointer', position: 'absolute', left: p.x, top: p.y, transform: 'translate(-50%, -50%)',
              zIndex: 1, width: 28, height: 28, borderRadius: '50%', boxSizing: 'border-box',
              bgcolor: on ? 'success.main' : bid ? 'm3.surfaceContainerLow' : 'primary.main',
              border: 3, borderColor: bid ? 'success.main' : 'common.white', boxShadow: 2,
              '&:hover': { transform: 'translate(-50%, -50%) scale(1.12)' }, '&:focus-visible': { outline: '3px solid', outlineColor: 'success.main', outlineOffset: 2 },
            }}
          >
            {on && (
              <Box component="span" aria-hidden sx={{ pointerEvents: 'none', position: 'absolute', left: '50%', bottom: 'calc(100% + 6px)', transform: 'translateX(-50%)', px: 1, py: 0.25, borderRadius: 1, whiteSpace: 'nowrap', fontSize: '0.75rem', fontWeight: 800, bgcolor: 'success.main', color: 'success.contrastText', fontVariantNumeric: 'tabular-nums' }}>
                {r.neighborhood} · {moneyCompact(r.priceLow)}
              </Box>
            )}
          </Box>
        );
      })}
      <Typography sx={{ position: 'absolute', right: 10, bottom: 6, fontSize: '0.6875rem', color: 'text.secondary' }}>
        Areas at zip code level. Drawn map, not to scale.
      </Typography>
    </Box>
  );
}
