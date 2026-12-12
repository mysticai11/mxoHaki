import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import { Minus, Plus } from 'lucide-react';
import { cardSurfacePhysics } from '../../motion/cardSurfacePhysics';
import { useTheme } from '../../theme';
import { prefersReducedMotion } from './engine';
import { haptic } from './haptics';
import { OdometerNumber } from './OdometerNumber';
import { TactilePress } from './TactilePress';
import { SPRING } from './tokens';

export interface FlywheelStepperProps {
  readonly label: string;
  readonly displayValue: string;
  readonly unitLabel?: string;
  readonly numericValueForInput?: number | null;
  readonly placeholder?: string;
  readonly onStep: (deltaSteps: number) => void;
  readonly onDirectInput?: (rawValue: string) => void;
  readonly recoilKey?: number;
  readonly disabled?: boolean;
  readonly subtitle?: string;
  readonly compact?: boolean;
  /** Load-weighted mass factor (0.55..2.25) shaping switch thud & mechanical inertia. */
  readonly massFactor?: number;
  /** Optional lower numeric bound (e.g. min=1 on Reps). */
  readonly minValue?: number;
  /** Render machined horizontal knurled vernier tick strip under readout (hero weight parity). */
  readonly showKnurledVernier?: boolean;
  /** Allow horizontal drag-to-scrub in addition to vertical wheel scrubbing. */
  readonly horizontalScrub?: boolean;
}

const WHEEL_DETENT_PX = 22;

/**
 * FlywheelStepper v4 — Mechanical Counter Wheel & Machined 52px Keycaps
 *
 * - ZERO dot-matrix grids and ZERO circular spotlights. Uses 1px Anisotropic Milled-Bevel Glint
 *   + 4 Micro-Etched Vernier Corner Registration Brackets (0.00 at rest).
 * - Center `.wheel-zone` is a vertically draggable & flickable mechanical counter wheel
 *   (`touch-action: none` strictly scoped to `.wheel-zone`):
 *     • Guardrail #2 Strict Tap-vs-Drag Lock: only opens tap-to-type numeric entry if pointer
 *       travel < 6px, duration < 240ms, and 0 wheel detents fired; once |dy| >= 7px it locks
 *       strictly into vertical wheel scrubbing so the keyboard NEVER pops up by mistake.
 *     • Flick release coasts smoothly with exponential inertia (`v *= Math.exp(-6.5 * dt)`),
 *       snapping exact detents and auto-sleeping at 0% idle CPU.
 *     • Subtle velocity-coupled motion blur (<= 1.2px) while spinning fast (0px at rest).
 */
