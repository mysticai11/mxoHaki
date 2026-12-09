/**
 * HAKI Gym-Safe Singleton Hardware & Rig Acoustic Engine (v3)
 *
 * - Single lazily-unlocked AudioContext initialized on the first synchronous pointerdown,
 *   automatically suspended when the tab/app hides (`visibilitychange`).
 * - Quiet 3-step user calibration: `off` (0×) · `subtle` (0.62×) · `crisp` (1.0×),
 *   with hard peak gain ceiling <= 0.030 (and <= 0.025 for harmonic milestone seals)
 *   so background gym music / podcasts are never interrupted.
 * - Derived `soundEnabled = soundLevel !== 'off'` guarantees legacy callers never desync.
 * - Calibrated `tick` micro-detent: 1450 Hz, 6ms envelope (24ms floor for rapid flywheel spin,
 *   70ms throttle for hold-repeat).
 * - Dual-Phase Switch Duality + Rig-Matched Synthesized Acoustics across all equipment types.
 */

export type SoundLevel = 'off' | 'subtle' | 'crisp';
export type MechanicalDetentKind = 'tick' | 'light' | 'medium' | 'heavy' | 'success';
export type RigSoundKind =
  | 'plate_clank'
  | 'dumbbell_thud'
  | 'pin_clack'
  | 'chain_clink'
  | 'sled_slide'
  | 'kettlebell_thunk';

const MAX_PEAK_GAIN = 0.03;
const MAX_HARMONIC_GAIN = 0.025;
const DETENT_THROTTLE_MS = 70;
const FAST_SPIN_THROTTLE_MS = 24;

let soundLevel: SoundLevel = 'subtle';
let audioEl: HTMLAudioElement | null = null;
let sharedCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let visibilityHookAttached = false;
let lastDetentMs = 0;
let lastPressThudMs = 0;
let lastReleaseClickMs = 0;
let lastRigSoundMs = 0;

function getLevelGainMultiplier(level: SoundLevel = soundLevel): number {
  if (level === 'off') return 0;
  return level === 'crisp' ? 1.0 : 0.62;
}

function scaledGain(baseGain: number, ceiling = MAX_PEAK_GAIN, level: SoundLevel = soundLevel): number {
  const mult = getLevelGainMultiplier(level);
  if (mult <= 0) return 0;
  return Math.min(ceiling, Math.max(0.0001, baseGain * mult));
}

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function ensureVisibilitySuspension(): void {
  if (visibilityHookAttached || typeof document === 'undefined') return;
  visibilityHookAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && sharedCtx && sharedCtx.state === 'running') {
      void sharedCtx.suspend().catch(() => {
        // Ignore browser suspension restrictions
      });
    }
  });
}

function ensureSharedContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  ensureVisibilitySuspension();
  if (!sharedCtx) {
    const Ctx = getAudioContextClass();
    if (!Ctx) return null;
    try {
      sharedCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedCtx;
}

function ensureClickNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.max(64, Math.floor(ctx.sampleRate * 0.014));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const decay = Math.exp((-i / length) * 9.0);
    data[i] = (Math.random() * 2 - 1) * decay;
  }
  noiseBuffer = buf;
  return buf;
}

export function sanitizeSoundLevel(raw: unknown, fallback: SoundLevel = 'subtle'): SoundLevel {
  if (raw === 'off' || raw === 'subtle' || raw === 'crisp') return raw;
  return fallback;
}

/**
 * Call inside a synchronous user pointerdown to lazily unlock the singleton AudioContext.
 */
export function unlockTactileAudio(): void {
  if (soundLevel === 'off') return;
  const ctx = ensureSharedContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Silently ignore autoplay blocks
    });
  }
}

export function setSoundLevel(level: SoundLevel): void {
  soundLevel = sanitizeSoundLevel(level);
  if (soundLevel === 'off' && sharedCtx && sharedCtx.state === 'running') {
    void sharedCtx.suspend().catch(() => {
      // Ignore
    });
  }
}

export function getSoundLevel(): SoundLevel {
  return soundLevel;
}

export function setSoundEnabled(enabled: boolean): void {
  if (!enabled) {
    setSoundLevel('off');
  } else if (soundLevel === 'off') {
    setSoundLevel('subtle');
  }
}

export function isSoundEnabled(): boolean {
  return soundLevel !== 'off';
}

