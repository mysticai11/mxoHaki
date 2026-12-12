import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
} from 'motion/react';
import { cardSurfacePhysics } from '../../motion/cardSurfacePhysics';
import { useTheme } from '../../theme';
import { prefersReducedMotion } from './engine';
import { haptic } from './haptics';
import { SPRING } from './tokens';

export interface TactilePressProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'style'> {
  readonly onPress?: (origin: { x: number; y: number }, event: React.MouseEvent<HTMLButtonElement>) => void;
  readonly onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  readonly pressScale?: number;
  /** Physical Z-axis downward depression in px (default 1.5px). */
  readonly zTravelPx?: number;
  /** Surface hardware profile: 'button' | 'keycap' | 'card'. */
  readonly surfaceVariant?: 'button' | 'keycap' | 'card';
  /** Anisotropic 1px milled-bevel edge glint along perimeter (0.00 at rest). */
  readonly showSpecularRim?: boolean;
  /** Dual-phase machined switch acoustics (default FALSE for audio-silent UI nav; opt-in on workout keycaps/commits). */
  readonly switchAudio?: boolean;
  /** Load-weighted mass factor (0.55..2.25; default 1.0). */
  readonly massFactor?: number;
  /** Optional commit debounce window in ms (e.g. 320 for Log Set / Finish / Save). */
  readonly debounceMs?: number;
  /** Weighted touch-origin leverage tilt (capped <= 1.4deg). */
  readonly tiltMax?: number;
  readonly scrollSafe?: boolean;
  /** Strictly clipped 180ms internal diagonal CTA sheen on earned commits (Log Set / Finish). */
  readonly sakugaCommit?: boolean;
  readonly recoilKey?: number;
  readonly hapticFeedback?: 'none' | 'tick' | 'light' | 'medium';
  readonly style?: React.CSSProperties;
  readonly children: React.ReactNode;
}

