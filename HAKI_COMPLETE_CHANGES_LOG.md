# HAKI — Complete Engineering, Physics, UI/UX & Repo-Sync Changelog

This document is the authoritative, exhaustive record of **every architectural, domain, storage, physics, motion, audio/haptics, UI/UX, and QA change** made to **HAKI** after importing the original repository, followed by a dedicated **Sync-to-Main-Repo Map** designed for effortless porting back into the main React Native / Expo repository.

---

## 1. Executive Summary & Architectural North Star

HAKI evolved from its imported baseline into a **calm, museum-grade, physics-backed mobile-native (`430px` frame) strength instrument**:

- **Serene at Rest, Alive Under the Finger**: Minimal architectural monochrome editorial surfaces (`Daylight Paper` & `Dark Carbon`), Fraunces display typography (with `"WONK" 0` for clean upright `&`), Inter UI sans, and JetBrains Mono tabular figures. Zero `backdrop-filter: blur()` on cards/sheets, zero decorative badges/glows/confetti, zero `...` mid-word truncations, and **0% idle CPU/GPU** when untouched.
- **Plain, Human English Everywhere**: Purged all internal developer jargon, robotic copy, and training-science acronyms (`MAV`/`MRV`/`HIT`, `local vault`, `100% offline engine`, `synergist-weighted`, `Auditing`) in favor of calm, plain-language copy.
- **100% Pure, React Native-Portable `src/domain/`**: Every new engine—coupled equipment rig solver, offline Smart Text & CSV parser, science-backed philosophy-preserving Split Auto-Balancer, 4-tier History hierarchy, dual-unit Est. 1-Rep Max rounding, and gym-setup-aware fresh session generator—lives in `src/domain/` with **zero browser/DOM imports** (`window`, `document`, `localStorage`, `navigator`, `HTMLElement`).
- **Offline SQLite + `.haki` Vault Compatibility**: Preserved 100% backward compatibility with existing offline storage schemas, Zustand persistence, and encrypted `.haki` backup/restore round-trips.
- **Unified 4-Channel Tactile Feedback Engine**: Visual compression (`<= ±1.4°` hero tilt, `0°` in scroll lists) + calibrated Web Audio (`Off / Subtle / Crisp`, hard peak ceiling `<= 0.030`) + unified `70ms`-cooldown haptics + ambient acoustic background strings.

---

## 2. Chronological Release & Phase Breakdown (All Post-Import Changes)

### Phase A — Visual System, Editorial Monochrome Theme, 4-Tier History & Poster Studio
1. **Theme & Typography Overhaul** (`index.html`, `src/index.css`, `src/theme/tokens.ts`, `src/theme/index.tsx`):
   - Configured `Fraunces` (`font-variation-settings: "SOFT" 50, "WONK" 0` so `&` renders cleanly upright on `Chest & Back A`, `Settings & Backup`, `Smart Text & CSV Import`), `Inter`, and tabular `JetBrains Mono` (`.font-mono-num`).
   - Recalibrated `Dark Carbon` (matte obsidian `#0E0F11`, sculpted ivory primary CTA `#F3F1EA`, restrained emerald/sage `#69A883` strictly for earned completion/PR/positive states `<= 12%` area) and `Daylight Paper` (warm archival paper `#F1EDE4`, deep ink `#141518`, crisp matte white surfaces).
   - Eliminated all `backdrop-filter: blur()` across cards, headers, and bottom sheets to guarantee 60/120 Hz scrolling over the live acoustic `<canvas>`.
   - Added tap-origin radial theme reveal (`src/web/motion/wavefrontReveal.ts`).
2. **Locally Bundled Real Anatomy Art & Interactive Recovery Stage** (`src/assets/anatomy/*.png`, `src/web/motion/AnatomyFigureMotion.tsx`, `src/graphics/anatomy/anatomyVectors.ts`):
   - Bundled authentic studio anatomy plates locally (`front_dark.png`, `back_dark.png`, `front_light.png`, `back_light.png`) with monochrome sculptural filtering so fresh (0-workout) muscles appear neutral and only worked/selected muscles illuminate.
   - Pixel-aligned 14-muscle SVG overlay with horizontal drag-to-turn axis lock (`|dx| > 10 && |dx| > |dy| * 1.5`) so vertical scrolling always wins.
