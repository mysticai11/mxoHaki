<a id="top"></a>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/hero-light.svg" />
  <img alt="HAKI — An Offline-First, Physics-Backed Strength Instrument" src="docs/readme/hero-dark.svg" width="100%" />
</picture>

<br />
<br />

<p>
  <a href="#the-6-coupled-physics-25d-equipment-rigs"><strong>6 Physics Rigs</strong></a> &nbsp;·&nbsp;
  <a href="#three-state-skia-studio-anatomy"><strong>Studio Anatomy</strong></a> &nbsp;·&nbsp;
  <a href="#real-codebase-proof-zero-llm-note-parser"><strong>Offline Parser</strong></a> &nbsp;·&nbsp;
  <a href="#machined-4-level-depth-system"><strong>Depth System</strong></a> &nbsp;·&nbsp;
  <a href="#hexagonal-architecture--year-3-telemetry"><strong>Architecture</strong></a> &nbsp;·&nbsp;
  <a href="#quick-start"><strong>Quick Start</strong></a> &nbsp;·&nbsp;
  <a href="#five-non-negotiable-native-laws"><strong>Native Laws</strong></a>
</p>

</div>

---

## Philosophy

Most strength apps force a bad trade-off: bloated social-fitness subscriptions buried under streaks, confetti, and placebo "AI readiness" scores — or sterile spreadsheets that feel terrible to operate one-handed between heavy sets.

**HAKI** is engineered as a **quiet, physical gym instrument** where static UI reads like archival stationery and every touch carries real mechanical mass:

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>Local-First Durability Forever</h4>
      <p>Zero accounts, zero servers, zero subscriptions. Every rep, personal best, setup pin, body weight log, and mirror selfie lives inside on-device <strong>SQLite WAL v5</strong> with tamper-evident <strong>SHA-256 <code>.haki</code> v4</strong> portable backups.</p>
    </td>
    <td width="50%" valign="top">
      <h4>One-Handed Gym-Floor Speed</h4>
      <p>Mass-weighted load &amp; rep flywheels, always-first <strong>Pre-Workout Preview</strong> (reorder, swap, or <code>Trim Time</code> to 25/35 min), persistent machine <strong>Setup Pins</strong>, and <strong>Pocket Guard</strong> lock mode between sets.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>Spotify-Safe Mechanical Acoustics</h4>
      <p>5 bundled PCM <code>.wav</code> cues wired through <code>expo-audio</code> with <code>mixWithOthers</code> and <code>playsInSilentMode: false</code> — <strong>never pausing or ducking your music</strong> — paired with <code>70 ms</code> gated native haptics.</p>
    </td>
    <td width="50%" valign="top">
      <h4>0% Idle CPU / GPU Discipline</h4>
      <p>Every screen is <strong>100% still at rest</strong>. Thermal-sleeping Skia acoustic waves and Reanimated 4.7 springs unregister completely the millisecond motion settles or the app backgrounds.</p>
    </td>
  </tr>
</table>

---

## The 6 Coupled-Physics 2.5D Equipment Rigs

Every exercise in HAKI's catalog is deterministically classified by `src/domain/equipmentRig.ts` into **6 hardware-grade 2.5D rigs** rendered inside a fixed, non-jumping `134 dp` recessed instrument bay (`react-native-svg` + `Reanimated 4.7` UI-thread springs):

<div align="center">
  <img src="docs/readme/rigs-blueprint.svg" alt="HAKI 6 Coupled-Physics 2.5D Hardware Equipment Rigs" width="100%" />
</div>

<details>
<summary><strong>Inspect Physics &amp; Worst-Case Containment Specs for All 6 Archetypes</strong></summary>

| Archetype | Coupled Spring Mechanics | Hard Worst-Case Caps &amp; Unit Honesty |
| :--- | :--- | :--- |
| **1. Olympic &amp; Specialty Barbells** | IPF plates slide onto sleeves with impact recoil → coupled quadratic Bézier shaft sag &amp; elastic whip → brass collars clamp flush | Max `6` physical plates/sleeve + `×N` badge up to `500 kg`; authentic `45/35/25/10/5/2.5 lb` US plates (zero `44.09 lb` drift) |
| **2. Selectorized Cable Stack** | 3-phase crimson T-pin (*extract → glide → snap*), rotating spoked pulley, brass micro-adder drop, upper-stack air-gap lift on `Log Set` | Zoomed 5–6 chunky milled steel plates (`≥ 10 dp` legible engraved numerals); clamped `liftY` never collides with overhead pulley |
| **3. Pro Dumbbell Pair** | Continuous clamped head diameter, width, knurled handle gauge &amp; engraved end-cap numerals; center clink-recoil on `Log Set` | Strictly clamped spacing so left &amp; right bells never overlap or clip edges even at `120 kg / hand` |
| **4. 45° Plate-Loaded Sled** | Twin angled chrome guide rails, footplate carriage sag under load, up to 5 plates sliding onto the `29°` horn, diagonal press stroke | Carriage travel strictly bounded inside rail stops (`40 kg`–`450 kg`) |
| **5. Weighted Dip Belt** | Calm `Bodyweight only` state at `0`; hanging plates elongate steel chain &amp; oscillate on a damped physical pendulum | Up to `4` vertical plates; pendulum strictly clamped to `±14°` |
| **6. Competition Kettlebell** | Sculpted matte cast-iron bell, arched steel handle, IPF color collar band &amp; weighted base rock | Clamped radius scaling across full cast-iron range |

