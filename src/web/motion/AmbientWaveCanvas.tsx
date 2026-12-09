import { useEffect, useRef } from 'react';
import { useTheme } from '../../theme';
import {
  fieldState,
  IMPULSE,
  impulseRing,
  prefersReducedMotion,
  RING_SLOTS,
  RING_STRIDE,
  subscribeWaveWake,
  wakeWaveCanvas,
} from './engine';

// Calmed architectural silk-wave physics (~40% slower, <= 8px displacement, whisper contrast)
const SPACING = 62;
const NODES = 22;
const STIFFNESS = 420;
const TENSION = 14;
const DAMPING = 5.4;
const MAX_DISP = 8;
const ENERGY_EPSILON = 0.03;
const SUBSTEP_DT = 1 / 120;

interface WaveRing {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  speed: number;
  power: number;
  mode: number;
}

/**
 * Layer 0 — Calmed Architectural Acoustic Strings Canvas
 *
 * - 100% still and asleep at 0% CPU/GPU when settled.
 * - Whisper-quiet calibrated alpha in both themes so matte cards remain effortless to scan:
 *     • Dark Carbon: 0.032 rest → up to 0.11 brushed ivory peak.
 *     • Daylight Paper: 0.048 rest → up to 0.13 graphite ink peak.
 * - Strictly ignores routine tap/hold/celebration rings; renders a single subtle wavefront
 *   sweep exclusively on deliberate theme switches (`IMPULSE.WAVEFRONT`).
 */
