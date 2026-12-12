import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import { Check, ChevronRight } from 'lucide-react';
import { useTheme } from '../../theme';
import { emitImpulse, IMPULSE, prefersReducedMotion, TINT } from './engine';
import { haptic } from './haptics';
import { SPRING } from './tokens';

export interface SlideToLogBarProps {
  readonly label: string;
  readonly sublabel?: string;
  readonly isUpdateMode?: boolean;
  readonly isPRPace?: boolean;
  readonly disabled?: boolean;
  readonly onCommit: () => void;
}

const TRACK_PADDING = 5;
const THUMB_SIZE = 46;
const DOUBLE_LOG_LOCK_MS = 500;

/**
 * SlideToLogBar — 1:1 Web Parity with Mobile SlideToLogBar
 *
 * - Dual-mode **Tap + Slide-Right** to log a set; in Update mode disables sliding
 *   and displays honest "TAP TO SAVE CHANGES".
 * - Velocity-coupled directional Sakuga thumb smear-stretch (`scaleX: 1.16`, `scaleY: 0.91`)
 *   with lock-in recoil and low-luminance clipped impact mark.
 * - Fires Layer-0 Gaussian seismic commit wavefront (`IMPULSE.SHOCK` / `IMPULSE.CELEBRATION` on PR).
 * - Strict 500ms double-log lock prevents accidental double commits.
 */