</details>

---

## Three-State Skia Studio Anatomy

> Switch your GitHub appearance between **Dark** and **Light** mode to see the actual bundled studio plates below automatically adapt between **Dark Carbon** and **Daylight Paper**.

<table>
  <tr>
    <td width="27%" align="center" valign="middle">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="src/assets/anatomy/front_dark.png" />
        <source media="(prefers-color-scheme: light)" srcset="src/assets/anatomy/front_light.png" />
        <img src="src/assets/anatomy/front_dark.png" alt="HAKI Studio Anatomy — Front View" width="165" />
      </picture>
      <br />
      <sub><code>FRONT · 0°</code></sub>
    </td>
    <td width="27%" align="center" valign="middle">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="src/assets/anatomy/back_dark.png" />
        <source media="(prefers-color-scheme: light)" srcset="src/assets/anatomy/back_light.png" />
        <img src="src/assets/anatomy/back_dark.png" alt="HAKI Studio Anatomy — Back View" width="165" />
      </picture>
      <br />
      <sub><code>BACK · 180°</code></sub>
    </td>
    <td width="46%" valign="top">
      <h4>Zero-Paint Fresh Policy &amp; Optical Fiber Blending</h4>
      <p>Built on <code>@shopify/react-native-skia</code> with preloaded <code>0 ms</code> Front ↔ Back inertial drag flips, <code>&lt;Mask mode="alpha"&gt;</code> silhouette clipping, and exact normalized <code>240 × 460</code> <code>SkPath.contains()</code> hit-testing.</p>
      <p>
        <img src="https://img.shields.io/badge/FRESH_%E2%89%A5_85%25-Untouched_Sculpture-5E6168?style=flat-square" alt="Fresh" /><br />
        <strong>100% neutral studio figure</strong> — zero artificial green paint over untrained muscles.
      </p>
      <p>
        <img src="https://img.shields.io/badge/RECOVERING_50%E2%80%9384%25-%23D87E45-D87E45?style=flat-square" alt="Recovering" /><br />
        Warm terracotta composited with luminance-preserving <code>BlendMode.Color</code> + whisper <code>softLight</code>.
      </p>
      <p>
        <img src="https://img.shields.io/badge/FATIGUED_%3C_50%25-%23D64550-D64550?style=flat-square" alt="Fatigued" /><br />
        Deep editorial crimson with crisp <code>≤ 1.0</code> edge feathering — zero muddy <code>multiply</code> shadow soot.
      </p>
    </td>
  </tr>
</table>

---

## Real Codebase Proof: Zero-LLM Note Parser

No cloud AI, no API keys, no latency. `src/domain/textImport/` parses messy real-world phone notes (typos, missing `×` symbols, `2+rir`, `failure`, inline `2 sets`, and conversational unilateral notes) **100% offline** — backed by mandatory **Preview → Edit → Approve** and **lossless `Undo Import`** restoring overwritten baselines.

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>Raw Messy Phone Note (Actual Unit Test Fixture)</h4>

```text
peck deck fly
35kg 10 rep 2+rir
35kg 10 rep 2+rir
lat pulldown close grip
40 kg 12 rep 1rir
40kg 10 rep failure
machine shoulder press
20 kg 10 rep 2rir
20 kg 9 rep failure
leg extension
50 kg 15 rep 2 rir
50 kg 15 rep 1 rir
seated leg curl
35 kg 10 rep 2 rir
tricep rope pushdown
25 kg 10 rep 3 rir
25 kg 12 rep 1 rir
incline bench dumbbell curl
7.5 kg 12 reps 2 sets 1 rir
dumbell hammer curl
7.5 kg 18 reps counting both hands or 9 each 2 sets
```

    </td>
    <td width="50%" valign="top">
      <h4>Deterministic Offline Output (<code>8 exercises · 15 sets</code>)</h4>