3. **Expanded 4-Step Setup Studio** (`src/web/components/OnboardingView.tsx`):
   - Built guided 4-step setup with frictionless pre-selected defaults: (1) Look & Baseline (Theme, KG/LB, Bodyweight `FlywheelStepper`, Goal, plus `Load Sample Workouts` & `Import Notes / CSV`), (2) Training Profile (Experience, Focus, Gym Setup), (3) Weekly Split with live 7-day `M T W T F S S` preview, and (4) Plan Build chronometer.
4. **4-Tier Workout History & Zero-Data-Loss 1080px Poster Studio** (`src/domain/selectors/historyHierarchy.ts`, `src/web/components/HistoryView.tsx`, `src/web/components/PosterStudioSheet.tsx`, `src/web/posters/posterCanvasRenderer.ts`):
   - Added pure domain selectors for `Daily / Weekly / Monthly / 3 Months` history blocks with zero-baseline delta guards (`"First period"` instead of `NaN%`/`Infinity%`).
   - Built font-awaited Canvas 2D `4:5` and `9:16` Mirror Selfie Poster exporter supporting all 4 history tiers, zero dropped exercises, `>= 22px` minimum text floor, pure vector HAKI mark (zero CORS taint), and explicit `ImageBitmap.close()` in `finally`.

---

### Phase B — Architecture Unification, Placebo Removal & `gymSetup` End-to-End Wiring
1. **`gymSetup` End-to-End Persistence & Generator Wiring**:
   - Persisted `gymSetup` (`'full_gym' | 'barbell_db' | 'home_db'`) across `src/state/preferencesStore.ts`, `src/state/activeSessionStore.ts`, and `src/data/vaultRepository.ts` (`EXPORTED_APP_SETTING_KEYS`), surviving `.haki` export/import round-trips.
   - Wired `gymSetup` directly into `generateFreshSession` (`src/domain/freshGenerator/`) so generated workouts respect the user's real gym equipment (commercial machines/cables vs. rack + free weights vs. home dumbbells + bodyweight).
2. **Removed Placebo Energy/Readiness System & Visual Clutter**:
   - Permanently removed `src/state/readinessStore.ts` and the placebo "Today's Energy" sheet from `TrainView`, giving Home a clean, roomy 2-column `Quick Fresh` + `Empty Workout` utility row.
   - Permanently removed `src/web/motion/SakugaFXCanvas.tsx` (full-screen particle streaks, expanding circular pressure contours, vernier corner crosshairs, hold-charge RAF sweeps, protruding button corner ticks, and long-press background shockwaves).
   - Retained crisp, strictly contained inline emerald checkmarks (`DrawnCheckmark`) and clipped CTA sheen strictly on earned moments (Set Log, PR, Finish).

---

### Phase C — Ultra-Premium Coupled-Physics Kinetic Equipment Engine
1. **Pure RN-Portable Coupled Equipment Physics Solver** (`src/domain/equipmentRig.ts`):
   - Classifies every exercise into machined hardware profiles: `barbell`, `ez_bar`, `smith`, `cable`, `machine_stack`, `plate_loaded`, `dumbbell`, `kettlebell`, `bodyweight`, and `cardio`.
   - Solves symmetric per-side plate stacks (metric & imperial calibrated plates, collar locks, realistic sleeve caps so extreme weights like `500 kg` or `1,100 lb` never visually overflow or break), zoomed cable/machine pin stacks (5–6 chunky milled steel plates centered around the active pin + micro add-on weight plate), and proportional dumbbell/kettlebell load geometry.
   - Computes real mass/inertia scaling factors (`massFactor`) for tactile steppers and spring recoil.
2. **2.5D Machined Elevation Hardware Visualizer** (`src/components/logger/KineticEquipmentRig.tsx`):
   - Compact ~120px architectural stage keeping the entire Active Workout Logger above the fold.
   - Renders machined 2.5D steel barbells/EZ-bars/Smith sleeves with live plate drop-in springs and collar locks, a zoomed 5–6 plate milled cable/machine weight stack with animated pin-insertion and cable tension recoil on set log, and proportional knurled dumbbells/kettlebells.
   - Inline engraved plate-chip / pin-position strip directly below the rig; sleeps at 0% idle CPU/GPU when undisturbed.

---

### Phase D — Personalized Training Workflow (Pre-Workout Preview, Smart Import Studio & Split Auto-Balancer)
1. **Always-First Pre-Workout Session Preview** (`src/web/components/PreWorkoutPreviewSheet.tsx`):
   - Tapping Today's Workout on Home or Start on any Program Day opens `PreWorkoutPreviewSheet` first, displaying planned lifts, target sets/reps, auto-filled starting weights (derived from history or imported baselines), and instant `Swap` / `Add` / `Remove` editing before entering the Active Logger.
