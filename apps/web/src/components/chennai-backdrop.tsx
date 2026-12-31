/** Decorative Chennai skyline and coast for the sign-in page: a clock-tower building, city blocks, palms, a lighthouse and the sea. */

function Palm({ x, y, h, flip = false }: { x: number; y: number; h: number; flip?: boolean }) {
  const s = flip ? -1 : 1, cx = x + s * 14, cy = y - h;
  // Each frond is a filled, drooping blade: out and up from the crown, then down to its tip.
  const frond = (dx: number, dy: number, lift: number) => {
    const tx = cx + dx, ty = cy + dy, mx = cx + dx * 0.5;
    return `M${cx} ${cy} Q${mx} ${cy - lift - 6} ${tx} ${ty} Q${mx} ${cy - lift + 8} ${cx} ${cy + 3} Z`;
  };
  return (
    <g>
      <path d={`M${x - 3} ${y} Q${x + s * 4} ${y - h * 0.55} ${cx - 2} ${cy} L${cx + 2} ${cy} Q${x + s * 8} ${y - h * 0.55} ${x + 3} ${y} Z`} fill="#4a7bdc" />
      <g fill="#3a6fd8">
        {[[-62, 22, 26], [-50, 40, 14], [-24, 48, 6], [60, 24, 26], [48, 42, 14], [22, 50, 6], [-40, -6, 30], [40, -8, 30]].map(([dx, dy, l], i) => <path key={i} d={frond(dx!, dy!, l!)} opacity={i > 5 ? 0.75 : 1} />)}
      </g>
      <circle cx={cx} cy={cy + 4} r="5" fill="#2f5fc8" />
    </g>
  );
}

function Blocks({ x, base, items, fill }: { x: number; base: number; items: [number, number][]; fill: string }) {
  let cx = x;
  return (
    <g fill={fill}>
      {items.map(([w, h], i) => {
        const r = <g key={i}><rect x={cx} y={base - h} width={w} height={h} />{Array.from({ length: Math.floor(h / 14) - 1 }, (_, j) => <rect key={j} x={cx + 4} y={base - h + 8 + j * 14} width={w - 8} height="4" fill="#ffffff" opacity=".45" />)}</g>;
        cx += w + 6;
        return r;
      })}
    </g>
  );
}

