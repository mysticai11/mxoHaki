import React, { useEffect, useRef } from 'react';
import { animate, motion, useMotionValue } from 'motion/react';
import { prefersReducedMotion } from './engine';
import { SPRING } from './tokens';

export interface OdometerNumberProps {
  /** Formatted string or number (e.g. "225", "72.0", "1/6", "80"). */
  readonly value: string | number;
  readonly suffix?: string;
  readonly className?: string;
  readonly style?: React.CSSProperties;
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const DigitReel = React.memo(function DigitReel({
  digit,
  reduced,
}: {
  readonly digit: number;
  readonly reduced: boolean;
}) {
  const prevDigitRef = useRef<number>(digit);
  const scaleY = useMotionValue(1);
  const scaleX = useMotionValue(1);

  useEffect(() => {
    if (digit === prevDigitRef.current) return;
    prevDigitRef.current = digit;
    if (reduced) {
      scaleY.set(1);
      scaleX.set(1);
      return;
    }
    // Directional vertical Sakuga smear-snap on detent change (matches mobile DigitDrum)
    animate(scaleY, [1, 1.16, 0.96, 1], {
      duration: 0.2,
      times: [0, 0.35, 0.72, 1],
      ease: [0.22, 1, 0.36, 1],
    });
    animate(scaleX, [1, 0.935, 1.02, 1], {
      duration: 0.2,
      times: [0, 0.35, 0.72, 1],
      ease: [0.22, 1, 0.36, 1],
    });
  }, [digit, reduced, scaleX, scaleY]);

  return (
    <span
      className="relative inline-block overflow-hidden align-top"
      style={{ height: '1.16em', lineHeight: '1.16em', width: '0.6em', verticalAlign: 'top' }}
    >
      <motion.span
        aria-hidden="true"
        className="flex flex-col items-center"
        style={{
          willChange: 'transform',
          scaleY: reduced ? 1 : scaleY,
          scaleX: reduced ? 1 : scaleX,
          transformOrigin: 'center center',
        }}
        initial={false}
        animate={{ y: `${-digit * 1.16}em` }}
        transition={reduced ? { duration: 0 } : SPRING.drum}
      >
        {DIGITS.map((d) => (
          <span
            key={d}
            className="flex items-center justify-center shrink-0"
            style={{ height: '1.16em', lineHeight: '1.16em' }}
          >
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
});

/**
 * OdometerNumber — Per-digit vertical Sakuga smear-snap spring drum (`SPRING.drum`) with tabular-nums.
 * Numbers roll vertically with brief vertical smear compression like a precision mechanical dial.
 */
export function OdometerNumber({ value, suffix, className = '', style }: OdometerNumberProps) {
  const reduced = prefersReducedMotion();
  const str = String(value);

  return (
    <span
      className={`font-mono-num inline-flex items-baseline ${className}`}
      style={{ lineHeight: '1.15em', ...style }}
      aria-label={suffix ? `${str}${suffix}` : str}
    >
      <span className="sr-only">{suffix ? `${str}${suffix}` : str}</span>
      {Array.from(str).map((ch, idx) => {
        const isDigit = ch >= '0' && ch <= '9';
        // Key digits from the right so inserting a leading digit (9 -> 10) keeps lower places steady
        const keyFromRight = `pos-${str.length - idx}-${isDigit ? 'd' : ch}`;
        if (isDigit) {
          return <DigitReel key={keyFromRight} digit={Number(ch)} reduced={reduced} />;
        }
        return (
          <span
            key={keyFromRight}
            aria-hidden="true"
            className="inline-block"
            style={{ lineHeight: '1.15em' }}
          >
            {ch}
          </span>
        );
      })}
      {suffix && (
        <span aria-hidden="true" className="ml-1 text-[0.48em] font-normal opacity-65 whitespace-nowrap shrink-0">
          {suffix}
        </span>
      )}
    </span>
  );
}