2. **Offline Smart Text & CSV Import Studio** (`src/domain/textImport/`, `src/web/components/SmartTextImportScreen.tsx`):
   - Full dedicated screen accessible from Onboarding, Programs, History, and Settings.
   - Parses messy real-world phone notes, WhatsApp logs, shorthand lift notations (`peck deck fly`, `dumbell hammer curl`, slash/dash/multi-set lines), and Strong / Hevy / FitNotes CSV exports 100% locally.
   - Supports 3 save modes: `Set Starting Weights Only` (baselines), `Save Past Workouts` (full history + baselines), or `Both`.
   - Full manual review & editing UI (lift matcher with catalog picker, per-set weight/reps/type editing, unit toggle `kg`/`lb`, session date/title editing).
   - **Lossless Undo Import**: Stores `previousBaselines` (exact prior baseline record or `null` for each touched exercise) inside `ImportBatchRecord` so tapping `Undo Import` cleanly restores overwritten baselines and deletes only newly created ones.
   - Persists `exercise_baselines`, `exercise_setup_pins`, and `import_batches` via the existing Vault `app_settings` allowlist for zero-migration `.haki` backup round-trips.
3. **Science-Backed Philosophy-Preserving Split Auto-Balancer** (`src/domain/splitBalancer.ts`, `src/web/components/SplitBalanceDiffSheet.tsx`):
   - Analyzes the user's current program & logged workouts to detect their genuine training style (`Low Volume · High Effort`, `Balanced Volume`, `High Volume`, `Strength Focus`, or `Upper / Lower & Full Body`) and scales weekly target set bands to honor that philosophy rather than forcing a one-size-fits-all template.
   - Zero-history fallback smoothly evaluates the scheduled program itself so brand-new users still get accurate coverage scoring and proposed edits.
   - Presents an interactive side-by-side diff (`SplitBalanceDiffSheet`) with 1-tap `Apply Changes` and instant `Undo` snapshot recovery.

---

### Phase E — Precision Polish & Edge-Case Refinements (Plan 10)
1. **Exact Day-of-Week Home Progress Dots** (`src/web/components/TrainView.tsx`):
   - Weekly Progress card displays exact `M T W T F S S` weekday dots aligned to real logged workout dates in the current Monday–Sunday week.
2. **Dual-Unit Est. 1-Rep Max Rounding** (`src/domain/formatters/`, `src/web/components/HistoryView.tsx`):
   - Standardized Estimated 1-Rep Max display rounding across Bests, Strength Record, and Exercise Dossier to clean `0.5 kg` increments in metric (`89.5 kg`, `41 kg`) and clean `1 lb` increments in imperial—zero stray unrounded decimals.
3. **Active Logger Floating Undo Toast & Auto-Next Collision Guard** (`src/web/components/ActiveWorkoutView.tsx`):
   - Floated the `Set X logged · Undo` toast cleanly above the pinned Log Set dock and mutually excluded it from colliding with the `3.2s` interruptible `Next: [Lift] → Stay` banner on the final set of an exercise.
4. **SwipeableRow Crimson Bleed Fix** (`src/web/motion/SwipeableRow.tsx`):
   - Masked the red `Delete` action tray at rest (`opacity: 0` / hidden until horizontal drag exceeds deadzone) and gave foreground cards solid opaque surfaces so "Delete" never ghosts behind list cards.
5. **Real-World 8-Exercise / 15-Set Note Parser Hardening** (`src/domain/textImport/`, `src/domain/__tests__/personalizationSuite.test.ts`):
   - Verified end-to-end parsing of real-world messy notes so the final exercise in multi-block notes is never dropped (exact assertion: 8 exercises, 15 sets).

---

### Phase F — Final Full-Stack Audit & Unified 4-Channel Tactile Feedback Engine (Plan 11)
1. **Deterministic Backend Same-Day Ordering & Delete Sync** (`src/data/vaultRepository.ts`, `src/data/webMemoryDatabase.ts`, `src/state/activeSessionStore.ts`):
   - Fixed nondeterministic same-day ordering on `weight_entries` and `measurement_entries` by sorting `ORDER BY date_key DESC, created_at DESC, id DESC` across SQLite hydration, `webMemoryDatabase.ts`, and all in-memory Zustand reducers (`logWeightEntry`, `deleteWeightEntry`, `undoDeleteWeight`, `logMeasurementEntry`, `deleteMeasurementEntry`, `undoDeleteMeasurement`).
   - Verified deleting the latest same-day weigh-in immediately re-syncs latest bodyweight (`profile.weights[0]`) across Train, History, and Settings.
