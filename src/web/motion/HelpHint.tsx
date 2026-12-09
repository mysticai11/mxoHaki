import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HelpCircle, X } from 'lucide-react';
import { useTheme } from '../../theme';
import { prefersReducedMotion } from './engine';
import { haptic } from './haptics';
import { SPRING } from './tokens';

export interface HelpHintProps {
  readonly label: string;
  readonly text: string;
  readonly align?: 'left' | 'right';
}

/**
 * HelpHint — Friendly 1-tap inline "?" popover explaining fitness concepts in plain English.
 * Never clutters the screen until tapped; dismisses cleanly on outside tap or Escape.
 */
export function HelpHint({ label, text, align = 'left' }: HelpHintProps) {
  const { palette, mode } = useTheme();
  const reduced = prefersReducedMotion();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <span ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          haptic.tick();
          setOpen((v) => !v);
        }}
        aria-label={`Explain ${label}`}
        aria-expanded={open}
        className="min-w-[40px] min-h-[40px] -mx-2 -my-2 rounded-full flex items-center justify-center cursor-pointer transition-colors"
      >
        <span
          className="w-[24px] h-[24px] rounded-full flex items-center justify-center transition-colors"
          style={{
            color: open ? palette.sage : palette.inkMuted,
            backgroundColor: open ? palette.sageSoft : 'transparent',
          }}
        >
          <HelpCircle className="w-3.5 h-3.5" strokeWidth={2} />
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="tooltip"
            initial={reduced ? false : { opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 4, scale: 0.97 }}
            transition={SPRING.callout}
            className={`absolute top-full mt-2 z-50 w-[236px] max-w-[calc(100vw-40px)] rounded-[14px] border p-3 text-left ${
              align === 'right' ? 'right-0' : 'left-0'
            }`}
            style={{
              backgroundColor: palette.surfaceElevated,
              borderColor: palette.hairlineStrong,
              boxShadow:
                mode === 'dark'
                  ? '0 14px 32px rgba(0,0,0,0.65)'
                  : '0 10px 28px rgba(20,21,24,0.16)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-[12px] font-semibold leading-snug" style={{ color: palette.inkPrimary }}>
                {label}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                }}
                aria-label="Close tip"
                className="w-7 h-7 -mr-1.5 -mt-1.5 rounded-full flex items-center justify-center cursor-pointer"
                style={{ color: palette.inkMuted }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[12px] leading-relaxed mt-1" style={{ color: palette.inkSecondary }}>
              {text}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}
