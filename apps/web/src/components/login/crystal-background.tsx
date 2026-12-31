'use client';
import { Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';

const PAUSE_KEY = 'nx-login-motion';

/**
 * Full-screen sign-in background: the glass-wave artwork from the brand mockup, with light flowing through the glass
 * cylinders. Pure CSS (no WebGL), so it costs almost nothing and looks the same on every device.
 *
 * The stage keeps the artwork's 1672 x 941 shape and covers the screen like background-size: cover. The flow layers
 * sit on the same stage and are masked to the cylinders (glass-wave-mask.webp), so the light never spills onto the
 * floor or behind the form. Animations live in login.css and are off when the person asks for reduced motion.
 */
export function CrystalBackground() {
  const [paused, setPaused] = useState(false);
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setMotion(!reduce.matches);
    sync();
    try { setPaused(localStorage.getItem(PAUSE_KEY) === 'paused'); } catch { /* storage may be blocked */ }
    reduce.addEventListener('change', sync);
    return () => reduce.removeEventListener('change', sync);
  }, []);

  const toggle = () => setPaused((p) => { const next = !p; try { localStorage.setItem(PAUSE_KEY, next ? 'paused' : 'playing'); } catch { /* ignore */ } return next; });

  return (
    <>
      <div aria-hidden data-paused={paused || undefined} className="nx-bg pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#F4F7FB]">
        <div className="nx-bg-stage">
          <div className="nx-bg-breathe">
            <picture>
              <source type="image/webp" srcSet="/branding/login/glass-wave-960.webp 960w, /branding/login/glass-wave.webp 1672w" sizes="max(100vw, 177.7vh)" />
              <img src="/branding/login/glass-wave.jpg" alt="" decoding="async" fetchPriority="high" className="absolute inset-0 size-full" />
            </picture>
            {/* Light running along the waveform, left to right, like a signal through the bars. */}
            <div className="nx-bg-flow nx-bg-flow-sweep" />
            {/* A softer aqua pulse rising up through the cylinders. */}
            <div className="nx-bg-flow nx-bg-flow-rise" />
          </div>
        </div>
        {/* Studio light beams from the upper left, drifting slowly. */}
        <div className="nx-bg-beams absolute inset-0" />
      </div>
      {motion && (
        <button type="button" onClick={toggle} aria-pressed={paused}
          className="fixed top-3 right-3 z-20 inline-flex size-9 items-center justify-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white/85 text-[13px] sm:top-auto sm:bottom-3 sm:size-auto sm:h-9 sm:px-3 font-medium text-[#475569] shadow-sm backdrop-blur transition-colors hover:bg-white hover:text-[#0F172A] focus-visible:ring-4 focus-visible:ring-[#2563EB]/25 focus-visible:outline-none">
          {paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
          <span className="sr-only sm:not-sr-only">{paused ? 'Play animation' : 'Pause animation'}</span>
        </button>
      )}
    </>
  );
}