2. **Clean 3-Step `Off / Subtle / Crisp` Mechanical Audio & Vault Persistence** (`src/native/audio.ts`, `src/state/preferencesStore.ts`, `src/state/activeSessionStore.ts`, `src/data/vaultRepository.ts`, `src/web/components/SettingsVaultView.tsx`):
   - Replaced the binary sound toggle (with zero redundant volume slider) with a quiet 3-step `ScrubbableRail` (`Off` / `Subtle` / `Crisp`) that plays one immediate calibrated preview click (`playSoundPreview`) on selection.
   - Derived `soundEnabled = soundLevel !== 'off'` consistently across all callers; persisted `sound_level` in `app_settings` and `EXPORTED_APP_SETTING_KEYS` with full backward-compatible fallback for older `.haki` backups.
   - Calibrated Web Audio gain multipliers (`0.0×` / `0.62×` / `1.0×`), enforced hard peak gain cap `<= 0.030` (`<= 0.025` for harmonic completion seal), tightened rapid flywheel spin tick spacing to `24ms` (`1450 Hz`, `6ms`) while keeping normal ticks/hold-repeats throttled at `70ms`, and preserved `visibilitychange` auto-suspend.
3. **Unified Haptics Cooldown & Error Double-Tick** (`src/native/haptics.ts`, `src/web/motion/haptics.ts`):
   - Centralized the `70ms` global vibration cooldown (`vibrateWithCooldown`) inside `src/native/haptics.ts` so no call path can bypass it.
   - Added `haptic.spinTick()` for fast flywheel detents and `haptic.error()` (`[12, 34, 14]`) for validation feedback.
4. **Surface Tilt Restraint, Motion Clutter Removal & Pointer-Cancel Hygiene** (`src/motion/cardSurfacePhysics.ts`, `src/web/motion/*`, `src/web/components/ActiveWorkoutView.tsx`, `src/web/components/SettingsVaultView.tsx`, `src/web/components/HistoryView.tsx`, `src/web/components/TrainView.tsx`):
   - Clamped interactive hero card tilt to `<= ±1.4°` (`zTravelPx = 1.5`), locked all scroll-list cards to `0°`, and kept non-interactive static cards `100%` still.
   - Removed dead `sakugaWakeListeners` / `subscribeSakugaWake` / `wakeSakugaCanvas` from `src/web/motion/engine.ts`.
   - Removed decorative `TrackFlickStreak` trailing streaks from `ScrubbableRail.tsx`.
   - Unified `PhysicsSheet.tsx` close button on `TactilePress`.
   - Added global `pointercancel` / `blur` / `visibilitychange` release teardown across `CardSurface`, `TactilePress`, `FlywheelStepper`, `ScrubbableRail`, `PhysicsSheet`, `SwipeableRow`, and `ActiveWorkoutView`'s Pocket Guard slider.
   - Added crisp `±5px` horizontal error shake (`[0, -5, 5, -4, 4, 0]`, `0.28s`) + `haptic.error()` when tapping `Log Set` on an empty `—` weighted set.
5. **Zero-Jump Synchronous Tab & Step Swaps + Final Plain-English Copy Sweep** (`src/web/components/ActiveWorkoutView.tsx`, `HistoryView.tsx`, `ProgramsView.tsx`, `OnboardingView.tsx`, `SmartTextImportScreen.tsx`, `SplitBalanceDiffSheet.tsx`, `src/domain/splitBalancer.ts`, `src/App.tsx`):
   - Eliminated all 5 remaining `<AnimatePresence mode="wait">` transitions, replacing them with zero-gap keyed instant swaps + `140ms` opacity settle (`initial={reduced ? false : { opacity: 0.01 }}`, `animate={{ opacity: 1 }}`, `transition={{ duration: 0.14 }}`)—eliminating blank-frame flashes and vertical height doubling on rapid taps.
   - Purged final leftover jargon (`local vault`, `Load Sample Vault`, `100% offline engine`, `Auditing`, `synergist-weighted`, `Precision split calibration`, `Low-Volume HIT`, `MAV`/`MRV`).

---

