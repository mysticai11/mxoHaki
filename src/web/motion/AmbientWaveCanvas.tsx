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
  TINT,
  wakeWaveCanvas,
} from './engine';

const PITCH = 26; // Exact 26px Swiss machined knurl pitch matching mobile VolumetricDepthCanvas
const MAX_TOUCH_DISP = 5.2;
const WAVE_BAND_WIDTH = 28; // Gaussian seismic crest sigma (exp(-(delta * delta)))

interface SeismicWave {
  active: boolean;
  x: number;
  y: number;
  progress: number;
  maxRadius: number;
  durationSec: number;
  intensity: number;
  tint: number;
}

/**
 * Layer 0 — Calibrated Architectural Knurl-Grid & Seismic Force Field
 *
 * 1:1 visual and kinetic parity with `mobile/src/motion/VolumetricDepthCanvas.tsx`:
 * - 26px machined knurl-grid + 4x4 major registration crosshairs under a calm overhead skylight.
 * - Dark Carbon: `#0B0C0F` gallery skylight, titanium micro-dots, anodized copper `#D48754` glints.
 * - Daylight Paper: `#F4F2EC` warm gallery skylight, graphite drafting dots, 1px blind-debossed highlight offset.
 * - ~65% reduced low-luminance touch micro-glow (peak alpha <= 0.05 dark / 0.035 light).
 * - Magnetic touch gravity-well node deflection (<= 5.2px) + Gaussian seismic wavefront
 *   (`exp(-(delta * delta))`) radiating on taps, set commits, PRs, and theme switches.
 * - Automatically sleeps at 0% idle CPU/GPU (zero rAF loop) once settled; honors `prefers-reduced-motion`.
 */
