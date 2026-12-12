import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import { Trash2 } from 'lucide-react';
import { useTheme } from '../../theme';
import { prefersReducedMotion, rubberBand } from './engine';
import { haptic } from './haptics';
import { SPRING } from './tokens';

const ACTION_WIDTH = 82;
const SNAP_THRESHOLD = 46;

type CloseListener = (openedId: string | null) => void;
const openRowListeners = new Set<CloseListener>();
let activeOpenId: string | null = null;
let scrollListenerAttached = false;

function broadcastOpenRow(id: string | null) {
  activeOpenId = id;
  openRowListeners.forEach((fn) => fn(id));
}

function ensureGlobalScrollClose() {
  if (scrollListenerAttached || typeof window === 'undefined') return;
  scrollListenerAttached = true;
  window.addEventListener(
    'scroll',
    () => {
      if (activeOpenId !== null) {
        broadcastOpenRow(null);
      }
    },
    { passive: true, capture: true },
  );
}

export interface SwipeableRowProps {
  readonly onDelete: () => void;
  readonly deleteLabel?: string;
  readonly disabled?: boolean;
  readonly borderRadius?: number;
  readonly children: React.ReactNode;
}

/**
 * SwipeableRow — Guardrail #3 Scroll-Safe Touch Swipe-to-Delete Primitive
 *
 * - Enforces strict horizontal deadzone (`|dx| > 10 && |dx| > |dy| * 1.6`) so vertical
 *   scrolling ALWAYS wins without accidental crimson trays opening.
 * - Uses `touch-pan-y` on the row body.
 * - Automatically closes any previously opened row when another row opens or when scrolling.
 * - Muted crimson reveal button meets >= 48x48 touch target standard.
 */