export function AmbientWaveCanvas() {
  const { mode } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reduced = prefersReducedMotion();

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let stringCount = 0;

    let disp = new Float32Array(0);
    let vel = new Float32Array(0);
    let restY = new Float32Array(0);

    const activeRings: WaveRing[] = Array.from({ length: 2 }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 0,
      maxRadius: 0,
      speed: 460,
      power: 0,
      mode: 0,
    }));

    let lastSeenSeq = fieldState.seq;
    let rafId: number | null = null;
    let lastFrameMs = performance.now();

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const nextCount = Math.max(4, Math.floor(height / SPACING) + 2);
      stringCount = nextCount;
      disp = new Float32Array(stringCount * NODES);
      vel = new Float32Array(stringCount * NODES);
      restY = new Float32Array(stringCount);
      for (let s = 0; s < stringCount; s++) {
        restY[s] = (s + 0.5) * SPACING;
      }
      drawFrame();
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      const isDark = modeRef.current === 'dark';

      // Architectural whisper contrast curves
      const baseAlpha = isDark ? 0.032 : 0.048;
      const maxPluckAlpha = isDark ? 0.11 : 0.13;
      const baseRgb: [number, number, number] = isDark ? [243, 241, 234] : [20, 21, 24];
      const crestRgb: [number, number, number] = isDark ? [138, 178, 152] : [47, 109, 79];
      const stepX = width / (NODES - 1);

      ctx.lineCap = 'round';

      // Draw calm horizontal architectural hairlines
      for (let s = 0; s < stringCount; s++) {
        const y0 = restY[s];
        const rowOffset = s * NODES;

        let maxAbs = 0;
        for (let n = 0; n < NODES; n++) {
          const a = Math.abs(disp[rowOffset + n]);
          if (a > maxAbs) maxAbs = a;
        }

        const energyRatio = Math.min(1, maxAbs / (MAX_DISP * 0.72));
        const tintBlend = isDark ? energyRatio * 0.18 : energyRatio * 0.24;
        const r = Math.round(baseRgb[0] + (crestRgb[0] - baseRgb[0]) * tintBlend);
        const g = Math.round(baseRgb[1] + (crestRgb[1] - baseRgb[1]) * tintBlend);
        const b = Math.round(baseRgb[2] + (crestRgb[2] - baseRgb[2]) * tintBlend);

        const dynamicAlpha = Math.min(
          maxPluckAlpha,
          baseAlpha + energyRatio * (maxPluckAlpha - baseAlpha)
        );
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${dynamicAlpha.toFixed(4)})`;
        ctx.lineWidth = 0.9 + energyRatio * 0.3;

        ctx.beginPath();
        if (maxAbs < 0.05 || reduced) {
          ctx.moveTo(0, y0);
          ctx.lineTo(width, y0);
        } else {
          ctx.moveTo(0, y0 + disp[rowOffset]);
          for (let n = 0; n < NODES - 1; n++) {
            const x1 = n * stepX;
            const y1 = y0 + disp[rowOffset + n];
            const x2 = (n + 1) * stepX;
            const y2 = y0 + disp[rowOffset + n + 1];
            const mx = (x1 + x2) * 0.5;
            const my = (y1 + y2) * 0.5;
            ctx.quadraticCurveTo(x1, y1, mx, my);
          }
          ctx.lineTo(width, y0 + disp[rowOffset + NODES - 1]);
        }
        ctx.stroke();
      }

      // Subtle architectural wavefront sweep exclusively on deliberate theme switches
      if (!reduced) {
        for (let r = 0; r < activeRings.length; r++) {
          const ring = activeRings[r];
          if (!ring.active) continue;
          const progress = Math.min(1, ring.radius / Math.max(1, ring.maxRadius));
          const fade = Math.pow(1 - progress, 1.6);
          const ringAlpha = fade * (isDark ? 0.10 : 0.11);
          if (ringAlpha < 0.006) continue;

          ctx.beginPath();
          ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2);
          ctx.strokeStyle = isDark
            ? `rgba(243, 241, 234, ${ringAlpha.toFixed(4)})`
            : `rgba(20, 21, 24, ${ringAlpha.toFixed(4)})`;
          ctx.lineWidth = Math.max(0.8, 1.4 * (1 - progress));
          ctx.stroke();
        }
      }
    };

    const ingestImpulses = () => {
      if (fieldState.seq === lastSeenSeq) return;
      for (let i = 0; i < RING_SLOTS; i++) {
        const base = i * RING_STRIDE;
        const seq = impulseRing[base];
        if (seq > lastSeenSeq) {
          const ix = impulseRing[base + 1];
          const iy = impulseRing[base + 2];
          const power = impulseRing[base + 3];
          const impMode = impulseRing[base + 4];
          // Strictly reserve wavefront rings for deliberate theme transitions only
          if (impMode !== IMPULSE.WAVEFRONT) continue;

          const slot = activeRings.find((r) => !r.active) ?? activeRings[0];
          slot.active = true;
          slot.x = ix;
          slot.y = iy;
          slot.radius = 12;
          slot.maxRadius = Math.hypot(width, height) * 1.1;
          slot.speed = 460;
          slot.power = Math.min(1, power);
          slot.mode = impMode;
        }
      }
      lastSeenSeq = fieldState.seq;
    };

    const tick = (now: number) => {
      rafId = null;
      if (document.hidden) return;

      const rawDt = Math.min(0.05, Math.max(0.004, (now - lastFrameMs) / 1000));
      lastFrameMs = now;

      if (reduced) {
        drawFrame();
        return;
      }

      ingestImpulses();

      const stepX = width / (NODES - 1);

      // Gentle pointer drag bends nearby strings subtly
      const pointerSpeed = Math.hypot(fieldState.vx, fieldState.vy);
      const pointerActive =
        (fieldState.down && pointerSpeed > 0.35) ||
        (now - fieldState.lastMoveAt < 75 && pointerSpeed > 1.2);
      if (pointerActive) {
        const influenceY = 92;
        const influenceX = 140;
        const push = Math.max(-14, Math.min(14, fieldState.vy * 0.55));
        for (let s = 0; s < stringCount; s++) {
          const dy = restY[s] - fieldState.y;
          if (Math.abs(dy) > influenceY) continue;
          const wy = 1 - Math.abs(dy) / influenceY;
          const rowOffset = s * NODES;
          for (let n = 1; n < NODES - 1; n++) {
            const dx = n * stepX - fieldState.x;
            if (Math.abs(dx) > influenceX) continue;
            const wx = 1 - Math.abs(dx) / influenceX;
            vel[rowOffset + n] += push * wy * wx * 8;
          }
        }
      }

      // Gentle scroll bow smoothly curves horizontal hairlines with scroll velocity
      if (Math.abs(fieldState.scrollVy) > 0.35) {
        const bow = Math.max(-12, Math.min(12, fieldState.scrollVy * 0.42));
        for (let s = 0; s < stringCount; s++) {
          const rowOffset = s * NODES;
          for (let n = 1; n < NODES - 1; n++) {
            const arch = Math.sin((n / (NODES - 1)) * Math.PI);
            vel[rowOffset + n] += bow * arch * 4.0;
          }
        }
        fieldState.scrollVy *= 0.82;
      } else {
        fieldState.scrollVy = 0;
      }

      // Deliberate theme-switch wavefront pluck
      let anyRingActive = false;
      for (let r = 0; r < activeRings.length; r++) {
        const ring = activeRings[r];
        if (!ring.active) continue;
        anyRingActive = true;
        const prevR = ring.radius;
        ring.radius += ring.speed * rawDt;
        const band = 54;
        const fade = Math.max(0, 1 - ring.radius / ring.maxRadius);
        const impulseGain = ring.power * fade * 56;

        for (let s = 0; s < stringCount; s++) {
          const dy = restY[s] - ring.y;
          if (Math.abs(dy) > ring.radius + band) continue;
          const rowOffset = s * NODES;
          for (let n = 1; n < NODES - 1; n++) {
            const dx = n * stepX - ring.x;
            const dist = Math.hypot(dx, dy);
            if (dist >= prevR - band && dist <= ring.radius + band) {
              const dir = dy >= 0 ? 1 : -1;
              const edgeWeight = Math.max(0, 1 - Math.abs(dist - ring.radius) / band);
              vel[rowOffset + n] += dir * impulseGain * edgeWeight;
            }
          }
        }

        if (ring.radius >= ring.maxRadius) {
          ring.active = false;
        }
      }

      // Damped harmonic spring sub-stepping (1/120s)
      const subSteps = Math.max(1, Math.min(4, Math.ceil(rawDt / SUBSTEP_DT)));
      const dt = rawDt / subSteps;
      let totalEnergy = 0;

      for (let step = 0; step < subSteps; step++) {
        totalEnergy = 0;
        for (let s = 0; s < stringCount; s++) {
          const rowOffset = s * NODES;
          disp[rowOffset] = 0;
          disp[rowOffset + NODES - 1] = 0;
          vel[rowOffset] = 0;
          vel[rowOffset + NODES - 1] = 0;

          for (let n = 1; n < NODES - 1; n++) {
            const idx = rowOffset + n;
            const y = disp[idx];
            const v = vel[idx];
            const left = disp[idx - 1];
            const right = disp[idx + 1];
            const springForce = -STIFFNESS * y * 0.032;
            const couplingForce = TENSION * (left + right - 2 * y);
            const dampForce = -DAMPING * v;
            const nextV = v + (springForce + couplingForce + dampForce) * dt;
            let nextY = y + nextV * dt;
            if (nextY > MAX_DISP) nextY = MAX_DISP;
            else if (nextY < -MAX_DISP) nextY = -MAX_DISP;
            vel[idx] = nextV;
            disp[idx] = nextY;
            totalEnergy += Math.abs(nextY) + Math.abs(nextV) * 0.04;
          }
        }
      }

      drawFrame();

      const shouldKeepRunning =
        anyRingActive ||
        pointerActive ||
        Math.abs(fieldState.scrollVy) > 0.35 ||
        totalEnergy > ENERGY_EPSILON;

      if (shouldKeepRunning) {
        rafId = requestAnimationFrame(tick);
      } else {
        disp.fill(0);
        vel.fill(0);
        drawFrame();
      }
    };

    const wake = () => {
      if (document.hidden) return;
      if (rafId === null) {
        lastFrameMs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        drawFrame();
      } else if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    resize();
    const unsubWake = subscribeWaveWake(wake);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      unsubWake();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    wakeWaveCanvas();
  }, [mode]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 select-none"
    />
  );
}