export function resetAudioCuePlayerForTest(): void {
  soundLevel = 'subtle';
  audioEl = null;
  sharedCtx = null;
  noiseBuffer = null;
  lastDetentMs = 0;
  lastPressThudMs = 0;
  lastReleaseClickMs = 0;
  lastRigSoundMs = 0;
}

export async function configureAudioSession(): Promise<void> {
  // Web audio unlocks lazily on first pointer gesture.
}

/**
 * Immediate calibrated preview detent fired when the user selects `Subtle` or `Crisp` in Settings.
 */
export function playSoundPreview(level: SoundLevel): void {
  setSoundLevel(level);
  if (level === 'off' || typeof window === 'undefined') return;
  const ctx = ensureSharedContext();
  if (!ctx) return;

  const fire = () => {
    try {
      const t = ctx.currentTime;
      const peak = scaledGain(0.028, MAX_PEAK_GAIN, level);
      const src = ctx.createBufferSource();
      src.buffer = ensureClickNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1450;
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(peak, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.006);
      src.connect(bp);
      bp.connect(g);
      g.connect(ctx.destination);
      src.start(t);
      src.stop(t + 0.0075);

      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(102, t + 0.0065);
      og.gain.setValueAtTime(scaledGain(0.018, MAX_PEAK_GAIN, level), t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.007);
      osc.connect(og);
      og.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.008);
    } catch {
      // Silent fallback
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(fire).catch(() => undefined);
  } else if (ctx.state === 'running') {
    fire();
  }
}

/**
 * Phase 1 (Key Press-In): Ultra-short muted low-frequency housing thud.
 * Scales downward in pitch smoothly with `massFactor` (0.55..2.25) for heavy loads.
 */
export function playSwitchPressThud(pitchJitter = 0, massFactor = 1): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const nowPerf = performance.now();
  if (nowPerf - lastPressThudMs < DETENT_THROTTLE_MS) return;
  lastPressThudMs = nowPerf;

  unlockTactileAudio();
  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;

  try {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const safeMass = Math.max(0.55, Math.min(2.25, massFactor));
    const massPitchScale = Math.pow(safeMass, -0.22);
    const startFreq = Math.max(108, Math.min(172, (152 + pitchJitter) * massPitchScale));
    osc.frequency.setValueAtTime(startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.66, t + 0.0065);

    const peak = scaledGain(Math.min(0.024, 0.019 * Math.pow(safeMass, 0.14)), MAX_PEAK_GAIN);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.0008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.007);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.008);
  } catch {
    // Silent fallback
  }
}

/**
 * Phase 2 (Switch Actuation on Genuine Commit): Razor-crisp filtered high-frequency detent click.
 * Must ONLY fire on genuine commits (skipped when cancelled by drag/scroll).
 */
export function playSwitchReleaseClick(pitchJitter = 0): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const nowPerf = performance.now();
  if (nowPerf - lastReleaseClickMs < DETENT_THROTTLE_MS) return;
  lastReleaseClickMs = nowPerf;

  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;

  try {
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = ensureClickNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.8;
    filter.frequency.value = Math.max(820, Math.min(1100, 960 + pitchJitter));

    const g = ctx.createGain();
    g.gain.setValueAtTime(scaledGain(0.028, MAX_PEAK_GAIN), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.003);

    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.004);
  } catch {
    // Silent fallback
  }
}

/**
 * Rig-Matched Gym-Safe Acoustics (strictly <= 0.030 peak gain, pitched by mass).
 */