export function SwipeableRow({
  onDelete,
  deleteLabel = 'Remove',
  disabled = false,
  borderRadius = 14,
  children,
}: SwipeableRowProps) {
  const { palette } = useTheme();
  const reduced = prefersReducedMotion();
  const rowId = useId();
  const [isOpen, setIsOpen] = useState(false);

  const xRaw = useMotionValue(0);
  const x = useSpring(xRaw, SPRING.settle);
  const trayOpacity = useTransform(x, [-36, -12, 0], [1, 0, 0]);
  const suppressNextClickRef = useRef(false);

  const dragRef = useRef<{
    active: boolean;
    axis: 'none' | 'horizontal' | 'vertical';
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    startOffset: number;
    crossedThreshold: boolean;
  }>({
    active: false,
    axis: 'none',
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    startOffset: 0,
    crossedThreshold: false,
  });

  useEffect(() => {
    ensureGlobalScrollClose();
    const listener: CloseListener = (openedId) => {
      if (openedId !== rowId) {
        setIsOpen(false);
        xRaw.set(0);
      }
    };
    const onGlobalCancel = () => {
      if (dragRef.current.active) {
        dragRef.current.active = false;
        dragRef.current.pointerId = null;
        xRaw.set(isOpen ? -ACTION_WIDTH : 0);
      }
    };
    window.addEventListener('blur', onGlobalCancel);
    window.addEventListener('pointercancel', onGlobalCancel);
    document.addEventListener('visibilitychange', onGlobalCancel);
    openRowListeners.add(listener);
    return () => {
      window.removeEventListener('blur', onGlobalCancel);
      window.removeEventListener('pointercancel', onGlobalCancel);
      document.removeEventListener('visibilitychange', onGlobalCancel);
      openRowListeners.delete(listener);
      if (activeOpenId === rowId) {
        activeOpenId = null;
      }
    };
  }, [rowId, xRaw, isOpen]);

  const closeRow = () => {
    setIsOpen(false);
    xRaw.set(0);
    if (activeOpenId === rowId) {
      broadcastOpenRow(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    // Do not intercept drags starting inside explicit drag handles
    if ((e.target as HTMLElement | null)?.closest('[data-drag-handle="true"]')) {
      return;
    }
    const liveX = x.get();
    const startOffset = Number.isFinite(liveX) ? liveX : isOpen ? -ACTION_WIDTH : 0;
    xRaw.set(startOffset);
    dragRef.current = {
      active: true,
      axis: 'none',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      velocityX: 0,
      startOffset,
      crossedThreshold: startOffset <= -SNAP_THRESHOLD,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;

    if (st.axis === 'none') {
      if (Math.abs(dy) > 9 && Math.abs(dy) >= Math.abs(dx) * 0.75) {
        st.axis = 'vertical';
        st.active = false;
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        if (!isOpen && st.startOffset >= -2 && dx > 0) {
          st.axis = 'vertical';
          st.active = false;
          return;
        }
        st.axis = 'horizontal';
        if (activeOpenId && activeOpenId !== rowId) {
          broadcastOpenRow(null);
        }
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else {
        return;
      }
    }

    if (st.axis !== 'horizontal') return;
    const now = performance.now();
    const dt = Math.max(4, now - st.lastTime);
    st.velocityX = ((e.clientX - st.lastX) / dt) * 1000;
    st.lastX = e.clientX;
    st.lastTime = now;

    const raw = st.startOffset + dx;
    let clamped = raw;
    if (raw > 0) {
      clamped = rubberBand(raw, 18);
    } else if (raw < -ACTION_WIDTH) {
      clamped = -ACTION_WIDTH + rubberBand(raw + ACTION_WIDTH, 34);
    }
    xRaw.set(clamped);

    const past = clamped <= -SNAP_THRESHOLD;
    if (past !== st.crossedThreshold) {
      st.crossedThreshold = past;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(4);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st.active) return;
    const wasHorizontal = st.axis === 'horizontal';
    const vx = st.velocityX;
    st.active = false;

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

    if (!wasHorizontal) return;
    suppressNextClickRef.current = true;
    window.setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 80);
    const currentX = xRaw.get();
    const projectedX = currentX + vx * 0.1;
    if (projectedX <= -SNAP_THRESHOLD || vx < -480) {
      setIsOpen(true);
      xRaw.set(-ACTION_WIDTH);
      broadcastOpenRow(rowId);
    } else {
      closeRow();
    }
  };

  return (
    <div
      className="relative overflow-hidden"
      style={{ borderRadius: `${borderRadius}px` }}
    >
      {/* Revealed Crimson Action Tray — strictly hidden (opacity: 0, pointer-events: none) until swiped past -12px */}
      <motion.div
        aria-hidden={!isOpen}
        className="absolute inset-y-0 right-0 flex items-center justify-end"
        style={{
          width: `${ACTION_WIDTH + 14}px`,
          backgroundColor: palette.dangerSoft,
          borderRadius: `${borderRadius}px`,
          opacity: reduced ? (isOpen ? 1 : 0) : trayOpacity,
          pointerEvents: isOpen ? 'auto' : 'none',
        }}
      >
        <button
          type="button"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => {
            haptic.medium();
            closeRow();
            onDelete();
          }}
          aria-label={deleteLabel}
          className="h-full min-w-[78px] px-3 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
          style={{ color: palette.danger }}
        >
          <Trash2 className="w-4 h-4" strokeWidth={2} />
          <span className="text-[10.5px] font-semibold leading-none">{deleteLabel}</span>
        </button>
      </motion.div>

      {/* Foreground Draggable Row Content */}
      <motion.div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClickCapture={(e) => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (isOpen) {
            e.preventDefault();
            e.stopPropagation();
            closeRow();
          }
        }}
        style={{
          x: reduced ? (isOpen ? -ACTION_WIDTH : 0) : x,
          borderRadius: `${borderRadius}px`,
        }}
        className="relative z-10 touch-pan-y"
      >
        {children}
      </motion.div>
    </div>
  );
}
