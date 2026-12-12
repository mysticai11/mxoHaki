import { emitImpulse, IMPULSE, prefersReducedMotion, TINT } from './engine';

let crossfadeTimer: number | null = null;

/**
 * 580ms circular WavefrontThemeReveal from tap coordinates (x, y)
 * coupled to the Layer-0 seismic wavefront impulse (audio-silent UI navigation).
 * Falls back to a smooth 200ms crossfade class when View Transitions API is unavailable
 * or mid-transition so Dark Carbon <-> Daylight Paper NEVER hard-flashes.
 */
export function runWavefrontThemeReveal(
  originX: number,
  originY: number,
  commitTheme: () => void,
): void {
  const w = typeof window !== 'undefined' ? window.innerWidth : 400;
  const h = typeof window !== 'undefined' ? window.innerHeight : 800;
  const x = Number.isFinite(originX) && originX > 0 ? originX : w * 0.5;
  const y = Number.isFinite(originY) && originY > 0 ? originY : h * 0.12;

  emitImpulse(x, y, 0.92, IMPULSE.WAVEFRONT, TINT.GOLD);

  if (typeof document === 'undefined' || prefersReducedMotion()) {
    commitTheme();
    return;
  }

  const maxRadius = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  const root = document.documentElement;
  root.style.setProperty('--wavefront-x', `${Math.round(x)}px`);
  root.style.setProperty('--wavefront-y', `${Math.round(y)}px`);
  root.style.setProperty('--wavefront-r', `${Math.ceil(maxRadius)}px`);

  if (typeof document.startViewTransition === 'function') {
    try {
      const transition = document.startViewTransition(() => {
        commitTheme();
      });
      if (transition && typeof transition.ready?.catch === 'function') {
        transition.ready.catch(() => {
          // Ignore interrupted transition rejections cleanly
        });
      }
      return;
    } catch {
      // Fall through to smooth crossfade fallback
    }
  }

  // Smooth 200ms crossfade fallback (zero white/black flash)
  root.classList.add('haki-theme-crossfade');
  commitTheme();
  if (crossfadeTimer !== null) {
    window.clearTimeout(crossfadeTimer);
  }
  crossfadeTimer = window.setTimeout(() => {
    root.classList.remove('haki-theme-crossfade');
    crossfadeTimer = null;
  }, 230);
}