| Matched Exercise | Sets | Weight × Reps | Effort / Notes |
| :--- | :---: | :--- | :--- |
| **Pec Deck Fly** | `2` | `35 kg × 10` | `RIR 2` |
| **Close-Grip Lat Pulldown** | `2` | `40 kg × 12`, `10` | `RIR 1` · `Failure` |
| **Machine Shoulder Press** | `2` | `20 kg × 10`, `9` | `RIR 2` · `Failure` |
| **Leg Extension** | `2` | `50 kg × 15` | `RIR 2` · `RIR 1` |
| **Seated Leg Curl** | `1` | `35 kg × 10` | `RIR 2` |
| **Tricep Rope Pushdown** | `2` | `25 kg × 10`, `12` | `RIR 3` · `RIR 1` |
| **Incline Dumbbell Curl** | `2` | `7.5 kg × 12` | Expanded `2 sets` · `RIR 1` |
| **Dumbbell Hammer Curl** | `2` | `7.5 kg × 9/arm` | Unilateral note preserved |

<sub>Also supports <strong>Strong / Hevy / FitNotes CSV</strong> imports across <em>Starting Baselines</em>, <em>Past History</em>, and <em>Forgot My Phone</em> modes.</sub>

    </td>
  </tr>
</table>

---

## Machined 4-Level Depth System

Zero glassmorphism blurs. Zero flat generic dark boxes. Every surface sits on a disciplined **4-level physical elevation scale** across **Dark Carbon** and **Daylight Paper** (switching smoothly via circular Skia `WavefrontThemeReveal` with explicit `SkImage.dispose()` VRAM cleanup):