export function playRigSound(kind: RigSoundKind, weightKg = 40): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const nowPerf = performance.now();
  if (nowPerf - lastRigSoundMs < DETENT_THROTTLE_MS) return;
  lastRigSoundMs = nowPerf;

  unlockTactileAudio();
  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;

  try {
    const t = ctx.currentTime;
    const clampedKg = Math.max(0, Math.min(300, Number.isFinite(weightKg) ? weightKg : 40));
    const massPitch = 1 - (clampedKg / 300) * 0.34;

    if (kind === 'plate_clank') {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      overtone.type = 'sine';
      osc.frequency.setValueAtTime(420 * massPitch, t);
      osc.frequency.exponentialRampToValueAtTime(240 * massPitch, t + 0.032);
      overtone.frequency.setValueAtTime(1180 * massPitch, t);
      overtone.frequency.exponentialRampToValueAtTime(860 * massPitch, t + 0.024);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(scaledGain(0.028, MAX_PEAK_GAIN), t + 0.0012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.038);

      osc.connect(g);
      overtone.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      overtone.start(t);
      osc.stop(t + 0.042);
      overtone.stop(t + 0.03);
      return;
    }

    if (kind === 'dumbbell_thud' || kind === 'kettlebell_thunk') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const base = kind === 'kettlebell_thunk' ? 148 : 122;
      osc.frequency.setValueAtTime(base * massPitch, t);
      osc.frequency.exponentialRampToValueAtTime(58 * massPitch, t + 0.026);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(scaledGain(0.029, MAX_PEAK_GAIN), t + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.034);
      return;
    }

    if (kind === 'pin_clack') {
      const src = ctx.createBufferSource();
      src.buffer = ensureClickNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1420 * massPitch;
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(scaledGain(0.029, MAX_PEAK_GAIN), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.006);
      src.connect(bp);
      bp.connect(g);
      g.connect(ctx.destination);
      src.start(t);
      src.stop(t + 0.008);
      return;
    }

    if (kind === 'chain_clink') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1920 * massPitch, t);
      osc.frequency.setValueAtTime(2280 * massPitch, t + 0.011);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(scaledGain(0.022, MAX_PEAK_GAIN), t + 0.001);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.032);
      return;
    }

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175 * massPitch, t);
    osc.frequency.exponentialRampToValueAtTime(84 * massPitch, t + 0.028);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(scaledGain(0.026, MAX_PEAK_GAIN), t + 0.0018);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.036);
  } catch {
    // Never throw from rig audio
  }
}

/**
 * Mass-pitched metallic barbell plate ring on sleeve collision.
 */
export function playBarbellPlateRing(plateMassKg = 20): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const nowPerf = performance.now();
  if (nowPerf - lastRigSoundMs < 55) return;
  lastRigSoundMs = nowPerf;

  unlockTactileAudio();
  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;

  try {
    const t = ctx.currentTime;
    const safeMass = Math.max(1.25, Math.min(30, Number.isFinite(plateMassKg) ? plateMassKg : 20));
    const fund = Math.max(120, Math.min(260, 235 - safeMass * 3.8));
    const osc = ctx.createOscillator();
    const partial = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    partial.type = 'sine';
    osc.frequency.setValueAtTime(fund, t);
    osc.frequency.exponentialRampToValueAtTime(fund * 0.86, t + 0.048);
    partial.frequency.setValueAtTime(fund * 3.15, t);
    partial.frequency.exponentialRampToValueAtTime(fund * 2.7, t + 0.036);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(scaledGain(0.027, MAX_PEAK_GAIN), t + 0.0014);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.056);

    osc.connect(g);
    partial.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    partial.start(t);
    osc.stop(t + 0.06);
    partial.stop(t + 0.042);
  } catch {
    // Silent fallback
  }
}

/**
 * Cable stack Phase 1 unlatch tick when T-pin pulls out of plate bore.
 */
export function playSelectorPinUnlatch(): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;
  try {
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = ensureClickNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 980;
    bp.Q.value = 3.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(scaledGain(0.019, MAX_PEAK_GAIN), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.0035);
    src.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.005);
  } catch {
    // Silent fallback
  }
}

/**
 * Cable stack Phase 3 sharp metallic bore clack (1180 -> 420 Hz) as T-pin snaps home.
 */
export function playSelectorPinEngage(weightKg = 50): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;
  try {
    const t = ctx.currentTime;
    const safeKg = Math.max(5, Math.min(250, Number.isFinite(weightKg) ? weightKg : 50));
    const scale = 1 - (safeKg / 250) * 0.18;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180 * scale, t);
    osc.frequency.exponentialRampToValueAtTime(420 * scale, t + 0.014);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(scaledGain(0.028, MAX_PEAK_GAIN), t + 0.0008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.022);
  } catch {
    // Silent fallback
  }
}

/**
 * Crisp brass micro-adder clink when intermediate plate drops onto top of stack.
 */
export function playBrassAdderClink(): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;
  try {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1640, t);
    osc.frequency.exponentialRampToValueAtTime(1320, t + 0.028);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(scaledGain(0.02, MAX_PEAK_GAIN), t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.034);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.038);
  } catch {
    // Silent fallback
  }
}

/**
 * Authentic iron-and-rubber center clink when twin dumbbells kiss on Log Set commit.
 */