export function AmbientWaveCanvas() {
  const { mode } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const reduced = prefersReducedMotion();

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const waves: SeismicWave[] = Array.from({ length: 4 }, () => ({
      active: false,
      x: 0,
      y: 0,
      progress: 0,
      maxRadius: 600,
      durationSec: 0.72,
      intensity: 0,
      tint: TINT.GOLD,
    }));

    let lastSeenSeq = fieldState.seq;
    let rafId: number | null = null;
    let lastFrameMs = performance.now();

    const drawFrame = () => {
      const isDark = modeRef.current === 'dark';
      const maxDim = Math.max(width, height, 1);

      // 1. Calibrated Swiss gallery skylight background
      const pager = fieldState.pagerCurrent;
      const scrollShift = fieldState.scrollOffset;
      const lightX = width * 0.52 - (pager - 0.5) * width * 0.24;
      const lightY = height * 0.14 + scrollShift * 1.1;
      const skyGrad = ctx.createRadialGradient(lightX, lightY, 0, lightX, lightY, maxDim * 0.86);
      if (isDark) {
        skyGrad.addColorStop(0, '#161A22');
        skyGrad.addColorStop(0.45, '#0F1116');
        skyGrad.addColorStop(1, '#0B0C0F');
      } else {
        skyGrad.addColorStop(0, '#FFFEFA');
        skyGrad.addColorStop(0.55, '#F4F2EC');
        skyGrad.addColorStop(1, '#E7E2D6');
      }
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Low-luminance tight touch micro-glow (~65% reduced vs legacy aura: <= 0.05 dark / 0.035 light)
      const energy = reduced ? 0 : fieldState.touchEnergy;
      const tx = fieldState.x;
      const ty = fieldState.y;
      if (energy > 0.015) {
        const glowR = 82;
        const peakAlpha = energy * (isDark ? 0.048 : 0.034);
        const microGrad = ctx.createRadialGradient(tx, ty, 0, tx, ty, glowR);
        if (isDark) {
          microGrad.addColorStop(0, `rgba(212, 135, 84, ${peakAlpha.toFixed(4)})`);
          microGrad.addColorStop(0.55, `rgba(212, 135, 84, ${(peakAlpha * 0.32).toFixed(4)})`);
          microGrad.addColorStop(1, 'rgba(212, 135, 84, 0)');
        } else {
          microGrad.addColorStop(0, `rgba(184, 93, 42, ${peakAlpha.toFixed(4)})`);
          microGrad.addColorStop(0.55, `rgba(184, 93, 42, ${(peakAlpha * 0.28).toFixed(4)})`);
          microGrad.addColorStop(1, 'rgba(184, 93, 42, 0)');
        }
        ctx.fillStyle = microGrad;
        ctx.fillRect(tx - glowR, ty - glowR, glowR * 2, glowR * 2);
      }

      // Active seismic wavefront snapshot for fast per-node displacement
      let activeWaveCount = 0;
      for (let i = 0; i < waves.length; i++) {
        if (waves[i].active) activeWaveCount++;
      }

      // 3. Calibrated 26px machined knurl-grid + 4x4 major crosshairs
      const gridShiftX = (pager - 0.5) * width * 0.14;
      const gridShiftY = -scrollShift * 0.9;
      const startCol = Math.floor((-gridShiftX - PITCH) / PITCH);
      const endCol = Math.ceil((width - gridShiftX + PITCH) / PITCH);
      const startRow = Math.floor((-gridShiftY - PITCH) / PITCH);
      const endRow = Math.ceil((height - gridShiftY + PITCH) / PITCH);

      const baseR = isDark ? 214 : 46;
      const baseG = isDark ? 222 : 41;
      const baseB = isDark ? 240 : 33;
      const copperR = isDark ? 212 : 184;
      const copperG = isDark ? 135 : 93;
      const copperB = isDark ? 84 : 42;
      const sageR = isDark ? 63 : 43;
      const sageG = isDark ? 185 : 127;
      const sageB = isDark ? 120 : 80;

      const baseMinorAlpha = isDark ? 0.082 : 0.095;
      const baseMajorAlpha = isDark ? 0.132 : 0.145;
      const invW = 2 / Math.max(1, width);
      const invH = 2 / Math.max(1, height);

      // Fast-path batches for calm (un-boosted) minor dots, major crosshairs, and Daylight Paper deboss highlights
      ctx.lineWidth = 0.85;
      ctx.lineCap = 'round';

      const calmMinorCoords: number[] = [];
      const calmMajorCoords: number[] = [];
      const debossCoords: number[] = [];

      for (let row = startRow; row <= endRow; row++) {
        const baseY = row * PITCH + gridShiftY + PITCH * 0.5;
        if (baseY < -PITCH || baseY > height + PITCH) continue;
        const isMajorY = ((row % 4) + 4) % 4 === 0;
        const ny = baseY * invH - 1;
        const ny2 = ny * ny;

        for (let col = startCol; col <= endCol; col++) {
          const baseX = col * PITCH + gridShiftX + PITCH * 0.5;
          if (baseX < -PITCH || baseX > width + PITCH) continue;
          const isMajor = isMajorY && ((col % 4) + 4) % 4 === 0;
          const nx = baseX * invW - 1;
          const edgeFade = Math.max(0.35, Math.min(1, 1 - (nx * nx + ny2) * 0.28));

          let dispX = 0;
          let dispY = 0;
          let boost = 0;
          let useSage = false;

          if (!reduced && energy > 0.015) {
            const dx = baseX - tx;
            const dy = baseY - ty;
            const distSq = dx * dx + dy * dy;
            if (distSq < 48000) {
              const dist = Math.sqrt(distSq);
              const well = Math.exp(-distSq / 14500) * energy;
              const invD = dist > 0.001 ? 1 / dist : 0;
              dispX += dx * invD * (well * MAX_TOUCH_DISP);
              dispY += dy * invD * (well * MAX_TOUCH_DISP);
              boost += well * 0.42;
            }
          }

          if (!reduced && activeWaveCount > 0) {
            for (let wIdx = 0; wIdx < waves.length; wIdx++) {
              const wave = waves[wIdx];
              if (!wave.active) continue;
              const bloomR = 20 + wave.progress * wave.maxRadius;
              const dx = baseX - wave.x;
              const dy = baseY - wave.y;
              const dist = Math.hypot(dx, dy);
              const delta = (dist - bloomR) / WAVE_BAND_WIDTH;
              if (delta > -3.2 && delta < 3.2) {
                const waveBand = Math.exp(-(delta * delta));
                const waveFade = (1 - wave.progress * 0.82) * wave.intensity;
                const crest = waveBand * waveFade;
                if (crest > 0.005) {
                  const invD = dist > 0.001 ? 1 / dist : 0;
                  dispX += dx * invD * (crest * 7.5);
                  dispY += dy * invD * (crest * 7.5);
                  boost += crest * 0.92;
                  if (wave.tint === TINT.POSITIVE) useSage = true;
                }
              }
            }
          }

          const px = baseX + dispX;
          const py = baseY + dispY;

          if (!isDark) {
            debossCoords.push(px + 1, py + 1);
          }

          if (boost > 0.03) {
            const clampedBoost = Math.min(1, boost);
            const ar = useSage ? sageR : copperR;
            const ag = useSage ? sageG : copperG;
            const ab = useSage ? sageB : copperB;
            const r = Math.round(baseR + (ar - baseR) * clampedBoost);
            const g = Math.round(baseG + (ag - baseG) * clampedBoost);
            const b = Math.round(baseB + (ab - baseB) * clampedBoost);
            const alpha = Math.min(
              0.48,
              ((isMajor ? baseMajorAlpha : baseMinorAlpha) + clampedBoost * 0.25) * edgeFade
            );

            if (isMajor) {
              ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`;
              ctx.beginPath();
              ctx.moveTo(px - 3.4, py);
              ctx.lineTo(px + 3.4, py);
              ctx.moveTo(px, py - 3.4);
              ctx.lineTo(px, py + 3.4);
              ctx.stroke();
            } else {
              ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`;
              ctx.beginPath();
              ctx.arc(px, py, 0.95 + clampedBoost * 0.45, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (isMajor) {
            calmMajorCoords.push(px, py);
          } else {
            calmMinorCoords.push(px, py);
          }
        }
      }

      // Daylight Paper blind-debossed +1px highlight pass (single batched draw call)
      if (!isDark && debossCoords.length > 0) {
        ctx.fillStyle = 'rgba(255, 254, 251, 0.28)';
        ctx.beginPath();
        for (let i = 0; i < debossCoords.length; i += 2) {
          const x = debossCoords[i];
          const y = debossCoords[i + 1];
          ctx.moveTo(x + 0.9, y);
          ctx.arc(x, y, 0.9, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      // Calm minor knurl dots (single batched draw call)
      if (calmMinorCoords.length > 0) {
        ctx.fillStyle = `rgba(${baseR}, ${baseG}, ${baseB}, ${(baseMinorAlpha * 0.82).toFixed(4)})`;
        ctx.beginPath();
        for (let i = 0; i < calmMinorCoords.length; i += 2) {
          const x = calmMinorCoords[i];
          const y = calmMinorCoords[i + 1];
          ctx.moveTo(x + 0.85, y);
          ctx.arc(x, y, 0.85, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      // Calm 4x4 major registration crosshairs (single batched draw call)
      if (calmMajorCoords.length > 0) {
        ctx.strokeStyle = `rgba(${baseR}, ${baseG}, ${baseB}, ${(baseMajorAlpha * 0.86).toFixed(4)})`;
        ctx.beginPath();
        for (let i = 0; i < calmMajorCoords.length; i += 2) {
          const x = calmMajorCoords[i];
          const y = calmMajorCoords[i + 1];
          ctx.moveTo(x - 3.3, y);
          ctx.lineTo(x + 3.3, y);
          ctx.moveTo(x, y - 3.3);
          ctx.lineTo(x, y + 3.3);
        }
        ctx.stroke();
      }

      // 4. Expanding hairline seismic crest rings on set commits, PRs & theme switches
      if (!reduced && activeWaveCount > 0) {
        for (let wIdx = 0; wIdx < waves.length; wIdx++) {
          const wave = waves[wIdx];
          if (!wave.active) continue;
          const bloomR = 20 + wave.progress * wave.maxRadius;
          const waveFade = Math.max(0, (1 - wave.progress * 0.86) * wave.intensity);
          const strokeAlpha = waveFade * (isDark ? 0.34 : 0.26);
          if (strokeAlpha < 0.008) continue;

          const ar = wave.tint === TINT.POSITIVE ? sageR : copperR;
          const ag = wave.tint === TINT.POSITIVE ? sageG : copperG;
          const ab = wave.tint === TINT.POSITIVE ? sageB : copperB;

          ctx.beginPath();
          ctx.arc(wave.x, wave.y, bloomR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${strokeAlpha.toFixed(4)})`;
          ctx.lineWidth = Math.max(0.75, 1.35 * (1 - wave.progress * 0.45));
          ctx.stroke();
        }
      }
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFrame();
    };

    const ingestImpulses = () => {
      if (fieldState.seq === lastSeenSeq) return;
      const maxDim = Math.max(width, height, 360);
      for (let i = 0; i < RING_SLOTS; i++) {
        const base = i * RING_STRIDE;
        const seq = impulseRing[base];
        if (seq > lastSeenSeq) {
          const ix = impulseRing[base + 1];
          const iy = impulseRing[base + 2];
          const power = impulseRing[base + 3];
          const impMode = impulseRing[base + 4];
          const tint = impulseRing[base + 5];

          const slot = waves.find((w) => !w.active) ?? waves[0];
          slot.active = true;
          slot.x = ix;
          slot.y = iy;
          slot.progress = 0;
          slot.tint = tint;

          if (impMode === IMPULSE.MICRO_RING) {
            slot.maxRadius = Math.min(180, maxDim * 0.24);
            slot.durationSec = 0.44;
            slot.intensity = Math.min(0.45, power);
          } else if (impMode === IMPULSE.WAVEFRONT) {
            slot.maxRadius = Math.hypot(width, height) * 0.92;
            slot.durationSec = 0.68;
            slot.intensity = Math.min(0.92, power);
          } else if (impMode === IMPULSE.CELEBRATION || impMode === IMPULSE.SEAL_RING) {
            slot.maxRadius = maxDim * 0.64;
            slot.durationSec = 0.78;
            slot.intensity = Math.min(1.0, power);
          } else {
            // IMPULSE.SHOCK — Log Set commit wavefront
            slot.maxRadius = maxDim * 0.56;
            slot.durationSec = 0.66;
            slot.intensity = Math.min(0.88, power);
          }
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
        fieldState.pagerCurrent = fieldState.pagerTarget;
        fieldState.touchEnergy = 0;
        fieldState.scrollOffset = 0;
        drawFrame();
        return;
      }

      ingestImpulses();

      // Smooth pager parallax & scroll spring decay
      const pagerDiff = fieldState.pagerTarget - fieldState.pagerCurrent;
      if (Math.abs(pagerDiff) > 0.001) {
        fieldState.pagerCurrent += pagerDiff * Math.min(1, rawDt * 12);
      } else {
        fieldState.pagerCurrent = fieldState.pagerTarget;
      }

      fieldState.scrollOffset *= Math.pow(0.04, rawDt);
      if (Math.abs(fieldState.scrollOffset) < 0.04) fieldState.scrollOffset = 0;
      fieldState.scrollVy *= Math.pow(0.02, rawDt);
      if (Math.abs(fieldState.scrollVy) < 0.05) fieldState.scrollVy = 0;

      // Decay magnetic touch energy smoothly to 0 when pointer is idle/released
      const idleSinceMove = now - fieldState.lastMoveAt;
      if (!fieldState.down && idleSinceMove > 60) {
        fieldState.touchEnergy *= Math.pow(0.015, rawDt);
        if (fieldState.touchEnergy < 0.01) fieldState.touchEnergy = 0;
      }

      // Advance seismic wavefront rings
      let anyWaveActive = false;
      for (let i = 0; i < waves.length; i++) {
        const wave = waves[i];
        if (!wave.active) continue;
        wave.progress += rawDt / wave.durationSec;
        if (wave.progress >= 1) {
          wave.active = false;
          wave.progress = 0;
          wave.intensity = 0;
        } else {
          anyWaveActive = true;
        }
      }

      drawFrame();

      const shouldKeepRunning =
        anyWaveActive ||
        fieldState.touchEnergy > 0.01 ||
        Math.abs(fieldState.scrollOffset) > 0.04 ||
        Math.abs(fieldState.pagerTarget - fieldState.pagerCurrent) > 0.001;

      if (shouldKeepRunning) {
        rafId = requestAnimationFrame(tick);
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