| Level | Architectural Role | Dark Carbon | Daylight Paper | Surface Material |
| :---: | :--- | :---: | :---: | :--- |
| **L0** | Deep Canvas &amp; Safe Scrim | ![#0D0E10](https://img.shields.io/badge/%230D0E10-0D0E10?style=flat-square) | ![#F1EDE4](https://img.shields.io/badge/%23F1EDE4-F1EDE4?style=flat-square) | Opaque matte ground + `insets.top` status scrim |
| **L1** | Machined Card Body | ![#151619](https://img.shields.io/badge/%23151619-151619?style=flat-square) | ![#FAF8F4](https://img.shields.io/badge/%23FAF8F4-FAF8F4?style=flat-square) | Vertical sheen gradient + `1 dp` specular lip + hairline |
| **L2** | Elevated Sheet &amp; Thumb | ![#1C1E22](https://img.shields.io/badge/%231C1E22-1C1E22?style=flat-square) | ![#FFFFFF](https://img.shields.io/badge/%23FFFFFF-FFFFFF?style=flat-square) | Layer `9998` root-portal sheets &amp; gliding rail thumbs |
| **L3** | Carved Recessed Well | ![#090A0C](https://img.shields.io/badge/%23090A0C-090A0C?style=flat-square) | ![#E3DDD1](https://img.shields.io/badge/%23E3DDD1-E3DDD1?style=flat-square) | Top inner shadow gradient + subtle bottom catch lip |
| **CTA** | Tier-1 Primary Action | ![#F3F1EA](https://img.shields.io/badge/%23F3F1EA-F3F1EA?style=flat-square) | ![#141518](https://img.shields.io/badge/%23141518-141518?style=flat-square) | Machined `14–16 dp` hardware geometry (max 1 per view) |
| **Sage** | Earned Sets &amp; PRs | ![#5E9474](https://img.shields.io/badge/%235E9474-5E9474?style=flat-square) | ![#2F6D4F](https://img.shields.io/badge/%232F6D4F-2F6D4F?style=flat-square) | Earned completion &amp; milestones strictly `≤ 12%` area |
| **Crimson** | Destructive &amp; Fatigue | ![#DF525B](https://img.shields.io/badge/%23DF525B-DF525B?style=flat-square) | ![#B83B42](https://img.shields.io/badge/%23B83B42-B83B42?style=flat-square) | Isolated destructive actions &amp; fatigued muscles |

> [!NOTE]
> **Splash-Gated Bundled Typography (Zero Cold-Start Font Swap):**
> All 11 static upright `.ttf` cuts load before `SplashScreen.hideAsync()` clears — **`Fraunces`** *(Editorial Display)* · **`Inter`** *(Interface Sans)* · **`JetBrains Mono`** *(Strict `tabular-nums` Telemetry)*.

---

## Hexagonal Architecture &amp; Year-3 Telemetry

Both the **Flagship Native App (`./mobile`)** and the **Web/PWA Reference App (root)** execute **one byte-for-byte identical pure TypeScript domain core** verified against Year-3 athlete scale (`1,500` workouts · `22,500` sets):

<div align="center">
  <img src="docs/readme/architecture-blueprint.svg" alt="HAKI Hexagonal Architecture and Year-3 Stress Benchmarks" width="100%" />
</div>

<details>
<summary><strong>Explore Complete Repository Map (click to expand)</strong></summary>

```text
mxoHaki/
├── docs/readme/                      # Custom theme-adaptive SVG visual blueprints
├── mobile/                           # Flagship Native App (Expo SDK 58 / RN 0.88.2 Fabric)
│   ├── assets/
│   │   ├── anatomy/                  # 4 bundled studio PNG plates (front/back × dark/light)
│   │   ├── audio/                    # 5 bundled PCM .wav mechanical cues
│   │   └── fonts/                    # 11 static upright Fraunces, Inter & JetBrains Mono .ttf cuts
│   ├── src/
│   │   ├── domain/                   # Verbatim pure TypeScript brain (0 DOM · 0 React · 0 SQLite)
│   │   ├── data/                     # expo-sqlite WAL v5, migrations, .haki v4 vault & raw rescue
│   │   ├── state/                    # Zero-DOM Zustand stores (activeSession, preferences, sheet)
│   │   ├── native/                   # Expo 58 adapters (audio, haptics, OO files, rest timer, backup)
│   │   ├── theme/                    # 4-level Dark Carbon & Daylight Paper depth tokens
│   │   ├── motion/                   # Reanimated 4.7 springs, thermal Skia waves, Wavefront reveal
│   │   ├── kit/                      # MachinedCard, RecessedWell, TactileButton, ScrubbableRail,
│   │   │                             # FlywheelStepper, OdometerNumber, PhysicsSheet, SwipeableRow
│   │   ├── instruments/              # 6-Archetype KineticEquipmentRig & 3-State SculptedAnatomyStage
│   │   ├── screens/                  # Onboarding, Train, PreWorkout, ActiveLogger, Finish,
│   │   │                             # Programs, SplitBalance, History, Detail, Poster, Import, Settings
│   │   ├── navigation/               # Zero-flash 3-tab dock & Layer 9998 root-portal overlay host
│   │   └── __tests__/                # 85 automated domain, Year-3 stress, native & screen tests
│   └── App.tsx                       # Font-gated splash handoff + RootErrorBoundary + Layer Cake
└── src/                              # Finalized Web / PWA Reference Prototype (Vite + React)
```

</details>

---

## Quick Start

> [!TIP]
> Requires **Node.js `20+`** and **npm**. For physical phone testing with full Skia GPU shaders and native hardware haptics, build a preview APK via EAS (`eas build -p android --profile preview`) or `npx expo prebuild --platform android`.

<table>
  <tr>
    <td width="55%" valign="top">
      <h4>Native Mobile App (<code>./mobile</code>)</h4>

```bash
cd mobile
npm install

# Strict TypeScript 6 check + full 85-test suite
npx tsc --noEmit
npm run test:all

# Launch Expo Metro bundler
npx expo start
```

Press <kbd>a</kbd> for Android or <kbd>i</kbd> for iOS Simulator.
    </td>
    <td width="45%" valign="top">
      <h4>Web / PWA Reference (Root)</h4>

```bash
npm install

# Launch local Vite dev server
npm run dev

# Production type-check & build
npx tsc --noEmit
npm run build
```

Ideal for instant desktop &amp; mobile browser inspection.
    </td>
  </tr>
</table>

---

## Five Non-Negotiable Native Laws

> [!IMPORTANT]
> Every module inside `./mobile` enforces five production native engineering invariants:
>
> 1. **Zero Unwrapped Android `<Modal>`** — All sheets mount inside the Layer `9998` root portal under `<GestureHandlerRootView>` with unified Android `BackHandler` routing (preventing silent Gesture Handler lockouts).
> 2. **Strict Reanimated 4 Split-Node Rule** — Layout/entering/exiting transitions never share the same `<Animated.View>` as `useAnimatedStyle` transforms or opacity.
> 3. **Byte-for-Byte Portable Domain Core** — `mobile/src/domain/` stays 100% free of DOM, React, and SQLite APIs with injected `ClockPort` and pure-TS FIPS 180-4 SHA-256.
> 4. **Honest Data Always** — Weighted exercises never default to `Bodyweight`, imperial mode displays authentic `45 / 35 / 25 / 10 / 5 / 2.5 lb` plates (never `44.09 lb`), and Fresh (`≥ 85%`) muscles never wear green paint.
> 5. **Crash-Proof Local Vault** — Multi-table writes run in serialized exclusive SQLite transactions, schema upgrades snapshot `.db` files first, and `RootErrorBoundary` exports raw SQLite `.db` emergency rescues independently of UI state.

<br />

<div align="center">

<sub>Designed and engineered for lifters who care about every kilogram, every millisecond, and every pixel.</sub>
<br /><br />
<a href="#top">↑ Back to top</a>

</div>
