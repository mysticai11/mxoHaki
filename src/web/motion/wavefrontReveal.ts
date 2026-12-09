import { emitImpulse, IMPULSE, prefersReducedMotion, TINT } from './engine';
import { haptic } from './haptics';

/**
 * 580ms circular WavefrontThemeReveal from tap coordinates (x, y)
 * coupled to the Layer-0 acoustic string wavefront impulse and haptic.medium().
 */
export function runWavefrontThemeReveal(
  originX: number,
  originY: number,
  commitTheme: () => void,
): void {
  haptic.medium();

  const w = typeof window !== 'undefined' ? window.innerWidth : 400;
  const h = typeof window !== 'undefined' ? window.innerHeight : 800;
  const x = Number.isFinite(originX) && originX > 0 ? originX : w * 0.5;
  const y = Number.isFinite(originY) && originY > 0 ? originY : h * 0.12;

  emitImpulse(x, y, 0.88, IMPULSE.WAVEFRONT, TINT.INK);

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
      document.startViewTransition(() => {
        commitTheme();
      });
      return;
    } catch {
      // Fallback to immediate commit if a transition is already active
    }
  }

  commitTheme();
}
