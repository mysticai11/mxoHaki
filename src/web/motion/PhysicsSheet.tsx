import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react';
import { X } from 'lucide-react';
import { useTheme } from '../../theme';
import { prefersReducedMotion, rubberBand } from './engine';
import { haptic } from './haptics';
import { TactilePress } from './TactilePress';
import { DEPTH, DUR, SPRING } from './tokens';

interface SheetRecessionContextValue {
  readonly openCount: number;
  readonly registerOpen: () => () => void;
}

const SheetRecessionContext = createContext<SheetRecessionContextValue>({
  openCount: 0,
  registerOpen: () => () => undefined,
});

export function SheetRecessionProvider({ children }: { children: React.ReactNode }) {
  const [openCount, setOpenCount] = useState(0);

  const registerOpen = useCallback(() => {
    setOpenCount((c) => c + 1);
    return () => {
      setOpenCount((c) => Math.max(0, c - 1));
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (openCount > 0) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
    return undefined;
  }, [openCount]);

  const value = useMemo(() => ({ openCount, registerOpen }), [openCount, registerOpen]);

  return (
    <SheetRecessionContext.Provider value={value}>
      {children}
    </SheetRecessionContext.Provider>
  );
}

export function useSheetRecessionCount(): number {
  return useContext(SheetRecessionContext).openCount;
}

export interface PhysicsSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly subtitle?: string;
  readonly headerAction?: React.ReactNode;
  readonly footer?: React.ReactNode;
  readonly maxHeightClass?: string;
  readonly children: React.ReactNode;
}

/**
 * PhysicsSheet v2 — Native mobile bottom sheet (`max-w-[430px]`, `z-[9998]`).
 * - Triggers root mobile viewport Z-recession while open.
 * - Active grab handle widens & highlights during drag.
 * - Velocity-projected dismiss + upward hyperbolic rubber-band resistance.
 */
