import React, { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import { useTheme } from '../../theme';
import { prefersReducedMotion, rubberBand } from './engine';
import { haptic } from './haptics';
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
 * ScrubbableRail v3 — Scroll-Immune Concentric Hardware Rail (Audit Points 13, 14, 27)
 *
 * - Vertical page scroll always wins cleanly (`touch-pan-y` + horizontal lock threshold).
 * - Sculptural ivory/obsidian indicator thumb (zero noisy green fills in Dark Carbon).
 * - Concentric corner geometry: innerRadius = max(4, outerRadius - padding).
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
  const reduced = prefersReducedMotion();
  const railRef = useRef<HTMLDivElement | null>(null);
  const [railWidth, setRailWidth] = useState(0);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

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
  const thumbScaleXRaw = useMotionValue(1);
  const thumbScaleYRaw = useMotionValue(1);
  const thumbX = useSpring(thumbXRaw, SPRING.thumb);
  const thumbScaleX = useSpring(thumbScaleXRaw, SPRING.press);
  const thumbScaleY = useSpring(thumbScaleYRaw, SPRING.press);

  const pointerStateRef = useRef<{
    active: boolean;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
  }>({
    active: false,
    lockedAxis: 'none',
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
  });
  const lastDetentRef = useRef(selectedIndex);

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
          thumbScaleXRaw.set(1);
          thumbScaleYRaw.set(1);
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
    };
  }, [selectedIndex, slotWidth, thumbXRaw, thumbScaleXRaw, thumbScaleYRaw]);

  useEffect(() => {
    if (!pointerStateRef.current.active && slotWidth > 0) {
      thumbXRaw.set(selectedIndex * slotWidth);
      thumbScaleXRaw.set(1);
      thumbScaleYRaw.set(1);
      lastDetentRef.current = selectedIndex;
    }
  }, [selectedIndex, slotWidth, thumbXRaw, thumbScaleXRaw, thumbScaleYRaw]);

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
    pointerStateRef.current = {
      active: true,
      lockedAxis: 'none',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;

    const totalDx = e.clientX - st.startX;
    const totalDy = e.clientY - st.startY;

    if (st.lockedAxis === 'none') {
      if (Math.abs(totalDy) > 8 && Math.abs(totalDy) > Math.abs(totalDx)) {
        // Yield immediately to vertical page scroll
        st.lockedAxis = 'vertical';
        st.active = false;
        setIsScrubbing(false);
        setScrubIndex(null);
        return;
      }
      if (Math.abs(totalDx) > 10 && Math.abs(totalDx) > Math.abs(totalDy) * 1.6) {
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
    const stepDx = e.clientX - st.lastX;
    st.lastX = e.clientX;

    const { index, visualX } = computeIndexFromClientX(e.clientX);
    setScrubIndex(index);
    if (!reduced) {
      thumbXRaw.set(visualX);
      const stretch = 1.03 + Math.min(0.1, Math.abs(stepDx) * 0.0055);
      thumbScaleXRaw.set(stretch);
      thumbScaleYRaw.set(0.96);
    }
    if (index !== lastDetentRef.current) {
      lastDetentRef.current = index;
      haptic.tick();
    }
  };

  const finishScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st.active) return;
    const wasVertical = st.lockedAxis === 'vertical';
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

    const { index } = computeIndexFromClientX(e.clientX);
    if (!reduced && slotWidth > 0) {
      thumbXRaw.set(index * slotWidth);
      thumbScaleXRaw.set(1);
      thumbScaleYRaw.set(1);
    }
    const targetOption = options[index];
    if (targetOption && targetOption.id !== value) {
      haptic.tick();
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
      thumbScaleXRaw.set(1);
      thumbScaleYRaw.set(1);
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
      {/* Concentric Magnetic Sliding Thumb (zero 1-frame flash via CSS % fallback) */}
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
            border: `1px solid ${isScrubbing ? palette.accentBorder : palette.hairlineStrong}`,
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
                haptic.tick();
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
