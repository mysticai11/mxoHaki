import React, { useEffect, useRef, useState } from 'react';
import { cardSurfacePhysics } from '../../motion/cardSurfacePhysics';
import { useTheme } from '../../theme';
import { prefersReducedMotion } from './engine';
import { haptic } from './haptics';

export interface CardSurfaceProps {
  readonly as?: 'section' | 'div' | 'button';
  readonly onPress?: (origin: { x: number; y: number }, event: React.MouseEvent<HTMLElement>) => void;
  readonly onClick?: (event: React.MouseEvent<HTMLElement>) => void;
  /** Maximum 3D leverage tilt in degrees (strictly capped <= 1.6deg on static hero cards; 0deg in scroll lists). */
  readonly maxTiltDeg?: number;
  /** Scroll-safe 35ms tilt/press delay (default true for cards in vertical scroll views). */
  readonly scrollSafe?: boolean;
  /** Set true inside scrollable lists to strictly lock tilt to 0deg. */
  readonly inScrollList?: boolean;
  /** Load-weighted mass factor (0.55..2.25) shaping spring inertia & switch thud pitch. */
  readonly massFactor?: number;
  /** Enable dual-phase machined switch acoustics (press thud + release click). */
  readonly switchAudio?: boolean;
  /** Optional elevated tier on the 3-step matte elevation ladder. */
  readonly elevated?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly contentClassName?: string;
  readonly style?: React.CSSProperties;
  readonly children: React.ReactNode;
  readonly 'aria-label'?: string;
  readonly 'data-no-stage-swipe'?: string;
}

/**
 * CardSurface v6 — Minimal Hardware-Device Matte Instrument Surface
 *
 * - Non-interactive containers (`as="section"` / `as="div"` without `onPress`/`onClick`) sit
 *   100% calm and still at rest AND under touch/scroll (zero wiggle, zero flash).
 * - Interactive hero & action cards engage genuine machined hardware physics:
 *     1. Crisp 1px specular top lip + 3-tier matte elevation shadow at rest (0% idle GPU).
 *     2. Physical +1.6px Z-axis depression, shadow collapse, and subtle recessed inner shadow on press.
 *     3. Restrained <= ±1.6° leverage tilt on static hero cards ONLY (0° locked in scroll lists + 35ms guard).
 *     4. Dual-phase press-thud / release-click audio weighted by `massFactor`.
 * - Zero dot-matrix grids, zero vernier crosshairs, zero circular pressure ripples, zero blur.
 */