interface ImpactMark {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

const IMPACT_MARK_SIZE = 44;

/**
 * TactilePress v7 — Low-Luminance Sakuga Hardware Switch (1:1 Parity with Mobile TactilePressable)
 *
 * - Snappy 45ms asymmetric press compression (`scaleX: 0.952, scaleY: 0.935`) + subtle overshoot
 *   spring rebound (`1.035 -> 1.0`) weighted by `massFactor`.
 * - Strict `> 8px` scroll-intent cancellation so vertical page scrolling never misfires taps.
 * - Low-luminance clipped tap impact mark: crisp detent ring + 4 radial hash-ticks
 *   (copper/titanium in Dark Carbon, sumi-ink/terracotta in Daylight Paper).
 * - Audio-silent UI navigation by default (`switchAudio` only fires when explicitly enabled or on workout keycaps/commits).
 */
export function TactilePress({
  onPress,
  onClick,
  pressScale,
  zTravelPx = 1.5,
  surfaceVariant = 'button',
  showSpecularRim,
  switchAudio,
  massFactor = 1.0,
  debounceMs = 0,
  tiltMax = 0,
  scrollSafe = true,
  sakugaCommit = false,
  recoilKey,
  hapticFeedback = 'none',
  disabled = false,
  className = '',
  style,
  type = 'button',
  children,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  ...rest
}: TactilePressProps) {
  const { mode } = useTheme();
  const isDark = mode === 'dark';
  const reduced = prefersReducedMotion();
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const clampedTiltMax = Math.min(1.4, Math.max(0, tiltMax));
  const enableRim =
    showSpecularRim ??
    (surfaceVariant === 'card' || surfaceVariant === 'keycap' || Boolean(sakugaCommit));
  // Strictly audio-silent UI navigation by default; workout commits opt in explicitly
  const enableSwitchAudio = Boolean(switchAudio);

  // Snappy asymmetric Sakuga press compression (buttons/keycaps: 0.952 / 0.935; large cards: 0.986 / 0.978)
  const targetScaleY =
    pressScale !== undefined
      ? Math.max(0.92, Math.min(0.992, pressScale))
      : surfaceVariant === 'card'
        ? 0.978
        : 0.935;
  const targetScaleX =
    pressScale !== undefined
      ? Math.max(0.935, Math.min(0.995, pressScale + 0.017))
      : surfaceVariant === 'card'
        ? 0.986
        : 0.952;

  const scaleY = useMotionValue(1);
  const scaleX = useMotionValue(1);
  const pressY = useMotionValue(0);

  const rotateXTarget = useMotionValue(0);
  const rotateYTarget = useMotionValue(0);
  const recoilYTarget = useMotionValue(0);

  const rotateX = useSpring(rotateXTarget, SPRING.plateTilt);
  const rotateY = useSpring(rotateYTarget, SPRING.plateTilt);
  const recoilY = useSpring(recoilYTarget, SPRING.recoil);

  const combinedY = useTransform([pressY, recoilY], ([py, ry]: number[]) => py + ry);

  const [pressed, setPressed] = useState(false);
  const [commitPulseId, setCommitPulseId] = useState<number>(0);
  const [impactMark, setImpactMark] = useState<ImpactMark | null>(null);

  const downPosRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const cancelledByScrollRef = useRef(false);
  const lastCommitAtRef = useRef<number>(0);
  const tiltDelayTimerRef = useRef<number | null>(null);
  const lastRecoilRef = useRef(recoilKey);
  const commitClearTimerRef = useRef<number | null>(null);
  const impactClearTimerRef = useRef<number | null>(null);
  const impactSeqRef = useRef(0);

  useEffect(() => {
    const el = btnRef.current;
    if (!el || !enableRim) return;
    return cardSurfacePhysics.register(el, {
      mode: surfaceVariant === 'card' ? 'card' : 'keycap',
      maxTiltDeg: 0,
      zTravelPx: 0,
      scrollSafe,
      massFactor,
      driveTransform: false,
    });
  }, [enableRim, surfaceVariant, scrollSafe, massFactor]);

  useEffect(() => {
    if (recoilKey === undefined || recoilKey === lastRecoilRef.current) return;
    lastRecoilRef.current = recoilKey;
    if (reduced) return;
    recoilYTarget.set(5);
    const id = window.setTimeout(() => {
      recoilYTarget.set(0);
    }, 72);
    return () => window.clearTimeout(id);
  }, [recoilKey, recoilYTarget, reduced]);

  const clearTiltDelay = useCallback(() => {
    if (tiltDelayTimerRef.current !== null) {
      window.clearTimeout(tiltDelayTimerRef.current);
      tiltDelayTimerRef.current = null;
    }
  }, []);

  const spawnImpactMark = useCallback(
    (clientX: number, clientY: number) => {
      if (reduced || !btnRef.current) return;
      const rect = btnRef.current.getBoundingClientRect();
      const lx =
        clientX > 0
          ? Math.max(0, Math.min(rect.width, clientX - rect.left))
          : rect.width * 0.5;
      const ly =
        clientY > 0
          ? Math.max(0, Math.min(rect.height, clientY - rect.top))
          : rect.height * 0.5;
      impactSeqRef.current += 1;
      setImpactMark({ id: impactSeqRef.current, x: lx, y: ly });
      if (impactClearTimerRef.current !== null) {
        window.clearTimeout(impactClearTimerRef.current);
      }
      impactClearTimerRef.current = window.setTimeout(() => {
        setImpactMark(null);
        impactClearTimerRef.current = null;
      }, 240);
    },
    [reduced]
  );

  const releaseSpring = useCallback(
    (cancelled: boolean) => {
      clearTiltDelay();
      const weightedMass = Math.max(0.72, Math.min(1.45, 0.72 + massFactor * 0.18));

      if (!reduced) {
        if (cancelled) {
          const cancelCfg = { type: 'spring' as const, stiffness: 460, damping: 34, mass: 0.8 };
          animate(pressY, 0, cancelCfg);
          animate(scaleY, 1, cancelCfg);
          animate(scaleX, 1, cancelCfg);
        } else {
          // Overshoot Sakuga rebound (1.035 -> 1.0 for buttons/keycaps; 1.012 -> 1.0 for cards)
          const peak = surfaceVariant === 'card' ? 1.012 : 1.035;
          animate(pressY, 0, { type: 'spring', stiffness: 460, damping: 24, mass: weightedMass });
          animate(scaleX, [scaleX.get(), peak, 1], {
            duration: 0.24,
            times: [0, 0.42, 1],
            ease: [0.22, 1, 0.36, 1],
          });
          animate(scaleY, [scaleY.get(), peak, 1], {
            duration: 0.24,
            times: [0, 0.42, 1],
            ease: [0.22, 1, 0.36, 1],
          });
        }
      } else {
        pressY.set(0);
        scaleY.set(1);
        scaleX.set(1);
      }
      rotateXTarget.set(0);
      rotateYTarget.set(0);
      downPosRef.current = null;
      setPressed(false);
      if (enableRim && btnRef.current) {
        cardSurfacePhysics.pointerUp(btnRef.current, cancelled);
      }
    },
    [
      clearTiltDelay,
      reduced,
      massFactor,
      surfaceVariant,
      pressY,
      scaleY,
      scaleX,
      rotateXTarget,
      rotateYTarget,
      enableRim,
    ]
  );

  useEffect(() => {
    const onGlobalReset = () => {
      if (downPosRef.current) {
        releaseSpring(true);
      }
    };
    window.addEventListener('blur', onGlobalReset);
    window.addEventListener('pointercancel', onGlobalReset);
    document.addEventListener('visibilitychange', onGlobalReset);
    return () => {
      window.removeEventListener('blur', onGlobalReset);
      window.removeEventListener('pointercancel', onGlobalReset);
      document.removeEventListener('visibilitychange', onGlobalReset);
      clearTiltDelay();
      if (commitClearTimerRef.current !== null) {
        window.clearTimeout(commitClearTimerRef.current);
      }
      if (impactClearTimerRef.current !== null) {
        window.clearTimeout(impactClearTimerRef.current);
      }
    };
  }, [releaseSpring, clearTiltDelay]);

  const applyWeightedTilt = useCallback(
    (clientX: number, clientY: number) => {
      if (reduced || clampedTiltMax <= 0 || !btnRef.current) return;
      const rect = btnRef.current.getBoundingClientRect();
      const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1));
      rotateYTarget.set(nx * clampedTiltMax);
      rotateXTarget.set(-ny * clampedTiltMax);
    },
    [reduced, clampedTiltMax, rotateXTarget, rotateYTarget]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerDown?.(e);
    if (disabled) return;
    cancelledByScrollRef.current = false;
    downPosRef.current = { x: e.clientX, y: e.clientY, at: performance.now() };
    setPressed(true);
    spawnImpactMark(e.clientX, e.clientY);

