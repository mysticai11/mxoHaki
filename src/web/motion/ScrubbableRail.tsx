import React, { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useSpring } from 'motion/react';
import { useTheme } from '../../theme';
import { prefersReducedMotion, rubberBand } from './engine';
import { concentricRadius, SPRING } from './tokens';

export interface ScrubbableOption<T extends string = string> {
  readonly id: T;
  readonly label: string;
  readonly icon?: React.ReactNode;
  readonly badge?: string | number;
}

export interface ScrubbableRailProps<T extends string = string> {
  readonly options: readonly ScrubbableOption<T>[];
  readonly value: T;
  readonly onChange: (nextValue: T) => void;
  readonly outerRadius?: number;
  readonly padding?: number;
  readonly size?: 'sm' | 'md' | 'nav';
  readonly className?: string;
  readonly ariaLabel?: string;
}

/**
 * ScrubbableRail v4 — Interruptible Sakuga Smear-Stretch Concentric Rail (Audio-Silent)
 *
 * - Vertical page scroll always wins cleanly (`touch-pan-y` + horizontal lock threshold).
 * - Velocity-coupled directional Sakuga smear-stretch mid-travel (`scaleX: 1.18–1.22, scaleY: 0.85`)
 *   snapping into a brief squash-and-settle (`scaleX: 0.96, scaleY: 1.04 -> 1.0`).
 * - 100% interruptible mid-flight (grabbing mid-travel catches live position smoothly).
 * - Low-luminance clipped tap detent mark; strictly audio-silent UI navigation.
 */