export function CardSurface({
  as = 'section',
  onPress,
  onClick,
  maxTiltDeg = 1.4,
  scrollSafe = true,
  inScrollList = false,
  massFactor = 1.0,
  switchAudio = false,
  elevated = false,
  disabled = false,
  className = '',
  contentClassName = '',
  style,
  children,
  'aria-label': ariaLabel,
  'data-no-stage-swipe': dataNoStageSwipe,
}: CardSurfaceProps) {
  const { palette, mode } = useTheme();
  const reduced = prefersReducedMotion();
  const rootRef = useRef<HTMLElement | null>(null);
  const [pressed, setPressed] = useState(false);

  const isInteractive = as === 'button' || Boolean(onPress) || Boolean(onClick);
  const effectiveTilt = inScrollList ? 0 : Math.min(1.4, Math.max(0, maxTiltDeg));

  const downMetaRef = useRef<{ x: number; y: number; active: boolean; cancelled: boolean }>({
    x: 0,
    y: 0,
    active: false,
    cancelled: false,
  });

  useEffect(() => {
    const el = rootRef.current;
    if (!el || !isInteractive) return;
    return cardSurfacePhysics.register(el, {
      mode: 'card',
      maxTiltDeg: effectiveTilt,
      zTravelPx: 1.5,
      scrollSafe,
      inScrollList,
      massFactor,
      driveTransform: true,
    });
  }, [isInteractive, effectiveTilt, scrollSafe, inScrollList, massFactor]);

  useEffect(() => {
    if (!isInteractive) return;
    const releaseOnGlobalCancel = () => {
      if (downMetaRef.current.active) {
        downMetaRef.current.active = false;
        setPressed(false);
      }
    };
    window.addEventListener('blur', releaseOnGlobalCancel);
    window.addEventListener('pointercancel', releaseOnGlobalCancel);
    document.addEventListener('visibilitychange', releaseOnGlobalCancel);
    return () => {
      window.removeEventListener('blur', releaseOnGlobalCancel);
      window.removeEventListener('pointercancel', releaseOnGlobalCancel);
      document.removeEventListener('visibilitychange', releaseOnGlobalCancel);
    };
  }, [isInteractive]);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!isInteractive || disabled) return;
    const el = rootRef.current;
    if (!el) return;
    downMetaRef.current = { x: e.clientX, y: e.clientY, active: true, cancelled: false };
    setPressed(true);
    cardSurfacePhysics.pointerDown(el, e.clientX, e.clientY, {
      mode: 'card',
      maxTiltDeg: effectiveTilt,
      zTravelPx: 1.5,
      scrollSafe,
      inScrollList,
      massFactor,
      driveTransform: true,
    });
    if (switchAudio || onPress || onClick) {
      haptic.pressDown(0, massFactor);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const meta = downMetaRef.current;
    if (!isInteractive || !meta.active || disabled) return;
    const el = rootRef.current;
    if (!el) return;

    const dx = e.clientX - meta.x;
    const dy = e.clientY - meta.y;
    if (scrollSafe && Math.hypot(dx, dy) > 10) {
      meta.cancelled = true;
      meta.active = false;
      setPressed(false);
      cardSurfacePhysics.pointerUp(el, true);
      return;
    }
    cardSurfacePhysics.pointerMove(el, e.clientX, e.clientY);
  };

  const release = (cancelled: boolean) => {
    const meta = downMetaRef.current;
    if (!meta.active) return;
    meta.active = false;
    setPressed(false);
    if (rootRef.current) {
      cardSurfacePhysics.pointerUp(rootRef.current, cancelled);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!isInteractive || disabled || downMetaRef.current.cancelled) {
      downMetaRef.current.cancelled = false;
      return;
    }
    if (switchAudio || onPress || onClick) {
      haptic.releaseClick();
    }
    if (onPress) {
      const rect = rootRef.current?.getBoundingClientRect();
      const ox = e.clientX || (rect ? rect.left + rect.width * 0.5 : window.innerWidth * 0.5);
      const oy = e.clientY || (rect ? rect.top + rect.height * 0.5 : window.innerHeight * 0.5);
      onPress({ x: ox, y: oy }, e);
    }
    onClick?.(e);
  };

  const isDark = mode === 'dark';

  // Clean 3-tier matte hardware elevation ladder
  const restShadow = isDark
    ? elevated
      ? 'inset 0 1px 0 rgba(255,255,255,0.095), var(--sx, 0px) calc(10px + var(--sy, 0px)) 24px rgba(0,0,0,0.40), 0 2px 4px rgba(0,0,0,0.32)'
      : 'inset 0 1px 0 rgba(255,255,255,0.075), var(--sx, 0px) calc(7px + var(--sy, 0px)) 18px rgba(0,0,0,0.30), 0 1.5px 3px rgba(0,0,0,0.24)'
    : elevated
      ? 'inset 0 1px 0 rgba(255,255,255,0.92), var(--sx, 0px) calc(8px + var(--sy, 0px)) 22px rgba(20,21,24,0.075), 0 1.5px 3px rgba(20,21,24,0.045)'
      : 'inset 0 1px 0 rgba(255,255,255,0.88), var(--sx, 0px) calc(5px + var(--sy, 0px)) 16px rgba(20,21,24,0.05), 0 1px 2px rgba(20,21,24,0.035)';

  const pressedShadow = isDark
    ? 'inset 0 1.5px 3px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.035), 0 1px 2px rgba(0,0,0,0.36)'
    : 'inset 0 1.5px 3px rgba(20,21,24,0.12), inset 0 1px 0 rgba(255,255,255,0.42), 0 1px 2px rgba(20,21,24,0.045)';

  const Tag = as;

  return (
    <Tag
      ref={rootRef as React.RefObject<never>}
      type={as === 'button' ? 'button' : undefined}
      disabled={as === 'button' ? disabled : undefined}
      aria-label={ariaLabel}
      data-no-stage-swipe={dataNoStageSwipe}
      onPointerDown={isInteractive ? handlePointerDown : undefined}
      onPointerMove={isInteractive ? handlePointerMove : undefined}
      onPointerUp={isInteractive ? () => release(false) : undefined}
      onPointerCancel={isInteractive ? () => release(true) : undefined}
      onPointerLeave={isInteractive ? () => release(true) : undefined}
      onClick={isInteractive ? handleClick : undefined}
      className={`relative min-w-0 max-w-full overflow-hidden ${isInteractive ? 'cursor-pointer text-left' : ''} ${className}`}
      style={{
        backgroundColor: elevated ? palette.surfaceElevated : palette.surface,
        borderColor: palette.hairline,
        transition: 'box-shadow 90ms ease-out, border-color 160ms ease',
        ...style,
        boxShadow:
          isInteractive && pressed && !reduced
            ? pressedShadow
            : (style?.boxShadow ?? restShadow),
      }}
    >
      {/* Subtle 1px Specular Bevel Perimeter Glint — interactive hardware cards only (0.00 at rest) */}
      {isInteractive && !reduced && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[2] rounded-[inherit]"
          style={{
            padding: '1px',
            opacity: 'var(--surf-int, 0)',
            background: isDark
              ? 'linear-gradient(var(--bevel-deg, 135deg), transparent 16%, rgba(243,241,234,0.28) 48%, transparent 80%)'
              : 'linear-gradient(var(--bevel-deg, 135deg), transparent 16%, rgba(20,21,24,0.18) 48%, transparent 80%)',
            WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            WebkitMaskComposite: 'xor',
            mask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            maskComposite: 'exclude',
          }}
        />
      )}

      {/* Content Layer: Strictly elevated on z-1 with razor-sharp legibility */}
      <div className={`relative z-[1] min-w-0 ${contentClassName}`}>{children}</div>
    </Tag>
  );
}