    if (enableSwitchAudio) {
      haptic.pressDown(0, massFactor);
    }

    if (enableRim && btnRef.current) {
      cardSurfacePhysics.pointerDown(btnRef.current, e.clientX, e.clientY, {
        mode: surfaceVariant === 'card' ? 'card' : 'keycap',
        maxTiltDeg: 0,
        zTravelPx: 0,
        scrollSafe,
        massFactor,
        driveTransform: false,
      });
    }

    if (!reduced) {
      // Snappy 45ms asymmetric Sakuga compression
      animate(pressY, zTravelPx, { duration: 0.045, ease: [0.2, 0, 0, 1] });
      animate(scaleY, targetScaleY, { duration: 0.045, ease: [0.2, 0, 0, 1] });
      animate(scaleX, targetScaleX, { duration: 0.045, ease: [0.2, 0, 0, 1] });

      if (clampedTiltMax > 0) {
        clearTiltDelay();
        if (scrollSafe) {
          const cx = e.clientX;
          const cy = e.clientY;
          tiltDelayTimerRef.current = window.setTimeout(() => {
            tiltDelayTimerRef.current = null;
            if (downPosRef.current && !cancelledByScrollRef.current) {
              applyWeightedTilt(cx, cy);
            }
          }, 35);
        } else {
          applyWeightedTilt(e.clientX, e.clientY);
        }
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerMove?.(e);
    if (!downPosRef.current || disabled) return;
    const dist = Math.hypot(e.clientX - downPosRef.current.x, e.clientY - downPosRef.current.y);
    // Strict > 8px scroll-intent cancellation matching mobile TactilePressable
    if (scrollSafe && dist > 8) {
      cancelledByScrollRef.current = true;
      releaseSpring(true);
      return;
    }
    if (enableRim && btnRef.current) {
      cardSurfacePhysics.pointerMove(btnRef.current, e.clientX, e.clientY);
    }
    if (
      !reduced &&
      clampedTiltMax > 0 &&
      performance.now() - downPosRef.current.at >= (scrollSafe ? 35 : 0)
    ) {
      applyWeightedTilt(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerUp?.(e);
    releaseSpring(false);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerCancel?.(e);
    cancelledByScrollRef.current = true;
    releaseSpring(true);
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerLeave?.(e);
    if (downPosRef.current) {
      releaseSpring(true);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled || cancelledByScrollRef.current) {
      cancelledByScrollRef.current = false;
      return;
    }

    if (debounceMs > 0) {
      const now = performance.now();
      if (now - lastCommitAtRef.current < debounceMs) {
        return;
      }
      lastCommitAtRef.current = now;
    }

    if (enableSwitchAudio) {
      haptic.releaseClick();
      if (hapticFeedback === 'medium') {
        haptic.medium();
      }
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      // Audio-silent UI navigation: subtle vibration only on supported mobile browsers
      if (hapticFeedback === 'medium') navigator.vibrate(10);
      else if (hapticFeedback === 'light') navigator.vibrate(5);
    }

    if (sakugaCommit && !reduced) {
      setCommitPulseId((prev) => prev + 1);
      if (commitClearTimerRef.current !== null) {
        window.clearTimeout(commitClearTimerRef.current);
      }
      commitClearTimerRef.current = window.setTimeout(() => {
        setCommitPulseId(0);
        commitClearTimerRef.current = null;
      }, 220);
    }

    const rect = btnRef.current?.getBoundingClientRect();
    const ox = e.clientX || (rect ? rect.left + rect.width * 0.5 : window.innerWidth * 0.5);
    const oy = e.clientY || (rect ? rect.top + rect.height * 0.5 : window.innerHeight * 0.5);
    onPress?.({ x: ox, y: oy }, e);
    onClick?.(e);
  };

  const transformPerspective = useTransform(rotateX, () => (clampedTiltMax > 0 ? 960 : 0));

  const pressedBoxShadow = isDark
    ? 'inset 0 1.5px 3px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.035), 0 1px 2px rgba(0,0,0,0.34)'
    : 'inset 0 1.5px 3px rgba(20,21,24,0.12), inset 0 1px 0 rgba(255,255,255,0.42), 0 1px 2px rgba(20,21,24,0.05)';

  // Low-luminance tap impact palette (copper/titanium in Dark, sumi-ink/terracotta in Light)
  const impactRingStroke = isDark ? 'rgba(212, 135, 84, 0.28)' : 'rgba(184, 93, 42, 0.24)';
  const impactHashStroke = isDark ? 'rgba(243, 241, 234, 0.22)' : 'rgba(20, 21, 24, 0.18)';
  const impactFill = isDark ? 'rgba(212, 135, 84, 0.06)' : 'rgba(28, 25, 21, 0.045)';

  return (
    <motion.button
      ref={btnRef}
      type={type}
      disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      style={{
        ...style,
        boxShadow:
          pressed && !disabled && !reduced ? pressedBoxShadow : style?.boxShadow,
        transition: style?.transition ?? 'box-shadow 85ms ease-out',
        scaleX: reduced ? 1 : scaleX,
        scaleY: reduced ? 1 : scaleY,
        y: reduced ? 0 : combinedY,
        rotateX: reduced || clampedTiltMax === 0 ? 0 : rotateX,
        rotateY: reduced || clampedTiltMax === 0 ? 0 : rotateY,
        transformPerspective: clampedTiltMax > 0 ? transformPerspective : undefined,
        transformStyle: clampedTiltMax > 0 ? 'preserve-3d' : undefined,
      }}
      className={`relative overflow-hidden select-none outline-none focus-visible:ring-2 focus-visible:ring-current/45 ${
        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
      } ${className}`}
      {...(rest as Record<string, unknown>)}
    >
      {/* Low-Luminance Clipped Sakuga Tap Impact Mark (detent ring + 4 radial hash-ticks) */}
      {!reduced && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-[inherit]"
        >
          <AnimatePresence>
            {impactMark && (
              <motion.svg
                key={`imp-${impactMark.id}`}
                width={IMPACT_MARK_SIZE}
                height={IMPACT_MARK_SIZE}
                viewBox="0 0 44 44"
                fill="none"
                initial={{ scale: 0.32, opacity: 0.9 }}
                animate={{ scale: 1.55, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: 'absolute',
                  left: impactMark.x - IMPACT_MARK_SIZE / 2,
                  top: impactMark.y - IMPACT_MARK_SIZE / 2,
                  willChange: 'transform, opacity',
                }}
              >
                <circle
                  cx="22"
                  cy="22"
                  r="12"
                  fill={impactFill}
                  stroke={impactRingStroke}
                  strokeWidth="1.15"
                />
                <line x1="22" y1="3" x2="22" y2="7.5" stroke={impactHashStroke} strokeWidth="1.1" strokeLinecap="round" />
                <line x1="22" y1="36.5" x2="22" y2="41" stroke={impactHashStroke} strokeWidth="1.1" strokeLinecap="round" />
                <line x1="3" y1="22" x2="7.5" y2="22" stroke={impactHashStroke} strokeWidth="1.1" strokeLinecap="round" />
                <line x1="36.5" y1="22" x2="41" y2="22" stroke={impactHashStroke} strokeWidth="1.1" strokeLinecap="round" />
              </motion.svg>
            )}
          </AnimatePresence>
        </span>
      )}

      {/* Strictly clipped 180ms internal diagonal sheen on earned commits only */}
      {sakugaCommit && !reduced && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]"
        >
          <AnimatePresence>
            {commitPulseId > 0 && (
              <motion.span
                key={`sheen-${commitPulseId}`}
                initial={{ x: '-130%', opacity: 0.42 }}
                animate={{ x: '230%', opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-y-[-20%] left-0 w-[40%]"
                style={{
                  transform: 'skewX(-24deg)',
                  background:
                    'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.38) 50%, transparent 100%)',
                }}
              />
            )}
          </AnimatePresence>
        </span>
      )}

      {/* Subtle 1px Anisotropic Specular Perimeter Glint (0.00 at rest) */}
      {enableRim && !reduced && (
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

      {children}
    </motion.button>
  );
}