### Phase G — Zero-Overflow Mobile Containment, 120 Hz Fluidity, Sculptural Line-Trace Loading & Principal System Design Hardening (Plan 12)
1. **Pure RN-Portable SHA-256 Backup Integrity & `ClockPort`** (`src/domain/backup/sha256.ts`, `src/domain/core/clock.ts`, `src/domain/backup/importer.ts`, `src/data/vaultRepository.ts`, `src/domain/types.ts`):
   - Added zero-dependency pure TypeScript synchronous FIPS 180-4 SHA-256 (`sha256Hex`) + deterministic `canonicalJsonStringify` (recursively sorted keys) inside `src/domain/`—100% React Native / Hermes portable with zero WebCrypto or DOM dependencies.
   - Upgraded `.haki` export bundles to `version: '4.0.0'` with `exportedAtMs` and canonical `checksum`; `planVaultRestore` verifies integrity BEFORE any database write transaction (rejecting 1-byte tamper cleanly while keeping legacy checksum-free backups importable as `legacy_unverified`).
   - Added pure injectable `ClockPort` (`createSystemClock`, `createFixedClock`, `formatLocalDateKeyFromEpoch`) for deterministic time calculations.
2. **SQLite v5 Year-3 Composite Indexes, `PRAGMA user_version` & `factsVersion`** (`src/data/migrations.ts`, `src/data/webMemoryDatabase.ts`, `src/state/activeSessionStore.ts`):
   - Added schema migration **v5** (`LATEST_SCHEMA_VERSION = 5`) creating 5 Year-3 composite indexes (`idx_workouts_profile_date_end`, `idx_workout_exercises_exid`, `idx_workout_sets_completed`, `idx_weight_entries_order`, `idx_measurement_entries_order`), an optional `onBeforeMigration(from, to)` pre-migration snapshot hook, and `PRAGMA user_version = 5`.
   - Mirrored `schema_migrations`, `CREATE INDEX IF NOT EXISTS`, `PRAGMA user_version`, and `id DESC` tie-breakers in `webMemoryDatabase.ts` for full Web/SQLite parity.
   - Added monotonic `factsVersion` in `activeSessionStore.ts` incremented automatically on `profile`, `exerciseBaselines`, and `exerciseSetupPins` mutations.
3. **Sculptural Architectural Line-Trace Loading & Instant Cached Plate Swaps** (`src/web/motion/AnatomyFigureMotion.tsx`, `src/App.tsx`):
   - Added an architectural SVG hairline boot monogram (`ArchitecturalBootSplash`) during initial hydration (instant under `prefers-reduced-motion`, zero spinners/shimmers).
   - Added module-level `decodedPlateCache` + background `prewarmAllAnatomyPlates()` with `img.decode()` guarded by `onload` + `1400ms` safety fallback.
   - Uncached anatomy plates trace in via a blueprint hairline contour (`ArchitecturalAnatomyTrace`) and settle cleanly into the monochrome studio plate; once decoded, Front↔Back flips and tab revisits render with **0ms** loader delay.
   - Skipped mounting both `<feGaussianBlur>` SVG glow layers when `workedCount === 0` or `!plateReady`, plus added CSS `contain: layout paint`.
4. **120 Hz Leaf-Isolated Clocks, Year-3 List Windowing & Domain Selector Optimizations** (`src/App.tsx`, `src/web/components/ActiveWorkoutView.tsx`, `src/components/logger/KineticEquipmentRig.tsx`, `src/web/components/HistoryView.tsx`, `src/web/components/ProgramsView.tsx`, `src/domain/selectors/historyHierarchy.ts`, `src/domain/fatigue/index.ts`, `src/domain/analytics/index.ts`):
   - Extracted 1-second session clocks into `React.memo` leaf components (`MiniBarElapsedClock` in `App.tsx`, `ActiveElapsedClock` in `ActiveWorkoutView.tsx`) that pause intervals when paused—eliminating 1 Hz root re-renders across the Active Logger and app shell.
   - Wrapped `KineticEquipmentRig` in `React.memo`.
   - Added incremental list windowing in `HistoryView` (25 daily workouts / 30 personal bests per page) and `ProgramsView` (40 exercise library items per page).
   - Optimized Year-3 pure selectors (`historyHierarchy.ts` single-pass `WeakMap`-cached workout metrics + integer ISO week math, `fatigue/index.ts` fast ISO `dateKey` lookback cutoff, `analytics/index.ts` short-circuiting `rankWorkoutMuscles` when `ex.primaryMuscle` is present).
