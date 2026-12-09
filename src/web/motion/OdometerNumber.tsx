import React from 'react';
import { motion } from 'motion/react';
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

function DigitReel({ digit, reduced }: { digit: number; reduced: boolean }) {
  return (
    <span
      className="relative inline-block overflow-hidden align-top"
      style={{ height: '1.16em', lineHeight: '1.16em', width: '0.6em', verticalAlign: 'top' }}
    >
      <motion.span
        aria-hidden="true"
        className="flex flex-col items-center"
        style={{ willChange: 'transform' }}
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
}

/**
 * OdometerNumber — Per-digit vertical spring drum (`SPRING.drum`) with tabular-nums.
 * Numbers roll vertically like a precision mechanical dial without horizontal layout jitter.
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
