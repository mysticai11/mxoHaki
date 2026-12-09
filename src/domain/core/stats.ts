/** Tiny, dependency-free statistics helpers (pure). */

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function mean(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

export function stdDev(xs: readonly number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) * (x - m);
  return Math.sqrt(s / (xs.length - 1));
}

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export interface LinearFit {
  readonly n: number;
  readonly slope: number;
  readonly intercept: number;
  /** Standard error of the slope (0 when n < 3). */
  readonly slopeStdErr: number;
  readonly residualStd: number;
  readonly r2: number;
}

/** Ordinary least squares on (x, y) points. */
export function linearFit(points: readonly { readonly x: number; readonly y: number }[]): LinearFit {
  const n = points.length;
  if (n < 2) {
    return { n, slope: 0, intercept: n === 1 ? points[0]!.y : 0, slopeStdErr: 0, residualStd: 0, r2: 0 };
  }
  const mx = mean(points.map((p) => p.x));
  const my = mean(points.map((p) => p.y));
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    sxx += (p.x - mx) * (p.x - mx);
    sxy += (p.x - mx) * (p.y - my);
    syy += (p.y - my) * (p.y - my);
  }
  if (sxx === 0) return { n, slope: 0, intercept: my, slopeStdErr: 0, residualStd: 0, r2: 0 };
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let sse = 0;
  for (const p of points) {
    const e = p.y - (intercept + slope * p.x);
    sse += e * e;
  }
  const dof = Math.max(1, n - 2);
  const residualStd = Math.sqrt(sse / dof);
  const slopeStdErr = n >= 3 ? residualStd / Math.sqrt(sxx) : 0;
  const r2 = syy === 0 ? 0 : 1 - sse / syy;
  return { n, slope, intercept, slopeStdErr, residualStd, r2 };
}