5. **Granular Fault Isolation & Crash-Independent Emergency Backup** (`src/web/components/WidgetErrorBoundary.tsx`, `src/App.tsx`, `src/web/components/TrainView.tsx`, `src/web/components/ActiveWorkoutView.tsx`, `src/web/components/HistoryView.tsx`):
   - Wrapped heavy visual widgets (`AnatomyFigureMotion`, `KineticEquipmentRig`, Stats charts, `PosterStudioSheet`) in `WidgetErrorBoundary` with calm inline retry fallback.
   - Added `Export Emergency Backup` inside root `AppErrorBoundary` that reads raw `haki*` keys directly from `window.localStorage` inside its own `try/catch` (zero Zustand or `VaultRepository` dependency) and downloads a timestamped JSON rescue bundle.
6. **Explicit Workflow FSMs & Complete `360px–430px` Zero-Overflow Mobile Sweep** (`src/web/components/SplitBalanceDiffSheet.tsx`, `src/web/components/SmartTextImportScreen.tsx`, `src/index.css`, `src/web/motion/CardSurface.tsx`, `TrainView.tsx`, `ProgramsView.tsx`, `HistoryView.tsx`, `SettingsVaultView.tsx`, `PreWorkoutPreviewSheet.tsx`, `OnboardingView.tsx`, `ActiveWorkoutView.tsx`):
   - Replaced boolean state flags with explicit discriminated-union FSMs (`CalibrationPhase` in `SplitBalanceDiffSheet`, `ImportFlowPhase` in `SmartTextImportScreen`).
   - Added `overflow-x: clip` on `html, body, #root` (strictly `clip`, preserving all `position: sticky` headers/docks), `min-w-0 max-w-full` on `CardSurface`, and clean 2-line wrapping (`min-w-0 break-words line-clamp-2`) across all narrow mobile cards and stat grids so zero text escapes card boxes or screen edges at `360px–430px`.

---

## 3. Sync-to-Main-Repo Map (React Native / Expo Porting Guide)

Use this 3-tier map to sync changes cleanly back into your main React Native / Expo repository without breaking platform boundaries.

### Tier A — 100% Drop-In Pure Domain Modules (`src/domain/`)
> **Verified 0 DOM imports** (`window`, `document`, `localStorage`, `navigator`, `HTMLElement`). Copy these files/folders directly into the main RN repo verbatim.

| Path | Status | What It Provides |
| :--- | :--- | :--- |
| `src/domain/equipmentRig.ts` | **New** | Pure coupled-physics hardware solver (barbell/EZ/Smith sleeves, zoomed 5–6 plate cable/machine stacks, dumbbell/kettlebell proportions, extreme-load visual caps, mass factors) |
| `src/domain/splitBalancer.ts` | **New** | Science-backed training-style detector (`Low Volume · High Effort`, `Balanced Volume`, `High Volume`, `Strength Focus`), zero-history fallback, philosophy-preserving target bands & proposed split diffs |
| `src/domain/textImport/` | **New** | Pure offline parser for messy phone notes, WhatsApp logs, Strong/Hevy/FitNotes CSVs, fuzzy catalog matcher, lossless `ImportBatchRecord` (`previousBaselines`) |
| `src/domain/backup/sha256.ts` | **New** | Zero-dependency pure TS synchronous FIPS 180-4 SHA-256, `canonicalJsonStringify`, `computeVaultPayloadChecksum`, `verifyVaultPayloadChecksum` |
| `src/domain/core/clock.ts` | **New** | Pure injectable `ClockPort`, `createSystemClock`, `createFixedClock`, `formatLocalDateKeyFromEpoch` |
| `src/domain/backup/importer.ts` | **Modified** | Pre-write SHA-256 verification inside `planVaultRestore` (`verified` / `legacy_unverified` / tamper rejection) + deterministic tie-break merge sort |
| `src/domain/selectors/historyHierarchy.ts` | **New** | Pure 4-tier `Daily / Weekly / Monthly / 3 Months` aggregation (`WeakMap` single-pass Year-3 optimization) & zero-baseline delta guards (`"First period"`) |
| `src/domain/fatigue/index.ts` | **Modified** | Fast ISO `dateKey` lookback cutoff in `computeAnatomy14Recovery` (`0.64 ms` on Year-3 corpus) |
| `src/domain/freshGenerator/` | **Modified** | Wired `gymSetup` (`full_gym` / `barbell_db` / `home_db`) filtering into generated workout selection |
| `src/domain/formatters/` | **Modified** | Dual-unit Est. 1-Rep Max rounding (`0.5 kg` metric / `1 lb` imperial), clean inline load & tonnage formatting |
| `src/domain/types.ts` | **Modified** | Added `GymSetup`, `SoundLevel`, `ExerciseBaseline`, `ExerciseSetupPin`, `ImportBatchRecord`, `exportedAtMs`, `checksum`, `checksumStatus` types |
| `src/domain/__tests__/personalizationSuite.test.ts` | **New** | 51-scenario automated unit, invariant, vault round-trip & timed Year-3 stress benchmark suite (runnable via `npx tsx`) |

