// A blurred "about here" picture for a request. It is a drawing, not a real map: agents see an area, never a spot.
// The streets are made up from the request id, so each request looks different and always the same.
export function AreaMap({ seed, label, height = 160 }: { seed: string; label: string; height?: number }) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  const lines = Array.from({ length: 9 }, (_, i) => {
    const at = 20 + rnd() * 360, tilt = (rnd() - 0.5) * 60, w = rnd() > 0.7 ? 7 : 3;
    return i % 2 === 0 ? { x1: at, y1: -10, x2: at + tilt, y2: 210, w } : { x1: -10, y1: at / 2, x2: 410, y2: at / 2 + tilt, w };
  });
  const park = { x: rnd() * 300, y: rnd() * 140 };
  const cx = 140 + rnd() * 120, cy = 70 + rnd() * 60;
  const id = 'blur-' + seed;
  return (
    <svg role="img" aria-label={label} viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" width="100%" height={height} style={{ display: 'block', borderRadius: 5 }}>
      <defs><filter id={id}><feGaussianBlur stdDeviation="5" /></filter></defs>
      <rect width="400" height="200" fill="#16294d" />
      <g filter={'url(#' + id + ')'}>
        {lines.map((l, i) => <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#5b7bb8" strokeWidth={l.w} />)}
        <rect x={park.x} y={park.y} width="70" height="40" fill="#2f6b4f" />
      </g>
      <circle cx={cx} cy={cy} r="52" fill="#005ff2" fillOpacity="0.35" stroke="#ffffff" strokeWidth="2" strokeDasharray="6 5" />
    </svg>
  );
}