export function SlideToLogBar({
  label,
  sublabel,
  isUpdateMode = false,
  isPRPace = false,
  disabled = false,
  onCommit,
}: SlideToLogBarProps) {
  const { palette, mode } = useTheme();
  const isDark = mode === 'dark';
  const reduced = prefersReducedMotion();

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [trackWidth, setTrackWidth] = useState(320);
  const [committedFlash, setCommittedFlash] = useState(false);
  const [impactMark, setImpactMark] = useState<{ id: number; x: number } | null>(null);

  const maxSlide = Math.max(1, trackWidth - TRACK_PADDING * 2 - THUMB_SIZE);

  const thumbXRaw = useMotionValue(0);
  const thumbX = useSpring(thumbXRaw, { stiffness: 520, damping: 30, mass: 0.65 });
  const thumbScaleX = useMotionValue(1);
  const thumbScaleY = useMotionValue(1);
  const barRecoilY = useMotionValue(0);

  const progressRatio = useTransform(thumbX, [0, maxSlide], [0, 1]);
  const fillWidth = useTransform(thumbX, (x) => Math.max(THUMB_SIZE, x + THUMB_SIZE));
  const labelOpacity = useTransform(progressRatio, [0, 0.55], [1, 0.2]);

  const lastCommitAtRef = useRef(0);
  const impactSeqRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const dragRef = useRef({
    active: false,
    pointerId: null as number | null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    moved: false,
    lockedSlide: false,
  });

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || el.getBoundingClientRect().width;
      if (w > 0) setTrackWidth(w);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) window.clearTimeout(id);
      timersRef.current = [];
    };
  }, []);

  const spawnImpact = useCallback(
    (localX: number) => {
      if (reduced) return;
      impactSeqRef.current += 1;
      setImpactMark({ id: impactSeqRef.current, x: Math.max(24, Math.min(trackWidth - 24, localX)) });
      const tid = window.setTimeout(() => setImpactMark(null), 260);
      timersRef.current.push(tid);
    },
    [reduced, trackWidth]
  );

  const fireCommit = useCallback(
    (localX: number) => {
      if (disabled) return;
      const now = performance.now();
      if (now - lastCommitAtRef.current < DOUBLE_LOG_LOCK_MS) return;
      lastCommitAtRef.current = now;

      spawnImpact(localX);
      haptic.releaseClick();
      if (isPRPace) {
        haptic.medium();
      }

      // Emit Layer-0 seismic commit wavefront right from the button coordinates
      const rect = trackRef.current?.getBoundingClientRect();
      if (rect) {
        emitImpulse(
          rect.left + localX,
          rect.top + rect.height * 0.5,
          isPRPace ? 1.0 : 0.85,
          isPRPace ? IMPULSE.CELEBRATION : IMPULSE.SHOCK,
          isPRPace ? TINT.GOLD : TINT.POSITIVE
        );
      }

      if (!reduced) {
        setCommittedFlash(true);
        // Mechanical lock-in recoil + brief squash-and-settle
        animate(barRecoilY, [0, 3.5, -1, 0], {
          duration: 0.24,
          times: [0, 0.3, 0.7, 1],
          ease: [0.22, 1, 0.36, 1],
        });
        animate(thumbScaleX, [thumbScaleX.get(), 1.14, 0.96, 1], {
          duration: 0.26,
          times: [0, 0.35, 0.72, 1],
          ease: [0.22, 1, 0.36, 1],
        });
        animate(thumbScaleY, [thumbScaleY.get(), 0.9, 1.04, 1], {
          duration: 0.26,
          times: [0, 0.35, 0.72, 1],
          ease: [0.22, 1, 0.36, 1],
        });
        const t1 = window.setTimeout(() => {
          thumbXRaw.set(0);
          setCommittedFlash(false);
        }, 280);
        timersRef.current.push(t1);
      } else {
        thumbXRaw.set(0);
      }

      onCommit();
    },
    [disabled, isPRPace, onCommit, reduced, spawnImpact, barRecoilY, thumbScaleX, thumbScaleY, thumbXRaw]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      velocityX: 0,
      moved: false,
      lockedSlide: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st.active || st.pointerId !== e.pointerId || disabled) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.hypot(dx, dy) > 8) {
      st.moved = true;
    }

    // In Update mode, sliding is disabled — tap only
    if (isUpdateMode) return;

    if (!st.lockedSlide) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        st.active = false;
        thumbXRaw.set(0);
        return;
      }
      if (dx > 8 && dx > Math.abs(dy) * 1.2) {
        st.lockedSlide = true;
      } else {
        return;
      }
    }

    const now = performance.now();
    const dt = Math.max(4, now - st.lastTime);
    st.velocityX = ((e.clientX - st.lastX) / dt) * 1000;
    st.lastX = e.clientX;
    st.lastTime = now;

    const clamped = Math.max(0, Math.min(maxSlide, dx));
    thumbXRaw.set(clamped);

    if (!reduced) {
      const smear = Math.min(1, Math.abs(st.velocityX) / 1000);
      thumbScaleX.set(1 + smear * 0.16);
      thumbScaleY.set(1 - smear * 0.09);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st.active) return;
    st.active = false;
    try {
      if (st.pointerId !== null && e.currentTarget.hasPointerCapture(st.pointerId)) {
        e.currentTarget.releasePointerCapture(st.pointerId);
      }
    } catch {
      // ignore
    }
    st.pointerId = null;

    const rect = trackRef.current?.getBoundingClientRect();
    const localX = rect ? e.clientX - rect.left : trackWidth * 0.5;

    if (!st.lockedSlide) {
      // Clean Tap commit (if not scrolled away)
      if (!st.moved) {
        if (!isUpdateMode && !reduced) {
          thumbXRaw.set(maxSlide);
        }
        fireCommit(localX);
      } else {
        thumbXRaw.set(0);
      }
      return;
    }

    const currentX = thumbXRaw.get();
    const ratio = currentX / maxSlide;
    const fastFlick = st.velocityX > 560 && ratio > 0.3;

    if (ratio >= 0.68 || fastFlick) {
      thumbXRaw.set(maxSlide);
      fireCommit(TRACK_PADDING + maxSlide + THUMB_SIZE * 0.5);
    } else {
      thumbXRaw.set(0);
      animate(thumbScaleX, 1, SPRING.smearSettle);
      animate(thumbScaleY, 1, SPRING.smearSettle);
    }
  };

  const handlePointerCancel = () => {
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    thumbXRaw.set(0);
    animate(thumbScaleX, 1, SPRING.smearSettle);
    animate(thumbScaleY, 1, SPRING.smearSettle);
  };

  const trackBg = committedFlash
    ? palette.sage
    : isPRPace
      ? palette.copper
      : palette.ctaFill;
  const trackInk = committedFlash || isPRPace ? '#0B0C0F' : palette.ctaInk;

  return (
    <motion.div
      ref={trackRef}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={isUpdateMode ? `${label} — Tap to save changes` : `${label} — Tap or slide right to log`}
      aria-disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          fireCommit(trackWidth * 0.5);
        }
      }}
      style={{
        y: reduced ? 0 : barRecoilY,
        backgroundColor: trackBg,
        color: trackInk,
        boxShadow: isDark
          ? 'inset 0 1px 0 rgba(255,255,255,0.22), 0 8px 22px rgba(0,0,0,0.45)'
          : '0 6px 18px rgba(20,21,24,0.16)',
      }}
      className={`relative h-[56px] w-full rounded-[16px] overflow-hidden select-none touch-pan-y flex items-center justify-center transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      {/* Dynamic Slide Trail Fill */}
      {!isUpdateMode && !reduced && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute top-[5px] bottom-[5px] left-[5px] rounded-[12px]"
          style={{
            width: fillWidth,
            backgroundColor: isDark ? 'rgba(11,12,15,0.14)' : 'rgba(255,255,255,0.16)',
          }}
        />
      )}

      {/* Low-Luminance Clipped Tap / Latch Impact Mark */}
      {!reduced && (
        <AnimatePresence>
          {impactMark && (
            <motion.span
              key={`stl-imp-${impactMark.id}`}
              aria-hidden="true"
              initial={{ scale: 0.3, opacity: 0.78 }}
              animate={{ scale: 1.9, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[52px] h-[52px] rounded-full z-[1]"
              style={{
                left: impactMark.x - 26,
                border: `1.2px solid ${isDark ? 'rgba(11,12,15,0.34)' : 'rgba(255,255,255,0.42)'}`,
                backgroundColor: isDark ? 'rgba(11,12,15,0.08)' : 'rgba(255,255,255,0.10)',
              }}
            />
          )}
        </AnimatePresence>
      )}

      {/* Sliding Machined Thumb (Hidden in Update mode for honest Tap-Only UX) */}
      {!isUpdateMode && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute left-[5px] top-[5px] w-[46px] h-[46px] rounded-[12px] flex items-center justify-center z-10"
          style={{
            x: reduced ? 0 : thumbX,
            scaleX: reduced ? 1 : thumbScaleX,
            scaleY: reduced ? 1 : thumbScaleY,
            backgroundColor: isDark ? '#0B0C0F' : '#FAF9F5',
            color: isDark ? '#F3F1EA' : '#141518',
            boxShadow: '0 2px 6px rgba(0,0,0,0.22)',
          }}
        >
          {committedFlash ? (
            <Check className="w-5 h-5" strokeWidth={2.5} />
          ) : (
            <ChevronRight className="w-5 h-5" strokeWidth={2.4} />
          )}
        </motion.div>
      )}

      {/* Center Label & Honest Action Subtitle */}
      <motion.div
        style={{ opacity: isUpdateMode || reduced ? 1 : labelOpacity }}
        className={`relative z-[2] flex flex-col items-center justify-center text-center pointer-events-none ${
          isUpdateMode ? 'px-4' : 'pl-12 pr-4'
        }`}
      >
        <span className="text-[14.5px] font-semibold tracking-[-0.01em] leading-tight whitespace-nowrap">
          {committedFlash ? 'Set Logged' : label}
        </span>
        <span className="text-[9.5px] font-mono-num uppercase tracking-[0.11em] opacity-70 leading-tight mt-0.5 whitespace-nowrap">
          {isUpdateMode ? 'TAP TO SAVE CHANGES' : sublabel || 'TAP OR SLIDE TO LOG'}
        </span>
      </motion.div>
    </motion.div>
  );
}