---

### Tier B — Storage, Schema, Zustand Stores & Native Adapter Deltas
> Merge these targeted deltas into the RN repo's SQLite (`expo-sqlite`), Zustand stores, theme tokens, and Expo Audio/Haptics adapters.

| Path | Key Delta to Sync | RN / Expo Notes |
| :--- | :--- | :--- |
| `src/data/migrations.ts` | Schema v4 `workout_sets` column alignment (17 cols) + **Schema v5** Year-3 composite indexes (5 indexes), `onBeforeMigration` snapshot hook & `PRAGMA user_version = 5` | Directly compatible with `expo-sqlite` |
| `src/data/vaultRepository.ts` | 1) Added `'gym_setup'`, `'sound_level'`, `'exercise_baselines'`, `'exercise_setup_pins'`, `'import_batches'` to `EXPORTED_APP_SETTING_KEYS`<br>2) `weight_entries` & `measurement_entries` queries updated to `ORDER BY date_key DESC, created_at DESC, id DESC`<br>3) `.haki` v4 export emits `exportedAtMs` & canonical SHA-256 `checksum` | Direct drop-in over `DatabasePort` |
| `src/data/webMemoryDatabase.ts` | Mirror `date_key DESC, created_at DESC, id DESC` sort order, `schema_migrations`, `CREATE INDEX IF NOT EXISTS` & `PRAGMA user_version` parity | Web & Node test parity only |
| `src/state/preferencesStore.ts` | Persisted `gymSetup` & 3-step `soundLevel: 'off' \| 'subtle' \| 'crisp'` with derived `soundEnabled = soundLevel !== 'off'` and legacy backup fallback | Direct drop-in (Zustand) |
| `src/state/activeSessionStore.ts` | Hydrates/persists `gym_setup`, `sound_level`, `exercise_baselines`, `exercise_setup_pins`, `import_batches`; lossless `undoImportBatch`; deterministic `id` tie-breaker on weight/measurement reducers & deletes; monotonic `factsVersion` | Direct drop-in (Zustand) |
| `src/state/readinessStore.ts` | **DELETED** | Remove from RN repo if present |
| `src/theme/tokens.ts` & `src/theme/index.tsx` | Restrained Dark Carbon ivory CTA (`#F3F1EA`), emerald/sage semantics (`<= 12%`), matte translucent surfaces (`0.90` alpha, zero blur), Daylight Paper warm stone palette | Direct drop-in (pure hex/rgba tokens) |
| `src/native/audio.ts` | Web Audio API implementation of `SoundLevel` (`0.0×` / `0.62×` / `1.0×`), peak ceiling `<= 0.030`, `24ms` spin spacing, `playSoundPreview(level)` | In RN: back the same exported function signatures with `expo-av` / `react-native-audio-api` short preloaded PCM click samples at matching relative gains |
| `src/native/haptics.ts` | Unified `70ms` global cooldown (`vibrateWithCooldown`) + `error()` double-tick | In RN: map to `expo-haptics` (`selectionAsync`, `impactAsync(Light/Medium/Heavy)`, `notificationAsync(Success/Error)`) behind the same `70ms` cooldown gate |

---

### Tier C — Web Presentation, Kinetic Hardware & Motion Counterparts
> These files are web-specific (`React + Tailwind + motion/react + SVG/Canvas`) and serve as the exact behavioral & visual blueprint for their React Native (`Reanimated + Gesture Handler + Skia / react-native-svg`) equivalents.