export function PhysicsSheet({
  open,
  onClose,
  title,
  subtitle,
  headerAction,
  footer,
  maxHeightClass = 'max-h-[86dvh]',
  children,
}: PhysicsSheetProps) {
  const { palette, mode } = useTheme();
  const { registerOpen } = useContext(SheetRecessionContext);
  const reduced = prefersReducedMotion();

  const dragYRaw = useMotionValue(0);
  const dragY = useSpring(dragYRaw, SPRING.settle);
  const [isDragging, setIsDragging] = useState(false);

  const draggingRef = useRef(false);
  const startYRef = useRef(0);
  const startOffsetYRef = useRef(0);
  const lastYRef = useRef(0);
  const lastTimeRef = useRef(0);
  const velocityYRef = useRef(0);
  const crossedThresholdRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const unregister = registerOpen();
    dragYRaw.set(0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const onGlobalCancel = () => {
      if (draggingRef.current) {
        draggingRef.current = false;
        setIsDragging(false);
        dragYRaw.set(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onGlobalCancel);
    window.addEventListener('pointercancel', onGlobalCancel);
    document.addEventListener('visibilitychange', onGlobalCancel);

    return () => {
      unregister();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onGlobalCancel);
      window.removeEventListener('pointercancel', onGlobalCancel);
      document.removeEventListener('visibilitychange', onGlobalCancel);
    };
  }, [open, registerOpen, onClose, dragYRaw]);

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    setIsDragging(true);
    const liveY = dragY.get();
    startOffsetYRef.current = Number.isFinite(liveY) ? liveY : 0;
    dragYRaw.set(startOffsetYRef.current);
    startYRef.current = e.clientY;
    lastYRef.current = e.clientY;
    lastTimeRef.current = performance.now();
    velocityYRef.current = 0;
    crossedThresholdRef.current = startOffsetYRef.current > 105;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const now = performance.now();
    const dt = Math.max(4, now - lastTimeRef.current);
    velocityYRef.current = ((e.clientY - lastYRef.current) / dt) * 1000;
    lastYRef.current = e.clientY;
    lastTimeRef.current = now;

    const dy = startOffsetYRef.current + (e.clientY - startYRef.current);
    if (dy < 0) {
      dragYRaw.set(rubberBand(dy, 52, 0.45));
    } else {
      dragYRaw.set(dy);
      if (dy > 105 && !crossedThresholdRef.current) {
        crossedThresholdRef.current = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(6);
        }
      } else if (dy <= 105 && crossedThresholdRef.current) {
        crossedThresholdRef.current = false;
      }
    }
  };

  const handleDragPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const dy = startOffsetYRef.current + (e.clientY - startYRef.current);
    const projected = dy + velocityYRef.current * 0.14;
    if (projected > 110 || velocityYRef.current > 620) {
      onClose();
    } else {
      dragYRaw.set(0);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ pointerEvents: 'auto' }}
          animate={{ pointerEvents: 'auto' }}
          exit={{ pointerEvents: 'none' }}
          className="fixed inset-0 z-[9998] flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          {/* Scrim */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : DUR.sheetScrim / 1000 }}
            onClick={() => {
              onClose();
            }}
            className="fixed inset-0"
            style={{
              backgroundColor:
                mode === 'dark'
                  ? `rgba(0, 0, 0, ${Math.min(0.78, DEPTH.sheetScrimOpacityDark + 0.08)})`
                  : `rgba(20, 21, 24, ${Math.min(0.52, DEPTH.sheetScrimOpacityLight + 0.08)})`,
            }}
          />

          {/* Mobile-Native Sheet Surface */}
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={reduced ? { duration: 0.01 } : SPRING.settle}
            style={{
              y: reduced ? 0 : dragY,
              backgroundColor: palette.surfaceElevated,
              borderColor: palette.hairlineStrong,
              boxShadow:
                mode === 'dark'
                  ? 'inset 0 1px 0 rgba(255,255,255,0.09), 0 -18px 50px rgba(0,0,0,0.68)'
                  : '0 -12px 38px rgba(20,21,24,0.18)',
            }}
            className={`relative z-10 w-full max-w-[430px] ${maxHeightClass} rounded-t-[26px] border-t border-x flex flex-col overflow-hidden`}
          >
            {/* Dedicated Non-Overlapping SheetHeader */}
            <div
              onPointerDown={handleDragPointerDown}
              onPointerMove={handleDragPointerMove}
              onPointerUp={handleDragPointerEnd}
              onPointerCancel={handleDragPointerEnd}
              className="shrink-0 touch-none select-none cursor-grab active:cursor-grabbing px-5 pb-3.5 border-b"
              style={{
                paddingTop: '10px',
                borderColor: palette.hairline,
              }}
            >
              {/* Morphing Grab Handle */}
              <div className="flex justify-center mb-[12px]">
                <motion.div
                  animate={{
                    width: isDragging ? 52 : 38,
                    backgroundColor: isDragging ? palette.sage : palette.hairlineStrong,
                  }}
                  transition={SPRING.pop}
                  className="h-[4px] rounded-full"
                />
              </div>

              {/* Title + Action + 44px Close Hit Target */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2
                    className="font-display text-[20px] font-medium leading-tight tracking-tight"
                    style={{ color: palette.inkPrimary }}
                  >
                    {title}
                  </h2>
                  {subtitle && (
                    <p
                      className="text-[12.5px] mt-0.5 leading-snug"
                      style={{ color: palette.inkTertiary }}
                    >
                      {subtitle}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {headerAction}
                  <TactilePress
                    hapticFeedback="tick"
                    zTravelPx={1.2}
                    pressScale={0.96}
                    onPress={onClose}
                    aria-label="Close"
                    className="w-[44px] h-[44px] -mr-2 rounded-full flex items-center justify-center"
                    style={{ color: palette.inkSecondary }}
                  >
                    <span
                      className="w-[34px] h-[34px] rounded-full flex items-center justify-center border"
                      style={{
                        backgroundColor: palette.well,
                        borderColor: palette.hairline,
                      }}
                    >
                      <X className="w-4 h-4" strokeWidth={2} />
                    </span>
                  </TactilePress>
                </div>
              </div>
            </div>

            {/* Scrollable Body */}
            <div
              className="flex-1 overflow-y-auto overscroll-contain px-5 pt-4"
              style={{
                paddingBottom: footer ? '16px' : 'max(24px, env(safe-area-inset-bottom))',
              }}
            >
              {children}
            </div>

            {/* Optional Sticky Footer */}
            {footer && (
              <div
                className="shrink-0 px-5 pt-3 border-t"
                style={{
                  paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
                  borderColor: palette.hairline,
                  backgroundColor: palette.surfaceElevated,
                }}
              >
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