export function ScrubbableRail<T extends string = string>({
  options,
  value,
  onChange,
  outerRadius = 14,
  padding = 4,
  size = 'md',
  className = '',
  ariaLabel,
}: ScrubbableRailProps<T>) {
  const { palette, mode } = useTheme();
  const isDark = mode === 'dark';
  const reduced = prefersReducedMotion();
  const railRef = useRef<HTMLDivElement | null>(null);
  const [railWidth, setRailWidth] = useState(0);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [tapMark, setTapMark] = useState<{ id: number; x: number } | null>(null);

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.id === value),
  );
  const activeIndex = scrubIndex ?? selectedIndex;
  const count = Math.max(1, options.length);
  const innerWidth = Math.max(0, railWidth - padding * 2);
  const slotWidth = innerWidth / count;
  const innerRadius = concentricRadius(outerRadius, padding);

  const thumbXRaw = useMotionValue(0);
  const thumbX = useSpring(thumbXRaw, SPRING.thumb);
  const thumbScaleX = useMotionValue(1);
  const thumbScaleY = useMotionValue(1);

  const pointerStateRef = useRef<{
    active: boolean;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
  }>({
    active: false,
    lockedAxis: 'none',
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
  });
  const lastDetentRef = useRef(selectedIndex);
  const prevSelectedRef = useRef(selectedIndex);
  const tapMarkSeqRef = useRef(0);
  const tapMarkTimerRef = useRef<number | null>(null);

  const triggerSmearSnap = useCallback(
    (travelSlots: number) => {
      if (reduced) return;
      const peakX = travelSlots >= 2 ? 1.22 : 1.18;
      const peakY = 0.85;
      animate(thumbScaleX, [1, peakX, 0.96, 1], {
        duration: 0.28,
        times: [0, 0.34, 0.72, 1],
        ease: [0.22, 1, 0.36, 1],
      });
      animate(thumbScaleY, [1, peakY, 1.04, 1], {
        duration: 0.28,
        times: [0, 0.34, 0.72, 1],
        ease: [0.22, 1, 0.36, 1],
      });
    },
    [reduced, thumbScaleX, thumbScaleY]
  );

  const spawnTapMark = useCallback(
    (targetIdx: number) => {
      if (reduced || slotWidth <= 0) return;
      tapMarkSeqRef.current += 1;
      const cx = padding + targetIdx * slotWidth + slotWidth * 0.5;
      setTapMark({ id: tapMarkSeqRef.current, x: cx });
      if (tapMarkTimerRef.current !== null) {
        window.clearTimeout(tapMarkTimerRef.current);
      }
      tapMarkTimerRef.current = window.setTimeout(() => {
        setTapMark(null);
        tapMarkTimerRef.current = null;
      }, 240);
    },
    [padding, reduced, slotWidth]
  );

  useLayoutEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const measure = () => {
      const nextWidth = el.clientWidth || el.getBoundingClientRect().width;
      if (nextWidth > 0) setRailWidth(nextWidth);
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
    const onGlobalCancel = () => {
      if (pointerStateRef.current.active) {
        pointerStateRef.current.active = false;
        pointerStateRef.current.pointerId = null;
        setIsScrubbing(false);
        setScrubIndex(null);
        if (slotWidth > 0) {
          thumbXRaw.set(selectedIndex * slotWidth);
          animate(thumbScaleX, 1, SPRING.smearSettle);
          animate(thumbScaleY, 1, SPRING.smearSettle);
        }
      }
    };
    window.addEventListener('blur', onGlobalCancel);
    window.addEventListener('pointercancel', onGlobalCancel);
    document.addEventListener('visibilitychange', onGlobalCancel);
    return () => {
      window.removeEventListener('blur', onGlobalCancel);
      window.removeEventListener('pointercancel', onGlobalCancel);
      document.removeEventListener('visibilitychange', onGlobalCancel);
      if (tapMarkTimerRef.current !== null) {
        window.clearTimeout(tapMarkTimerRef.current);
      }
    };
  }, [selectedIndex, slotWidth, thumbXRaw, thumbScaleX, thumbScaleY]);

  useEffect(() => {
    if (!pointerStateRef.current.active && slotWidth > 0) {
      const distSlots = Math.abs(selectedIndex - prevSelectedRef.current);
      thumbXRaw.set(selectedIndex * slotWidth);
      if (distSlots > 0 && !reduced) {
        triggerSmearSnap(distSlots);
      } else {
        thumbScaleX.set(1);
        thumbScaleY.set(1);
      }
      prevSelectedRef.current = selectedIndex;
      lastDetentRef.current = selectedIndex;
    }
  }, [selectedIndex, slotWidth, thumbXRaw, thumbScaleX, thumbScaleY, reduced, triggerSmearSnap]);

  const computeIndexFromClientX = (clientX: number): { index: number; visualX: number } => {
    const el = railRef.current;
    if (!el || slotWidth <= 0) return { index: selectedIndex, visualX: 0 };
    const rect = el.getBoundingClientRect();
    const relX = clientX - rect.left - padding;
    const maxPos = (count - 1) * slotWidth;
    const rawPos = relX - slotWidth * 0.5;

    let visualX = rawPos;
    if (rawPos < 0) {
      visualX = rubberBand(rawPos, slotWidth * 0.45);
    } else if (rawPos > maxPos) {
      visualX = maxPos + rubberBand(rawPos - maxPos, slotWidth * 0.45);
    }

    const idx = Math.max(0, Math.min(count - 1, Math.floor(relX / slotWidth)));
    return { index: idx, visualX };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (slotWidth <= 0) return;
    // Interruptible mid-flight catch: lock raw target to live animated thumb position immediately
    const liveX = thumbX.get();
    if (Number.isFinite(liveX)) {
      thumbXRaw.set(liveX);
    }
    pointerStateRef.current = {
      active: true,
      lockedAxis: 'none',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      velocityX: 0,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;

    const totalDx = e.clientX - st.startX;
    const totalDy = e.clientY - st.startY;

    if (st.lockedAxis === 'none') {
      if (Math.abs(totalDy) > 8 && Math.abs(totalDy) > Math.abs(totalDx)) {
        st.lockedAxis = 'vertical';
        st.active = false;
        setIsScrubbing(false);
        setScrubIndex(null);
        return;
      }
      if (Math.abs(totalDx) > 9 && Math.abs(totalDx) > Math.abs(totalDy) * 1.5) {
        st.lockedAxis = 'horizontal';
        setIsScrubbing(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else {
        return;
      }
    }

    if (st.lockedAxis !== 'horizontal') return;
    const now = performance.now();
    const dt = Math.max(4, now - st.lastTime);
    const stepDx = e.clientX - st.lastX;
    st.velocityX = (stepDx / dt) * 1000;
    st.lastX = e.clientX;
    st.lastTime = now;

    const { index, visualX } = computeIndexFromClientX(e.clientX);
    setScrubIndex(index);
    if (!reduced) {
      thumbXRaw.set(visualX);
      const speedNorm = Math.min(1, Math.abs(st.velocityX) / 900);
      thumbScaleX.set(1.04 + speedNorm * 0.18); // up to 1.22 mid-travel smear
      thumbScaleY.set(0.96 - speedNorm * 0.11); // down to 0.85 mid-travel smear
    }
    if (index !== lastDetentRef.current) {
      lastDetentRef.current = index;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(4);
      }
    }
  };

  const finishScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st.active) return;
    const wasVertical = st.lockedAxis === 'vertical';
    const wasHorizontal = st.lockedAxis === 'horizontal';
    const releaseVx = st.velocityX;
    st.active = false;
    setIsScrubbing(false);

    if (st.pointerId !== null) {
      try {
        if (e.currentTarget.hasPointerCapture(st.pointerId)) {
          e.currentTarget.releasePointerCapture(st.pointerId);
        }
      } catch {
        // ignore
      }
      st.pointerId = null;
    }

    setScrubIndex(null);
    if (wasVertical) return;

    // Velocity-projected target slot on fast flicks
    const projectedClientX = wasHorizontal ? e.clientX + releaseVx * 0.065 : e.clientX;
    const { index } = computeIndexFromClientX(projectedClientX);
    spawnTapMark(index);

    if (!reduced && slotWidth > 0) {
      thumbXRaw.set(index * slotWidth);
      if (wasHorizontal) {
        // Brief squash-and-settle on catch release
        animate(thumbScaleX, [thumbScaleX.get(), 0.96, 1], {
          duration: 0.22,
          times: [0, 0.45, 1],
          ease: [0.22, 1, 0.36, 1],
        });
        animate(thumbScaleY, [thumbScaleY.get(), 1.04, 1], {
          duration: 0.22,
          times: [0, 0.45, 1],
          ease: [0.22, 1, 0.36, 1],
        });
      } else {
        triggerSmearSnap(Math.max(1, Math.abs(index - selectedIndex)));
      }
    }

    const targetOption = options[index];
    if (targetOption && targetOption.id !== value) {
      prevSelectedRef.current = index;
      startTransition(() => {
        onChange(targetOption.id);
      });
    }
  };

  const cancelScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st.active) return;
    st.active = false;
    setIsScrubbing(false);
    if (st.pointerId !== null) {
      try {
        if (e.currentTarget.hasPointerCapture(st.pointerId)) {
          e.currentTarget.releasePointerCapture(st.pointerId);
        }
      } catch {
        // ignore
      }
      st.pointerId = null;
    }
    setScrubIndex(null);
    if (!reduced && slotWidth > 0) {
      thumbXRaw.set(selectedIndex * slotWidth);
      animate(thumbScaleX, 1, SPRING.smearSettle);
      animate(thumbScaleY, 1, SPRING.smearSettle);
    }
  };

  const heightClass =
    size === 'nav' ? 'min-h-[58px]' : size === 'sm' ? 'min-h-[42px]' : 'min-h-[48px]';

  return (
    <div
      ref={railRef}
      data-no-stage-swipe="true"
      role="tablist"
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishScrub}
      onPointerCancel={cancelScrub}
      className={`rail relative grid select-none touch-pan-y overflow-hidden border ${heightClass} ${className}`}
      style={{
        gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`,
        padding: `${padding}px`,
        borderRadius: `${outerRadius}px`,
        backgroundColor: palette.well,
        borderColor: isScrubbing ? palette.hairlineStrong : palette.wellBorder,
      }}
    >
      {/* Low-Luminance Clipped Tap Detent Mark */}
      {!reduced && (
        <AnimatePresence>
          {tapMark && (
            <motion.span
              key={`rail-imp-${tapMark.id}`}
              aria-hidden="true"
              initial={{ scale: 0.35, opacity: 0.75 }}
              animate={{ scale: 1.55, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[40px] h-[40px] rounded-full z-[1]"
              style={{
                left: tapMark.x - 20,
                border: `1.1px solid ${isDark ? 'rgba(212,135,84,0.28)' : 'rgba(184,93,42,0.22)'}`,
                backgroundColor: isDark ? 'rgba(212,135,84,0.06)' : 'rgba(28,25,21,0.04)',
              }}
            />
          )}
        </AnimatePresence>
      )}

      {/* Concentric Magnetic Sliding Thumb with Sakuga Smear-Stretch */}
      {slotWidth > 0 ? (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0"
          style={{
            top: `${padding}px`,
            bottom: `${padding}px`,
            left: `${padding}px`,
            width: `${slotWidth}px`,
            borderRadius: `${innerRadius}px`,
            x: reduced ? selectedIndex * slotWidth : thumbX,
            scaleX: reduced ? 1 : thumbScaleX,
            scaleY: reduced ? 1 : thumbScaleY,
            backgroundColor: palette.surfaceElevated,
            border: `1px solid ${isScrubbing ? palette.copperBorder : palette.hairlineStrong}`,
            boxShadow:
              mode === 'dark'
                ? 'inset 0 1px 0 rgba(255,255,255,0.11), 0 3px 8px rgba(0,0,0,0.45)'
                : '0 2px 6px rgba(20,21,24,0.09), 0 4px 12px rgba(20,21,24,0.05)',
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute"
          style={{
            top: `${padding}px`,
            bottom: `${padding}px`,
            left: `calc(${padding}px + (100% - ${padding * 2}px) * ${selectedIndex / count})`,
            width: `calc((100% - ${padding * 2}px) / ${count})`,
            borderRadius: `${innerRadius}px`,
            backgroundColor: palette.surfaceElevated,
            border: `1px solid ${palette.hairlineStrong}`,
            boxShadow:
              mode === 'dark'
                ? 'inset 0 1px 0 rgba(255,255,255,0.11), 0 3px 8px rgba(0,0,0,0.45)'
                : '0 2px 6px rgba(20,21,24,0.09), 0 4px 12px rgba(20,21,24,0.05)',
          }}
        />
      )}

      {/* Option Labels */}
      {options.map((opt, idx) => {
        const isActive = idx === activeIndex;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={opt.id === value}
            onClick={(e) => {
              if (e.detail === 0 && opt.id !== value) {
                startTransition(() => onChange(opt.id));
              }
            }}
            className={`relative z-10 flex items-center justify-center gap-1.5 px-2 font-semibold transition-colors duration-150 cursor-pointer ${
              size === 'nav'
                ? 'flex-col gap-0.5 py-1.5 text-[11px]'
                : size === 'sm'
                  ? 'text-[12px]'
                  : 'text-[13px]'
            }`}
            style={{
              color: isActive ? palette.inkPrimary : palette.inkTertiary,
              borderRadius: `${innerRadius}px`,
            }}
          >
            {opt.icon && (
              <motion.span
                animate={{
                  scale: isActive && !reduced ? 1.08 : 1,
                  y: isActive && !reduced ? -0.5 : 0,
                }}
                transition={SPRING.pop}
                className="shrink-0 flex items-center justify-center"
                style={{ color: isActive ? palette.inkPrimary : palette.inkTertiary }}
              >
                {opt.icon}
              </motion.span>
            )}
            <span className="whitespace-nowrap leading-none">{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                className="font-mono-num text-[10px] px-1.5 py-0.5 rounded-full leading-none"
                style={{
                  backgroundColor: isActive ? palette.accentSoft : palette.surfaceSubtle,
                  color: isActive ? palette.inkPrimary : palette.inkTertiary,
                }}
              >
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
