import { useEffect } from 'react';
import { unlockTactileAudio } from '../../native/audio';
import { emitImpulse, fieldState, IMPULSE, TINT, wakeWaveCanvas } from './engine';

/**
 * Passive root pointer & scroll velocity observer.
 * - Lazily unlocks the singleton gym-safe Web Audio context on first synchronous pointerdown.
 * - Writes directly into the mutable `fieldState` struct with zero React re-renders.
 * - Feeds magnetic pointer presence (`touchEnergy`) and subtle seismic tap waves to Layer 0.
 */
export function RootPointerObserver() {
  useEffect(() => {
    let lastX = 0;
    let lastY = 0;
    let lastTime = performance.now();
    let lastScrollY = window.scrollY;
    let lastScrollTime = performance.now();

    const onPointerDown = (e: PointerEvent) => {
      unlockTactileAudio();
      const now = performance.now();
      fieldState.x = e.clientX;
      fieldState.y = e.clientY;
      fieldState.vx = 0;
      fieldState.vy = 0;
      fieldState.down = true;
      fieldState.downAt = now;
      fieldState.lastMoveAt = now;
      fieldState.touchEnergy = Math.max(fieldState.touchEnergy, 0.85);
      lastX = e.clientX;
      lastY = e.clientY;
      lastTime = now;
      // Subtle low-luminance seismic tap ripple on Layer 0
      emitImpulse(e.clientX, e.clientY, 0.42, IMPULSE.MICRO_RING, TINT.GOLD);
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      const dt = Math.max(4, now - lastTime);
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      fieldState.x = e.clientX;
      fieldState.y = e.clientY;
      fieldState.vx = (dx / dt) * 16.67;
      fieldState.vy = (dy / dt) * 16.67;
      fieldState.lastMoveAt = now;
      lastX = e.clientX;
      lastY = e.clientY;
      lastTime = now;

      if (fieldState.down) {
        fieldState.touchEnergy = Math.min(1, Math.max(fieldState.touchEnergy, 0.88));
        if (Math.hypot(dx, dy) > 1.5) {
          wakeWaveCanvas();
        }
      } else if (e.pointerType === 'mouse' && Math.hypot(dx, dy) > 2.0) {
        // Gentle hover presence on desktop live preview
        fieldState.touchEnergy = Math.max(fieldState.touchEnergy, 0.46);
        wakeWaveCanvas();
      }
    };

    const onPointerUp = () => {
      fieldState.down = false;
      fieldState.downAt = 0;
      fieldState.vx *= 0.35;
      fieldState.vy *= 0.35;
      wakeWaveCanvas();
    };

    const onWheel = (e: WheelEvent) => {
      fieldState.scrollVy = Math.max(-24, Math.min(24, e.deltaY * 0.11));
      fieldState.scrollOffset = Math.max(-18, Math.min(18, fieldState.scrollOffset + e.deltaY * 0.015));
      wakeWaveCanvas();
    };

    const onScroll = () => {
      const now = performance.now();
      const dt = Math.max(8, now - lastScrollTime);
      const dy = window.scrollY - lastScrollY;
      fieldState.scrollVy = Math.max(-24, Math.min(24, (dy / dt) * 12));
      fieldState.scrollOffset = Math.max(-18, Math.min(18, (dy / dt) * 6));
      lastScrollY = window.scrollY;
      lastScrollTime = now;
      wakeWaveCanvas();
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, []);

  return null;
}