/** A faint strip of the same skyline for the top bar: city blocks, the clock tower, palms and the lighthouse. */
export function HeaderSkyline({ className }: { className?: string }) {
  // Drawn at about three times size inside a 520 x 68 box, so the shared palm and block shapes keep their proportions.
  return (
    <svg aria-hidden className={className} viewBox="0 0 520 68" preserveAspectRatio="xMaxYMax meet">
      <g transform="scale(0.34)">
        <Blocks x={120} base={200} items={[[30, 70], [24, 104], [36, 84], [26, 120], [32, 76]]} fill="#c9d9f8" />
        <Blocks x={800} base={200} items={[[28, 90], [40, 126], [26, 72], [34, 108], [28, 84]]} fill="#c9d9f8" />
        <g fill="#a9c2f2">
          <rect x="420" y="140" width="200" height="60" fill="#c3d5f7" />
          {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${430 + i * 24} 200 v-24 a7 7 0 0 1 14 0 v24 Z`} fill="#eef4ff" />)}
          <rect x="500" y="62" width="40" height="138" />
          <path d="M494 62 l26 -44 l26 44 Z" />
          <circle cx="520" cy="88" r="11" fill="#eef4ff" />
        </g>
        <Palm x={380} y={200} h={92} />
        <Palm x={680} y={200} h={80} flip />
        <Palm x={1390} y={200} h={96} flip />
        <g>
          <path d="M1232 200 L1244 70 H1268 L1280 200 Z" fill="#f4f8ff" stroke="#9db8ef" strokeWidth="3" />
          {[0, 1].map((i) => { const y = 100 + i * 46, t = (y - 70) / 130, b = (y + 20 - 70) / 130; return <path key={i} d={`M${1244 - 12 * t} ${y} H${1268 + 12 * t} L${1268 + 12 * b} ${y + 20} H${1244 - 12 * b} Z`} fill="#9db8ef" />; })}
          <rect x="1246" y="48" width="20" height="22" fill="#eaf1ff" stroke="#9db8ef" strokeWidth="3" />
          <path d="M1242 48 l14 -16 l14 16 Z" fill="#9db8ef" />
        </g>
        <g fill="none" stroke="#9db8ef" strokeWidth="3" strokeLinecap="round">
          {[[980, 40], [1010, 26], [1040, 44]].map(([x, y]) => <path key={x} d={`M${x! - 9} ${y! - 4} q9 -2 9 5 q0 -7 9 -5`} />)}
        </g>
      </g>
    </svg>
  );
}

export function ChennaiBackdrop() {
  return (
    <svg aria-hidden className="pointer-events-none fixed inset-0 -z-10 size-full" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id="nx-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#eef4ff" /><stop offset=".7" stopColor="#f6f9ff" /><stop offset="1" stopColor="#e4eeff" /></linearGradient>
        <linearGradient id="nx-sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#cfe0ff" /><stop offset="1" stopColor="#a9c6ff" /></linearGradient>
        <linearGradient id="nx-w1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#7fa8ff" /><stop offset=".5" stopColor="#c9dcff" stopOpacity=".7" /><stop offset="1" stopColor="#5d8ff7" /></linearGradient>
        <linearGradient id="nx-w2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#2f66e8" /><stop offset=".5" stopColor="#7ea6fb" stopOpacity=".55" /><stop offset="1" stopColor="#2a5fe4" /></linearGradient>
        <linearGradient id="nx-w3" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#1546d8" /><stop offset=".5" stopColor="#3d72f0" /><stop offset="1" stopColor="#1546d8" /></linearGradient>
        <filter id="nx-blur"><feGaussianBlur stdDeviation="18" /></filter>
      </defs>

      <rect width="1600" height="900" fill="url(#nx-sky)" />
      <g fill="#ffffff" opacity=".8" filter="url(#nx-blur)">
        <ellipse cx="220" cy="140" rx="220" ry="60" /><ellipse cx="520" cy="80" rx="180" ry="40" /><ellipse cx="1180" cy="110" rx="240" ry="55" /><ellipse cx="1460" cy="200" rx="200" ry="50" />
      </g>

      {/* Distant skyline */}
      <g opacity=".45">
        <Blocks x={360} base={640} items={[[34, 120], [26, 150], [40, 96], [30, 132]]} fill="#9cbaf2" />
        <Blocks x={1150} base={640} items={[[30, 110], [44, 150], [28, 92], [38, 128], [30, 104]]} fill="#9cbaf2" />
      </g>

      {/* Sea on the right */}
      <path d="M1120 650 H1600 V760 H1120 Z" fill="url(#nx-sea)" opacity=".7" />
      <g stroke="#ffffff" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".8">
        <path d="M1180 680 q30 -8 60 0 t60 0" /><path d="M1320 700 q30 -8 60 0 t60 0" /><path d="M1240 724 q30 -8 60 0 t60 0" /><path d="M1420 742 q30 -8 60 0 t60 0" />
      </g>

      {/* Clock-tower building, left */}
      <g fill="#6e95e6">
        <rect x="70" y="560" width="350" height="110" fill="#b5caf5" />
        <rect x="70" y="548" width="350" height="14" />
        {Array.from({ length: 13 }, (_, i) => <path key={i} d={`M${84 + i * 25} 668 v-36 a9 9 0 0 1 18 0 v36 Z`} fill="#eef4ff" />)}
        {Array.from({ length: 13 }, (_, i) => <path key={i} d={`M${86 + i * 25} 594 v-14 a7 7 0 0 1 14 0 v14 Z`} fill="#eef4ff" />)}
        {[78, 150, 340, 404].map((x) => <path key={x} d={`M${x - 8} 548 l8 -26 l8 26 Z`} />)}
        <rect x="216" y="430" width="62" height="240" fill="#9cb9f2" />
        <rect x="210" y="422" width="74" height="12" />
        <circle cx="247" cy="468" r="17" fill="#eef4ff" stroke="#3f72d8" strokeWidth="3" />
        <path d="M247 468 v-10 M247 468 l7 4" stroke="#3f72d8" strokeWidth="2.5" strokeLinecap="round" />
        {[0, 1, 2].map((r) => <path key={r} d={`M236 ${530 + r * 40} v-16 a11 11 0 0 1 22 0 v16 Z`} fill="#eef4ff" />)}
        <path d="M212 422 l35 -58 l35 58 Z" />
        <path d="M244 364 v-26 h6 v26 Z" />
        <path d="M196 548 l18 -34 l18 34 Z M262 548 l18 -34 l18 34 Z" />
      </g>
      <Palm x={46} y={672} h={150} />
      <Palm x={444} y={672} h={120} flip />
      <Palm x={1110} y={672} h={110} />

      {/* Lighthouse, right */}
      <g>
        <path d="M1452 670 L1468 470 H1500 L1516 670 Z" fill="#ffffff" stroke="#3f72d8" strokeWidth="3" />
        {[0, 1, 2].map((i) => { const y = 500 + i * 56, t = (y - 470) / 200, b = (y + 26 - 470) / 200; return <path key={i} d={`M${1468 - 16 * t} ${y} H${1500 + 16 * t} L${1500 + 16 * b} ${y + 26} H${1468 - 16 * b} Z`} fill="#2f66e8" />; })}
        <rect x="1462" y="456" width="44" height="14" fill="#2f66e8" />
        <rect x="1470" y="428" width="28" height="28" fill="#eaf1ff" stroke="#3f72d8" strokeWidth="3" />
        <path d="M1466 428 l18 -20 l18 20 Z" fill="#2f66e8" />
        <path d="M1484 408 v-10" stroke="#2f66e8" strokeWidth="3" />
      </g>
      <Palm x={1560} y={676} h={130} flip />

      {/* Birds */}
      <g fill="none" stroke="#3f72d8" strokeWidth="2.2" strokeLinecap="round">
        {[[110, 360], [150, 382], [186, 350], [1420, 460], [1444, 440], [1470, 424]].map(([x, y]) => <path key={`${x}${y}`} d={`M${x - 8} ${y - 4} q8 -2 8 4 q0 -6 8 -4`} />)}
      </g>

      {/* Waves */}
      <path d="M0 700 C260 640 420 760 760 730 S1300 640 1600 690 V900 H0 Z" fill="url(#nx-w1)" opacity=".75" />
      <path d="M0 760 C300 700 520 830 820 800 S1320 720 1600 770 V900 H0 Z" fill="url(#nx-w2)" opacity=".85" />
      <path d="M0 830 C340 780 560 880 860 860 S1340 800 1600 840 V900 H0 Z" fill="url(#nx-w3)" />
      <g fill="none" stroke="#ffffff" strokeWidth="2" opacity=".7">
        <path d="M0 752 C300 692 520 822 820 792 S1320 712 1600 762" />
        <path d="M0 824 C340 774 560 874 860 854 S1340 794 1600 834" />
      </g>
    </svg>
  );
}