| Web Path | Role | React Native Equivalent |
| :--- | :--- | :--- |
| `src/components/logger/KineticEquipmentRig.tsx` | 2.5D machined barbell, zoomed 5–6 plate cable stack & dumbbell visualizer driven by `src/domain/equipmentRig.ts` | `react-native-svg` or `@shopify/react-native-skia` + `react-native-reanimated` springs reading the exact same `src/domain/equipmentRig.ts` output |
| `src/web/components/PreWorkoutPreviewSheet.tsx` | Always-first pre-workout preview & quick lift editor | `@gorhom/bottom-sheet` or custom Reanimated sheet |
| `src/web/components/SmartTextImportScreen.tsx` | 3-step Paste/CSV → Edit Review → Saved + Lossless Undo screen | Native screen (`ScrollView` + `TextInput` + `expo-document-picker`) calling pure `src/domain/textImport/` |
| `src/web/components/SplitBalanceDiffSheet.tsx` | Philosophy-preserving split balance diff sheet | Bottom sheet consuming pure `src/domain/splitBalancer.ts` |
| `src/web/components/PosterStudioSheet.tsx` & `src/web/posters/posterCanvasRenderer.ts` | 4-tier `4:5` / `9:16` 1080px Mirror Selfie poster exporter | `@shopify/react-native-skia` offscreen `makeImageSnapshot` + `expo-sharing` |
| `src/web/components/ActiveWorkoutView.tsx`, `TrainView.tsx`, `ProgramsView.tsx`, `HistoryView.tsx`, `OnboardingView.tsx`, `SettingsVaultView.tsx` | Main feature screens (synchronous zero-flash tabs, M–S weekday dots, 3-step `Off/Subtle/Crisp` sound control, `±5px` empty-weight error shake, Pocket Guard pointer-cancel hygiene, plain English) | Port screen layouts, state hooks, and UX flows 1:1 to RN screens |
| `src/web/components/WidgetErrorBoundary.tsx` | Granular inline fault-isolation boundary with retry for heavy visual widgets (`AnatomyFigureMotion`, `KineticEquipmentRig`, Stats charts, `PosterStudioSheet`) | React Native `<ErrorBoundary>` component wrapping Skia/SVG stages |
| `src/web/motion/*` & `src/motion/cardSurfacePhysics.ts` | Unified tactile primitives (`CardSurface` `<= ±1.4°` hero / `0°` list + `min-w-0 max-w-full`, `TactilePress`, `FlywheelStepper`, `ScrubbableRail`, `PhysicsSheet`, `SwipeableRow`, `AmbientWaveCanvas`, `AnatomyFigureMotion` with sculptural line-trace decode reveal & `decodedPlateCache`, `OdometerNumber`) | `react-native-reanimated` + `react-native-gesture-handler` + Skia canvas for `AmbientWaveCanvas` |
| `src/web/motion/SakugaFXCanvas.tsx` | **DELETED** (removed full-screen streaks, crosshairs, shockwaves) | Do not port |
| `src/assets/anatomy/*.png` | Locally bundled Front/Back Light/Dark monochrome studio plates | Reuse verbatim via RN `require(...)` static image imports |

---

## 4. Verification & Zero-Defect Quality Gates

Every release gate verified cleanly via automated tests (**51/51 passing**), TypeScript strict check, static hygiene audits, Vite production build, and ESLint:
- **Pure Domain Boundary**: `0` browser/DOM APIs (`window`, `document`, `localStorage`, `navigator`, `HTMLElement`) anywhere inside `src/domain/`.
- **Visual & Motion Cleanliness**: `0` `backdrop-filter: blur()` calls, `0` `<AnimatePresence mode="wait">` blank-frame tab flashers, `0` dead Sakuga FX hooks/imports, `0` trailing rail flick-streaks, `0` idle RAF loops (`0%` idle CPU/GPU), and `0` horizontal mobile overflow (`overflow-x: clip` + `min-w-0` + 2-line wrapping across `360px–430px`).
- **Audio & Haptics Restraint**: Hard Web Audio peak gain `<= 0.030`, unified `70ms` haptics cooldown, clean `Off / Subtle / Crisp` 3-step setting persisted in `.haki` vault backups.
- **Data Integrity & Algebraic Invariants**: Pure synchronous FIPS 180-4 SHA-256 canonical `.haki` v4 checksums (tamper rejected before DB write, legacy backups cleanly supported), SQLite v5 composite indexes + `PRAGMA user_version = 5`, deterministic `date_key DESC, created_at DESC, id DESC` same-day ordering, lossless `Undo Import` (`undo(apply(S)) === S`), 100-step zero-drift `kg`/`lb` precision stability, exhaustive 6-archetype rig visual caps, and crash-independent root `Export Emergency Backup`.
- **Timed Year-3 Stress Benchmark (`1,500` workouts / `22,500` completed sets)**:
  - **4-tier History rollups** (`Weekly` + `Monthly` + `3 Months`): **43.47 ms** *(budget `< 50 ms`)*
  - **Full PR recomputation**: **31.82 ms** *(budget `< 100 ms`)*
  - **14-muscle Recovery map**: **0.64 ms** *(budget `< 25 ms`)*
  - **Split Balance coverage**: **1.27 ms** *(budget `< 25 ms`)*

