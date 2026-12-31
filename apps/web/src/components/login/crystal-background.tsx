'use client';
import dynamic from 'next/dynamic';
import { Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

// Three.js is a separate chunk, fetched only after the form is on screen and only when it will be used.
const CrystalWave = dynamic(() => import('./crystal-wave'), { ssr: false });

const PAUSE_KEY = 'nx-login-motion';

/**
 * True when WebGL runs on a real graphics chip. Software renderers (no GPU, remote desktops, some virtual machines)
 * would draw the glass scene so slowly that the page could stop responding, so they get the still image.
 */
function gpuWebgl() {
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') ?? c.getContext('webgl');
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
  } catch { return false; }
}

/**
 * Full-screen sign-in background. The still image is always underneath, so the page looks finished before (and
 * without) WebGL. The animated scene fades in over it when the browser supports WebGL and the person has not asked
 * for reduced motion. It never takes pointer events, so it cannot block the form.
 */
export function CrystalBackground() {
  const [mode, setMode] = useState<'still' | '3d'>('still');
  const [shown, setShown] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const decide = () => setMode(!reduce.matches && gpuWebgl() ? '3d' : 'still');
    try { setPaused(localStorage.getItem(PAUSE_KEY) === 'paused'); } catch { /* storage may be blocked */ }
    // Start the 3D work after the first paint, so the form is ready to use at once.
    const hasIdle = typeof window.requestIdleCallback === 'function';
    const idle = hasIdle ? window.requestIdleCallback(decide, { timeout: 1200 }) : setTimeout(decide, 300);
    reduce.addEventListener('change', decide);
    return () => { reduce.removeEventListener('change', decide); if (hasIdle) window.cancelIdleCallback(idle as number); else clearTimeout(idle); };
  }, []);

  const onReady = useCallback(() => setShown(true), []);
  const onFail = useCallback(() => { setShown(false); setMode('still'); }, []);
  const toggle = () => setPaused((p) => { const next = !p; try { localStorage.setItem(PAUSE_KEY, next ? 'paused' : 'playing'); } catch { /* ignore */ } return next; });

  return (
    <>
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#F8FAFC]">
        <picture>
          <source type="image/webp" srcSet="/branding/login/crystal-wave-960.webp 960w, /branding/login/crystal-wave.webp 1672w" sizes="100vw" />
          <img src="/branding/login/crystal-wave.jpg" alt="" decoding="async" className="absolute inset-0 size-full object-cover" />
        </picture>
        {mode === '3d' && <div className={`absolute inset-0 transition-opacity duration-1000 ease-out ${shown ? 'opacity-100' : 'opacity-0'}`}><CrystalWave paused={paused} onReady={onReady} onFail={onFail} /></div>}
        {/* Soft studio light from the upper left, over both the image and the 3D scene. */}
        <div className="absolute inset-0 bg-[radial-gradient(55%_45%_at_0%_0%,rgba(255,255,255,0.85),rgba(255,255,255,0)_70%)]" />
        {/* Soft light beams falling from the upper left. */}
        <div className="absolute inset-0 opacity-70 mix-blend-screen bg-[linear-gradient(118deg,rgba(255,255,255,0)_6%,rgba(255,255,255,0.75)_11%,rgba(255,255,255,0)_17%,rgba(255,255,255,0)_21%,rgba(255,255,255,0.55)_25%,rgba(255,255,255,0)_31%,rgba(255,255,255,0)_36%,rgba(255,255,255,0.4)_40%,rgba(255,255,255,0)_46%)]" />
      </div>
      {mode === '3d' && (
        <button type="button" onClick={toggle} aria-pressed={paused}
          className="fixed top-3 right-3 z-20 inline-flex size-9 items-center justify-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white/85 text-[13px] sm:top-auto sm:bottom-3 sm:size-auto sm:h-9 sm:px-3 font-medium text-[#475569] shadow-sm backdrop-blur transition-colors hover:bg-white hover:text-[#0F172A] focus-visible:ring-4 focus-visible:ring-[#2563EB]/25 focus-visible:outline-none">
          {paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
          <span className="sr-only sm:not-sr-only">{paused ? 'Play animation' : 'Pause animation'}</span>
        </button>
      )}
    </>
  );
}