export function playDumbbellClink(weightKg = 25): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;
  try {
    const t = ctx.currentTime;
    const safeKg = Math.max(2, Math.min(80, Number.isFinite(weightKg) ? weightKg : 25));
    const scale = 1 - (safeKg / 80) * 0.28;
    const thud = ctx.createOscillator();
    const ping = ctx.createOscillator();
    const g = ctx.createGain();
    thud.type = 'sine';
    ping.type = 'triangle';
    thud.frequency.setValueAtTime(155 * scale, t);
    thud.frequency.exponentialRampToValueAtTime(72 * scale, t + 0.025);
    ping.frequency.setValueAtTime(780 * scale, t);
    ping.frequency.exponentialRampToValueAtTime(520 * scale, t + 0.018);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(scaledGain(0.028, MAX_PEAK_GAIN), t + 0.0012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.034);
    thud.connect(g);
    ping.connect(g);
    g.connect(ctx.destination);
    thud.start(t);
    ping.start(t);
    thud.stop(t + 0.038);
    ping.stop(t + 0.024);
  } catch {
    // Silent fallback
  }
}

/**
 * Synthesize a calibrated sub-12ms machined hardware detent (1450Hz 6ms dial tick, switch clunk,
 * or earned <= 0.025 harmonic milestone seal). All peak gains strictly <= 0.030.
 */
export function playMechanicalDetent(
  kind: MechanicalDetentKind,
  options?: { readonly fastSpin?: boolean },
): void {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  const nowPerf = performance.now();
  const minSpacing =
    kind === 'success'
      ? 0
      : options?.fastSpin && kind === 'tick'
        ? FAST_SPIN_THROTTLE_MS
        : DETENT_THROTTLE_MS;
  if (minSpacing > 0 && nowPerf - lastDetentMs < minSpacing) return;
  lastDetentMs = nowPerf;

  const ctx = ensureSharedContext();
  if (!ctx || ctx.state !== 'running') return;

  try {
    const t = ctx.currentTime;

    if (kind === 'success') {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g = ctx.createGain();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(587.33, t); // D5
      osc2.frequency.setValueAtTime(880, t + 0.055); // A5
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(scaledGain(0.024, MAX_HARMONIC_GAIN), t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc1.connect(g);
      osc2.connect(g);
      g.connect(ctx.destination);
      osc1.start(t);
      osc1.stop(t + 0.14);
      osc2.start(t + 0.055);
      osc2.stop(t + 0.25);
      return;
    }

    // Filtered micro-impulse click (strictly <= 0.030 gain)
    const src = ctx.createBufferSource();
    src.buffer = ensureClickNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = kind === 'tick' ? 3.2 : 2.4;
    filter.frequency.value =
      kind === 'tick' ? 1450 : kind === 'light' ? 920 : kind === 'medium' ? 840 : 760;

    const clickGain = ctx.createGain();
    const baseGain =
      kind === 'tick' ? 0.024 : kind === 'light' ? 0.027 : kind === 'medium' ? 0.029 : 0.03;
    const dur = kind === 'tick' ? 0.006 : kind === 'light' ? 0.0042 : 0.0056;
    clickGain.gain.setValueAtTime(scaledGain(baseGain, MAX_PEAK_GAIN), t);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter);
    filter.connect(clickGain);
    clickGain.connect(ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.002);

    // Subtle low-end chassis body thud for weighted switch actions (light / medium / heavy)
    if (kind !== 'tick') {
      const thud = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thud.type = 'sine';
      const baseFreq = kind === 'light' ? 160 : kind === 'medium' ? 145 : 135;
      thud.frequency.setValueAtTime(baseFreq, t);
      thud.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, t + 0.0065);
      thudGain.gain.setValueAtTime(
        scaledGain(kind === 'light' ? 0.018 : 0.024, MAX_PEAK_GAIN),
        t,
      );
      thudGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.007);
      thud.connect(thudGain);
      thudGain.connect(ctx.destination);
      thud.start(t);
      thud.stop(t + 0.008);
    }
  } catch {
    // Never throw from tactile audio
  }
}

export async function playRestCompleteCue(): Promise<void> {
  if (soundLevel === 'off' || typeof window === 'undefined') return;
  try {
    if (!audioEl) {
      audioEl = new Audio('/assets/audio/rest_chime.wav');
    }
    audioEl.volume = soundLevel === 'crisp' ? 0.55 : 0.34;
    audioEl.currentTime = 0;
    await audioEl.play();
  } catch {
    playMechanicalDetent('success');
  }
}