export function FlywheelStepper({
  label,
  displayValue,
  unitLabel,
  numericValueForInput,
  placeholder = '—',
  onStep,
  onDirectInput,
  recoilKey,
  disabled = false,
  subtitle,
  compact = false,
  massFactor = 1.0,
  minValue,
  showKnurledVernier = false,
  horizontalScrub = false,
}: FlywheelStepperProps) {
  const { palette, mode } = useTheme();
  const isDark = mode === 'dark';
  const reduced = prefersReducedMotion();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [flywheelTier, setFlywheelTier] = useState<0 | 1 | 2 | 3>(0);
  const [recoilFlash, setRecoilFlash] = useState(false);
  const [bevelPulse, setBevelPulse] = useState<{ dir: -1 | 1; seq: number } | null>(null);
  const [wheelScrubbing, setWheelScrubbing] = useState(false);
  const [wheelBlurPx, setWheelBlurPx] = useState(0);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;

  const holdTimeoutRef = useRef<number | null>(null);
  const kickTimeoutRef = useRef<number | null>(null);
  const bevelTimeoutRef = useRef<number | null>(null);
  const bevelSeqRef = useRef(0);
  const holdStartedAtRef = useRef<number>(0);
  const holdRepeatedRef = useRef(false);
  const activeDirRef = useRef<number>(0);

  // Vertical mechanical wheel gesture & inertia coasting refs
  const wheelRef = useRef({
    active: false,
    pointerId: null as number | null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    startTime: 0,
    accumulatedDelta: 0,
    dragAxis: 'none' as 'none' | 'x' | 'y',
    velocityY: 0, // px/sec (negative = dragging upward -> increasing value)
    lockedDrag: false,
    detentsFired: 0,
    coastRaf: null as number | null,
    coastLastMs: 0,
    coastCarryPx: 0,
  });

  const recoilYRaw = useMotionValue(0);
  const recoilY = useSpring(recoilYRaw, SPRING.recoil);
  const kickXRaw = useMotionValue(0);
  const kickX = useSpring(kickXRaw, SPRING.press);
  const wheelYRaw = useMotionValue(0);
  const wheelY = useSpring(wheelYRaw, SPRING.press);
  const vernierPhaseRaw = useMotionValue(0);
  const vernierX = useSpring(vernierPhaseRaw, { stiffness: 460, damping: 36, mass: 0.5 });
  const vernierOffsetRef = useRef(0);
  const lastRecoilRef = useRef(recoilKey);

  const nudgeVernierPhase = useCallback(
    (deltaPx: number) => {
      if (!showKnurledVernier || reduced) return;
      vernierOffsetRef.current += deltaPx;
      const wrapped = (((vernierOffsetRef.current % 50) + 50) % 50) - 25;
      vernierPhaseRaw.set(wrapped);
    },
    [reduced, showKnurledVernier, vernierPhaseRaw],
  );

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    return cardSurfacePhysics.register(el, {
      mode: 'card',
      maxTiltDeg: 0,
      zTravelPx: 0,
      scrollSafe: true,
      massFactor,
      driveTransform: false,
    });
  }, [massFactor]);

  useEffect(() => {
    if (recoilKey === undefined || recoilKey === lastRecoilRef.current) return;
    lastRecoilRef.current = recoilKey;
    if (reduced) return;
    recoilYRaw.set(7.5);
    setRecoilFlash(true);
    const id1 = window.setTimeout(() => recoilYRaw.set(0), 82);
    const id2 = window.setTimeout(() => setRecoilFlash(false), 320);
    return () => {
      window.clearTimeout(id1);
      window.clearTimeout(id2);
    };
  }, [recoilKey, recoilYRaw, reduced]);

  const stopWheelCoast = useCallback(() => {
    const w = wheelRef.current;
    if (w.coastRaf !== null) {
      cancelAnimationFrame(w.coastRaf);
      w.coastRaf = null;
    }
    w.coastCarryPx = 0;
    setWheelBlurPx(0);
    wheelYRaw.set(0);
  }, [wheelYRaw]);

  const triggerLateralKick = useCallback(
    (dir: -1 | 1) => {
      if (reduced) return;
      nudgeVernierPhase(dir > 0 ? -10 : 10);
      kickXRaw.set(dir * 5.2);
      if (kickTimeoutRef.current !== null) {
        window.clearTimeout(kickTimeoutRef.current);
      }
      kickTimeoutRef.current = window.setTimeout(() => {
        kickXRaw.set(0);
        kickTimeoutRef.current = null;
      }, 65);

      const seq = ++bevelSeqRef.current;
      setBevelPulse({ dir, seq });
      if (bevelTimeoutRef.current !== null) {
        window.clearTimeout(bevelTimeoutRef.current);
      }
      bevelTimeoutRef.current = window.setTimeout(() => {
        setBevelPulse((cur) => (cur?.seq === seq ? null : cur));
        bevelTimeoutRef.current = null;
      }, 115);
    },
    [kickXRaw, nudgeVernierPhase, reduced],
  );

  const stopFlywheel = useCallback((committedRelease = false) => {
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    const wasActive = activeDirRef.current !== 0;
    const repeated = holdRepeatedRef.current;
    activeDirRef.current = 0;
    holdRepeatedRef.current = false;
    setFlywheelTier(0);

    if (committedRelease && wasActive && !repeated) {
      haptic.releaseClick();
    }
  }, []);

  useEffect(() => {
    const onGlobalInterrupt = () => {
      stopFlywheel(false);
      stopWheelCoast();
      wheelRef.current.active = false;
      setWheelScrubbing(false);
    };
    window.addEventListener('blur', onGlobalInterrupt);
    window.addEventListener('pointercancel', onGlobalInterrupt);
    document.addEventListener('visibilitychange', onGlobalInterrupt);
    return () => {
      window.removeEventListener('blur', onGlobalInterrupt);
      window.removeEventListener('pointercancel', onGlobalInterrupt);
      document.removeEventListener('visibilitychange', onGlobalInterrupt);
      stopFlywheel(false);
      stopWheelCoast();
      if (kickTimeoutRef.current !== null) {
        window.clearTimeout(kickTimeoutRef.current);
        kickTimeoutRef.current = null;
      }
      if (bevelTimeoutRef.current !== null) {
        window.clearTimeout(bevelTimeoutRef.current);
        bevelTimeoutRef.current = null;
      }
    };
  }, [stopFlywheel, stopWheelCoast]);

  const startFlywheel = (dir: -1 | 1) => {
    if (disabled) return;
    stopWheelCoast();
    stopFlywheel(false);
    activeDirRef.current = dir;
    holdRepeatedRef.current = false;
    holdStartedAtRef.current = performance.now();
    setFlywheelTier(1);

    haptic.pressDown(0, massFactor);
    triggerLateralKick(dir);
    onStepRef.current(dir);

    const scheduleNext = (delayMs: number) => {
      holdTimeoutRef.current = window.setTimeout(() => {
        if (activeDirRef.current !== dir) return;
        holdRepeatedRef.current = true;
        const elapsed = performance.now() - holdStartedAtRef.current;
        const tier: 2 | 3 = elapsed >= 1050 ? 3 : 2;
        setFlywheelTier(tier);
        haptic.tick();
        triggerLateralKick(dir);
        onStepRef.current(dir);
        const nextDelay = tier === 3 ? 52 : 115;
        scheduleNext(nextDelay);
      }, delayMs);
    };

    scheduleNext(340);
  };

  const openDirectEdit = () => {
    if (disabled || !onDirectInput) return;
    stopWheelCoast();
    setDraft(
      numericValueForInput != null && Number.isFinite(numericValueForInput)
        ? String(numericValueForInput)
        : '',
    );
    setEditing(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  };

  const commitDirectEdit = () => {
    const normalized = draft.trim().replace(',', '.');
    if (onDirectInput && normalized !== '') {
      const n = Number(normalized);
      if (minValue !== undefined && Number.isFinite(n) && n < minValue) {
        onDirectInput(String(minValue));
      } else {
        onDirectInput(normalized);
      }
    }
    setEditing(false);
  };

  /* ============================================================================
   * VERTICAL MECHANICAL COUNTER WHEEL (.wheel-zone) — Guardrail #2 Lock
   * ========================================================================== */
  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || editing) return;
    stopWheelCoast();
    const now = performance.now();
    wheelRef.current = {
      ...wheelRef.current,
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: now,
      startTime: now,
      accumulatedDelta: 0,
      dragAxis: 'none',
      velocityY: 0,
      lockedDrag: false,
      detentsFired: 0,
    };
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const w = wheelRef.current;
    if (!w.active || w.pointerId !== e.pointerId || disabled) return;

    const totalDx = e.clientX - w.startX;
    const totalDy = e.clientY - w.startY;
    const now = performance.now();
    const dt = Math.max(4, now - w.lastTime);
    const stepDx = e.clientX - w.lastX;
    const stepDy = e.clientY - w.lastY;
    w.lastX = e.clientX;
    w.lastY = e.clientY;
    w.lastTime = now;

    // Guardrail #2: once travel >= 7px, lock strictly into scrubbing so tap-to-type never misfires
    if (!w.lockedDrag) {
      const absX = Math.abs(totalDx);
      const absY = Math.abs(totalDy);
      if (horizontalScrub && absX >= 7 && absX >= absY) {
        w.lockedDrag = true;
        w.dragAxis = 'x';
        setWheelScrubbing(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else if (absY >= 7) {
        w.lockedDrag = true;
        w.dragAxis = 'y';
        setWheelScrubbing(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    }

    if (!w.lockedDrag) return;

    if (w.dragAxis === 'x') {
      // Dragging RIGHT increases value (+1), dragging LEFT decreases (-1)
      w.accumulatedDelta += stepDx;
      nudgeVernierPhase(stepDx * 0.72);

      while (Math.abs(w.accumulatedDelta) >= WHEEL_DETENT_PX) {
        const dir: -1 | 1 = w.accumulatedDelta > 0 ? 1 : -1;
        w.accumulatedDelta -= dir * WHEEL_DETENT_PX;
        w.detentsFired += 1;
        haptic.spinTick();
        onStepRef.current(dir);
      }
      return;
    }

    // Vertical wheel scrub: dragging UP (negative dy) increments (+1)
    const instVel = (stepDy / dt) * 1000;
    w.velocityY = w.velocityY * 0.55 + instVel * 0.45;
    w.accumulatedDelta += stepDy;
    nudgeVernierPhase(stepDy * 0.65);

    if (!reduced) {
      const residual = w.accumulatedDelta % WHEEL_DETENT_PX;
      wheelYRaw.set(Math.max(-6, Math.min(6, residual * 0.32)));
      const blur = Math.min(1.2, Math.max(0, (Math.abs(w.velocityY) - 240) / 1400));
      setWheelBlurPx(blur > 0.12 ? Number(blur.toFixed(2)) : 0);
    }

    while (Math.abs(w.accumulatedDelta) >= WHEEL_DETENT_PX) {
      const dir: -1 | 1 = w.accumulatedDelta < 0 ? 1 : -1;
      w.accumulatedDelta += dir * WHEEL_DETENT_PX;
      w.detentsFired += 1;
      haptic.spinTick();
      onStepRef.current(dir);
    }
  };

  const startWheelCoast = (initialVelocityY: number) => {
    if (reduced) return;
    const w = wheelRef.current;
    let v = Math.max(-2400, Math.min(2400, initialVelocityY));
    w.coastCarryPx = 0;
    w.coastLastMs = performance.now();

    const stepCoast = (now: number) => {
      w.coastRaf = null;
      if (typeof document !== 'undefined' && document.hidden) {
        stopWheelCoast();
        return;
      }
      const dt = Math.min(0.032, Math.max(0.004, (now - w.coastLastMs) / 1000));
      w.coastLastMs = now;

      // Exponential inertia decay (heavier loads carry slightly slower decay)
      const decayRate = 6.5 / Math.max(0.85, Math.min(1.25, 0.9 + massFactor * 0.15));
      v *= Math.exp(-decayRate * dt);
      w.coastCarryPx += v * dt;

      const blur = Math.min(1.2, Math.max(0, (Math.abs(v) - 220) / 1400));
      setWheelBlurPx(blur > 0.12 ? Number(blur.toFixed(2)) : 0);
      wheelYRaw.set(Math.max(-5, Math.min(5, (w.coastCarryPx % WHEEL_DETENT_PX) * 0.24)));

      while (Math.abs(w.coastCarryPx) >= WHEEL_DETENT_PX) {
        const dir: -1 | 1 = w.coastCarryPx < 0 ? 1 : -1;
        w.coastCarryPx += dir * WHEEL_DETENT_PX;
        haptic.spinTick();
        onStepRef.current(dir);
      }

      if (Math.abs(v) < 28) {
        stopWheelCoast();
        return;
      }
      w.coastRaf = requestAnimationFrame(stepCoast);
    };

    w.coastRaf = requestAnimationFrame(stepCoast);
  };

  const handleWheelPointerEnd = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const w = wheelRef.current;
    if (!w.active) return;
    const wasLocked = w.lockedDrag;
    const detents = w.detentsFired;
    const travel = Math.hypot(e.clientX - w.startX, e.clientY - w.startY);
    const duration = performance.now() - w.startTime;
    const releaseVel = w.velocityY;

    w.active = false;
    setWheelScrubbing(false);
    wheelYRaw.set(0);

    if (w.pointerId !== null) {
      try {
        if (e.currentTarget.hasPointerCapture(w.pointerId)) {
          e.currentTarget.releasePointerCapture(w.pointerId);
        }
      } catch {
        // ignore
      }
      w.pointerId = null;
    }

    if (cancelled) {
      setWheelBlurPx(0);
      return;
    }

    // Guardrail #2 Strict Tap-vs-Drag Lock:
    // ONLY open keyboard numeric entry if travel < 6px, duration < 240ms, and 0 detents fired.
    if (!wasLocked && travel < 6 && duration < 240 && detents === 0) {
      setWheelBlurPx(0);
      openDirectEdit();
      return;
    }

    // Flick inertia coasting on rapid vertical release
    if (wasLocked && Math.abs(releaseVel) > 110) {
      startWheelCoast(releaseVel);
    } else {
      setWheelBlurPx(0);
    }
  };

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !cardRef.current) return;
    cardSurfacePhysics.pointerDown(cardRef.current, e.clientX, e.clientY, {
      mode: 'card',
      maxTiltDeg: 0,
      zTravelPx: 0,
      scrollSafe: true,
      massFactor,
      driveTransform: false,
    });
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !cardRef.current) return;
    cardSurfacePhysics.pointerMove(cardRef.current, e.clientX, e.clientY);
  };

  const handleCardPointerEnd = (cancelled: boolean) => {
    if (!cardRef.current) return;
    cardSurfacePhysics.pointerUp(cardRef.current, cancelled);
  };

  const effectiveDisplay = displayValue || placeholder;
  const weightedCharSpan = effectiveDisplay.length + (unitLabel ? unitLabel.length * 0.55 : 0);
  const readoutSizeClass =
    weightedCharSpan >= 6.2
      ? 'text-[23px]'
      : weightedCharSpan >= 5
        ? 'text-[26px]'
        : weightedCharSpan >= 4
          ? 'text-[28px]'
          : 'text-[31px]';

  return (
    <motion.div
      ref={cardRef}
      data-no-stage-swipe="true"
      onPointerDown={handleCardPointerDown}
      onPointerMove={handleCardPointerMove}
      onPointerUp={() => handleCardPointerEnd(false)}
      onPointerCancel={() => handleCardPointerEnd(true)}
      onPointerLeave={() => handleCardPointerEnd(true)}
      style={{
        y: reduced ? 0 : recoilY,
        backgroundColor: palette.surface,
        borderColor: recoilFlash || wheelScrubbing
          ? palette.accentBorder
          : flywheelTier >= 2
            ? palette.hairlineStrong
            : palette.hairline,
        boxShadow: recoilFlash
          ? isDark
            ? 'inset 0 1px 0 rgba(255,255,255,0.16), 0 8px 22px rgba(0,0,0,0.42)'
            : '0 4px 16px rgba(20,21,24,0.1)'
          : isDark
            ? 'inset 0 1px 0 rgba(255,255,255,0.07), 0 6px 18px rgba(0,0,0,0.34)'
            : '0 3px 14px rgba(20,21,24,0.05)',
      }}
      role="spinbutton"
      aria-label={label}
      aria-valuenow={numericValueForInput ?? undefined}
      aria-valuetext={`${displayValue || placeholder}${unitLabel ? ` ${unitLabel}` : ''}`}
      className={`relative overflow-hidden rounded-[20px] border transition-colors duration-200 flex flex-col justify-between ${
        compact ? 'p-3 gap-2' : 'p-3.5 gap-2'
      }`}
    >
      {/* 1px Anisotropic Milled-Bevel Perimeter Glint (z-2, strictly 0.00 at rest) */}
      {!reduced && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[2] rounded-[inherit]"
          style={{
            padding: '1px',
            opacity: 'var(--surf-int, 0)',
            background: isDark
              ? 'linear-gradient(var(--bevel-deg, 135deg), transparent 14%, rgba(243,241,234,0.34) 48%, transparent 82%)'
              : 'linear-gradient(var(--bevel-deg, 135deg), transparent 14%, rgba(20,21,24,0.22) 48%, transparent 82%)',
            WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            WebkitMaskComposite: 'xor',
            mask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            maskComposite: 'exclude',
          }}
        />
      )}

      {/* Header Row (Calm steady subtitle — zero flickering corner dots) */}
      <div className="relative z-[1] flex items-center justify-between gap-1.5">
        <span
          className="text-[11px] font-semibold tracking-tight"
          style={{ color: palette.inkSecondary }}
        >
          {label}
        </span>

        {subtitle && (
          <span
            className="font-mono-num text-[10.5px] whitespace-nowrap"
            style={{ color: palette.inkTertiary }}
          >
            {subtitle}
          </span>
        )}
      </div>

      {/* Center Vertically Draggable & Flickable Mechanical Counter Wheel (.wheel-zone) */}
      <div
        data-no-stage-swipe="true"
        onPointerDown={handleWheelPointerDown}
        onPointerMove={handleWheelPointerMove}
        onPointerUp={(e) => handleWheelPointerEnd(e, false)}
        onPointerCancel={(e) => handleWheelPointerEnd(e, true)}
        className="wheel-zone relative z-[1] flex items-center justify-center min-h-[44px] touch-none select-none rounded-[12px] cursor-ns-resize"
        style={{
          backgroundColor: wheelScrubbing ? palette.well : 'transparent',
          transition: 'background-color 140ms ease',
        }}
      >
        {/* Subtle Vernier Side Dial Ticks — hidden when value is empty ("—") */}
        {!editing && Boolean(displayValue) && displayValue !== '—' && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-1.5 inset-y-2 flex flex-col justify-between items-start opacity-35"
            >
              <span className="w-[4px] h-[1px]" style={{ backgroundColor: palette.inkTertiary }} />
              <span className="w-[7px] h-[1px]" style={{ backgroundColor: palette.inkSecondary }} />
              <span className="w-[4px] h-[1px]" style={{ backgroundColor: palette.inkTertiary }} />
            </span>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1.5 inset-y-2 flex flex-col justify-between items-end opacity-35"
            >
              <span className="w-[4px] h-[1px]" style={{ backgroundColor: palette.inkTertiary }} />
              <span className="w-[7px] h-[1px]" style={{ backgroundColor: palette.inkSecondary }} />
              <span className="w-[4px] h-[1px]" style={{ backgroundColor: palette.inkTertiary }} />
            </span>
          </>
        )}

        {editing ? (
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDirectEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitDirectEdit();
              if (e.key === 'Escape') setEditing(false);
            }}
            aria-label={`Edit ${label}`}
            className="font-mono-num w-full text-center text-[25px] font-bold bg-transparent outline-none rounded-[12px] py-1 px-2 border"
            style={{
              color: palette.inkPrimary,
              backgroundColor: palette.well,
              borderColor: palette.accentBorder,
            }}
          />
        ) : (
          <motion.div
            role="button"
            tabIndex={disabled || !onDirectInput ? -1 : 0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openDirectEdit();
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                haptic.tick();
                onStep(1);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                haptic.tick();
                onStep(-1);
              }
            }}
            style={{
              x: reduced ? 0 : kickX,
              y: reduced ? 0 : wheelY,
              color: palette.inkPrimary,
              filter: wheelBlurPx > 0 ? `blur(${wheelBlurPx}px)` : undefined,
            }}
            className="inline-flex flex-col items-center justify-center min-h-[48px] max-w-full px-4 py-0.5 rounded-[12px]"
            aria-label={`${label}: ${displayValue || placeholder}${unitLabel ? ` ${unitLabel}` : ''}. Slide vertically to spin or tap to type exact number.`}
          >
            {displayValue && displayValue !== '—' ? (
              <OdometerNumber
                value={displayValue}
                suffix={unitLabel}
                className={`${readoutSizeClass} font-bold tracking-tight whitespace-nowrap`}
              />
            ) : (
              <span
                className={`font-mono-num ${readoutSizeClass} font-bold whitespace-nowrap`}
                style={{ color: palette.inkMuted }}
              >
                {placeholder}
                {unitLabel && (
                  <span className="ml-1 text-[13px] font-normal opacity-65">{unitLabel}</span>
                )}
              </span>
            )}

            {/* Machined Knurled Vernier Scrub Strip (pure GPU translateX, 1:1 with mobile ActiveWorkoutScreen) */}
            {showKnurledVernier && (
              <div
                aria-hidden="true"
                className="pointer-events-none relative w-[112px] h-[11px] mt-1 overflow-hidden flex items-center justify-center"
              >
                <motion.div
                  style={{ x: reduced ? 0 : vernierX }}
                  className="flex items-end gap-[9px]"
                >
                  {Array.from({ length: 25 }, (_, i) => {
                    const isMajor = i % 5 === 0;
                    return (
                      <span
                        key={i}
                        className="block w-[1px] shrink-0 rounded-full"
                        style={{
                          height: isMajor ? '8px' : '4px',
                          backgroundColor: isMajor ? palette.inkTertiary : palette.hairlineStrong,
                          opacity: isMajor ? 0.58 : 0.38,
                        }}
                      />
                    );
                  })}
                </motion.div>
                <span
                  className="absolute left-1/2 -translate-x-1/2 bottom-0 w-[2px] h-[10px] rounded-full"
                  style={{ backgroundColor: palette.copper }}
                />
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* Machined 52px Thumb Flywheel Keycaps (True Z-Travel + Anisotropic Bevel + Load-Weighted Audio) */}
      <div className="relative z-[1] grid grid-cols-2 gap-2">
        <TactilePress
          disabled={disabled}
          surfaceVariant="keycap"
          zTravelPx={1.9}
          pressScale={0.974}
          massFactor={massFactor}
          showSpecularRim
          switchAudio={false}
          scrollSafe={false}
          aria-label={`Decrease ${label}`}
          onPointerDown={(e) => {
            e.preventDefault();
            startFlywheel(-1);
          }}
          onPointerUp={() => stopFlywheel(true)}
          onPointerCancel={() => stopFlywheel(false)}
          onPointerLeave={() => stopFlywheel(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              haptic.pressDown(0, massFactor);
              haptic.releaseClick();
              triggerLateralKick(-1);
              onStep(-1);
            }
          }}
          className="relative overflow-hidden h-[46px] rounded-[12px] border flex items-center justify-center touch-none"
          style={{
            backgroundColor: palette.surfaceElevated,
            borderColor: palette.hairlineStrong,
            color: palette.inkPrimary,
            boxShadow: isDark
              ? 'inset 0 1px 0 rgba(255,255,255,0.085), 0 3px 8px rgba(0,0,0,0.36), 0 1px 2px rgba(0,0,0,0.3)'
              : 'inset 0 1px 0 rgba(255,255,255,0.9), 0 2px 6px rgba(20,21,24,0.07), 0 1px 2px rgba(20,21,24,0.05)',
          }}
        >
          {bevelPulse?.dir === -1 && !reduced && (
            <motion.span
              key={`minus-bevel-${bevelPulse.seq}`}
              aria-hidden="true"
              initial={{ opacity: 0.9 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.11, ease: 'easeOut' }}
              className="pointer-events-none absolute inset-0 rounded-[inherit]"
              style={{
                background: isDark
                  ? 'linear-gradient(155deg, rgba(243,241,234,0.22) 0%, rgba(243,241,234,0.04) 48%, transparent 72%)'
                  : 'linear-gradient(155deg, rgba(20,21,24,0.12) 0%, rgba(20,21,24,0.03) 48%, transparent 72%)',
                boxShadow: isDark
                  ? 'inset 0 1px 0 rgba(243,241,234,0.36)'
                  : 'inset 0 1px 0 rgba(20,21,24,0.2)',
              }}
            />
          )}
          <Minus className="relative z-10 w-[19px] h-[19px]" strokeWidth={2.2} />
        </TactilePress>

        <TactilePress
          disabled={disabled}
          surfaceVariant="keycap"
          zTravelPx={1.9}
          pressScale={0.974}
          massFactor={massFactor}
          showSpecularRim
          switchAudio={false}
          scrollSafe={false}
          aria-label={`Increase ${label}`}
          onPointerDown={(e) => {
            e.preventDefault();
            startFlywheel(1);
          }}
          onPointerUp={() => stopFlywheel(true)}
          onPointerCancel={() => stopFlywheel(false)}
          onPointerLeave={() => stopFlywheel(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              haptic.pressDown(0, massFactor);
              haptic.releaseClick();
              triggerLateralKick(1);
              onStep(1);
            }
          }}
          className="relative overflow-hidden h-[46px] rounded-[12px] border flex items-center justify-center touch-none"
          style={{
            backgroundColor: palette.surfaceElevated,
            borderColor: palette.hairlineStrong,
            color: palette.inkPrimary,
            boxShadow: isDark
              ? 'inset 0 1px 0 rgba(255,255,255,0.085), 0 3px 8px rgba(0,0,0,0.36), 0 1px 2px rgba(0,0,0,0.3)'
              : 'inset 0 1px 0 rgba(255,255,255,0.9), 0 2px 6px rgba(20,21,24,0.07), 0 1px 2px rgba(20,21,24,0.05)',
          }}
        >
          {bevelPulse?.dir === 1 && !reduced && (
            <motion.span
              key={`plus-bevel-${bevelPulse.seq}`}
              aria-hidden="true"
              initial={{ opacity: 0.9 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.11, ease: 'easeOut' }}
              className="pointer-events-none absolute inset-0 rounded-[inherit]"
              style={{
                background: isDark
                  ? 'linear-gradient(155deg, rgba(243,241,234,0.22) 0%, rgba(243,241,234,0.04) 48%, transparent 72%)'
                  : 'linear-gradient(155deg, rgba(20,21,24,0.12) 0%, rgba(20,21,24,0.03) 48%, transparent 72%)',
                boxShadow: isDark
                  ? 'inset 0 1px 0 rgba(243,241,234,0.36)'
                  : 'inset 0 1px 0 rgba(20,21,24,0.2)',
              }}
            />
          )}
          <Plus className="relative z-10 w-[19px] h-[19px]" strokeWidth={2.2} />
        </TactilePress>
      </div>
    </motion.div>
  );
}
