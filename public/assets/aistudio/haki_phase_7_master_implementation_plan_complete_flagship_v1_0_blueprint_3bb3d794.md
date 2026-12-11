# HAKI Native (`./mobile`) — Unified Master Implementation Plan (v1.0 Flagship)

> **THE ONLY PLAN FILE YOUR AGENT NEEDS.**
> Save (and rename if browser-downloaded) this single file to **`mobile/HAKI_PHASE_7_MASTER_IMPLEMENTATION_PLAN.md`**.
>
> Everything from every audit and design spec has been pre-merged and de-conflicted into **4 sequential coding rounds + 1 APK build step**:
> - **All 36 UX Audit Findings** (`UX-001`–`UX-036` from `./mobile/UX_AUDIT_REPORT.md`)
> - **All 28 Deep Engineering Audit Findings** (`ENG-001`–`ENG-028`; 27 closed in-plan, `ENG-017` `S3` explicitly deferred)
> - **Volumetric Physics Depth, Equal-Impact Daylight Paper & 4 Mastered `.wav` Acoustics** (`MotionDepthProvider`, `VolumetricDepthCanvas` replacing `AmbientWaveCanvas`, `<DepthCard>`, `tactile.ts`)
> - **Flagship 3-Zone One-Thumb Active Workout Logger** (all 6 frameless 2.5D `KineticEquipmentRig`s + 1-tap breakdown, `<SlideToLogBar>`, session-global drift-proof `useRestTimer`, Inline Ghost Target, Setup Pin, `#000000` OLED Pocket Guard, calm `Next ->` pill)
> - **Final Zero-Weakness Polish** (Android Daylight Paper status-bar seam fix, pre-destructive local rollback snapshot, Warmup `W` integrity tests, Peak-End Session Complete Receipt, scoped `useKeepAwake()`, tabular numerals & empty states)
> - **Locked Signature Pillars (MUST KEEP):** 3-State Skia `SculptedAnatomyStage` stays on `TrainScreen` (`18–20dp` below the 2 `<DepthCard>`s, pure neutral Fresh `>= 85%`, zero floating callout overlays), ALL 6 Coupled-Physics 2.5D Equipment Rigs stay for every exercise, and Warm Anodized Copper + Mineral Sage colors stay locked.

---

## 0. Hard Laws, Pre-Flight Assets & Anti-Duplication Rules

### 0.1 Pre-Flight Assets (Placed Before Round 1)
- Place the 4 mastered 44.1 kHz mono `.wav` files inside **`mobile/assets/audio/`** (do NOT create a duplicate `assets/sounds/` folder):
  - `mobile/assets/audio/detent_tick.wav`
  - `mobile/assets/audio/air_glide.wav`
  - `mobile/assets/audio/steel_latch.wav`
  - `mobile/assets/audio/pr_chime.wav`
  *(If any file is missing on disk during execution, fall back inside `loadBundledAudioAssets()` to an existing bundled `.wav` and log it clearly so Metro never crashes.)*

### 0.2 Non-Negotiable Engineering Laws (Enforced in EVERY Round)
1. **Strict Repo Scope & Parity:**
   - All UI, motion, SQLite, store, audio, and Expo manifest edits live **strictly inside `./mobile/`**.
   - **NEVER** edit root Web/PWA UI files (`src/web/`, `index.html`, `vite.config.ts`, `android/`, `.github/`).
   - **ONLY** Tasks **R1.1–R1.5** (`ENG-014`, `ENG-015`, `ENG-016`, `ENG-019`, `ENG-020`) may edit `src/domain/` AND `mobile/src/domain/` — applied **100% byte-for-byte identically** (`diff -rq src/domain mobile/src/domain` MUST return `0` differences). **Do NOT touch `src/domain/` for `ENG-017`** (`S3`, intentionally deferred for v1.0).
   - **Zero New Native Packages:** Use only dependencies already installed in `mobile/package.json` (`Expo SDK ~58.1.2`, `RN 0.88.2 Fabric`, `React 19.3`, `Reanimated 4.7.1`, `Worklets 0.13`, `RNGH ~3.3.0`, `Skia 2.14.0`, `react-native-svg 15.16.0`, `Zustand 5`).
2. **Zero Banned Primitives in `./mobile`:**
   - `0` `<Modal>` · `0` `TouchableOpacity` · `0` `android_ripple` · `0` `BlurView` / `backdropFilter`
   - `0` `StyleSheet.absoluteFill` or `StyleSheet.absoluteFillObject` (always write `{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }`)
   - `0` deprecated `runOnJS` (always use `scheduleOnRN` from `'react-native-worklets'`)
   - `0` DOM/browser APIs (`window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `HTMLElement`, `AudioContext`, `motion/react`)
   - `0` re-introduced banned features (`Quick Fresh`, `Today's Energy`, `SakugaFXCanvas`, stubbed Auto-Backup UI).
3. **Strict Anti-Duplication Table:**
   - **Background Motion:** Create `mobile/src/motion/VolumetricDepthCanvas.tsx` and **DELETE** `mobile/src/motion/AmbientWaveCanvas.tsx`.
   - **Gravity & Physics State:** Create `mobile/src/motion/MotionDepthProvider.tsx` mounted **once** at root; `useAnimatedSensor` appears **ONLY** in `MotionDepthProvider.tsx`.
   - **Elevated Surfaces:** Create `mobile/src/kit/DepthCard.tsx` for static hero/focus cards (keep `MachinedCard.tsx` strictly as the flat/list card — zero `*V2*` / `*New*` files).
   - **Sound & Haptics:** Create `mobile/src/native/tactile.ts` as the single screen-facing facade (keep thin backward-compatible exports in `audio.ts` & `haptics.ts` solely for Phase 2 unit tests; zero direct `expo-audio`/`expo-haptics` imports in screens or kit).
   - **Sheets & BackHandler:** One coordinated Layer `9998` 3-layer depth stack + one centralized root `BackHandler` authority.
   - **Rest Timer:** Wire `useRestTimer.ts` directly to the **existing** `activeSessionStore` session-global `restTimer` (`endAt`) — never create parallel rest-timer fields.
4. **Strict Reanimated 4.7.1 Split-Node Rule:** NEVER put `layout`, `entering`, or `exiting` on the same `<Animated.View>` that runs `useAnimatedStyle` transforming `transform` or `opacity`.
5. **Copy, Contrast & Year-3 Budgets:** Plain human English everywhere (`0` `"lifts"`, `0` `MAV`/`MRV`/`HIT`, `0` dev jargon), WCAG 2.2 AA (`>= 4.5:1`), and Year-3 `personalizationSuite.test.ts` benchmarks stay green.

---

## 1. The 5-Step Execution Map

| Step | Round | What Gets Built & Fixed |
| :---: | :--- | :--- |
| **1** | **Round 1** | Release config (`app.json`), synced `src/domain/` security & Anti-DoS, path-traversal lock, SQLite `VACUUM INTO` & `SAVEPOINT`, unified Node-safe `tactile.ts` (4 `.wav`s + Spotify-safe `mixWithOthers`), `AppState` flush, Undo inverse laws & Year-3 save perf |
| **2** | **Round 2** | `MotionDepthProvider` (EMA + `0.015` deadband sleep), `VolumetricDepthCanvas` (Daylight Paper debossed rings + copper bloom; deletes `AmbientWaveCanvas.tsx`), `<DepthCard>` (Android Fabric directional light shadow + Dark Carbon `elevation: 0`), `SafeScreen` status-bar seam fix, `WavefrontThemeReveal` & `KineticEquipmentRig` fixes, Unified 3-Layer Portal + centralized `BackHandler` + drag keyboard dismiss, Edit Session & Smart Import input fixes, Copper/Sage WCAG 2.2 AA & aligned L0 canvas hexes |
| **3** | **Round 3** | VoiceOver/TalkBack & `>= 44pt/48dp` targets, **Flagship 3-Zone Active Workout Logger** (`<SlideToLogBar>`, all 6 frameless rigs in Zone 2 + 1-tap breakdown, session-global `useRestTimer` + Vernier bar, Inline Ghost Target, Setup Pin, calm `Next ->` pill, `#000000` OLED Pocket Guard, scoped `useKeepAwake()`), Serene `TrainScreen` with kept 3-State Anatomy (`18–20dp` below cards), 540 ms Copper Calibration Sweep, EXIF Poster Studio, Wavefront SQLite sync, Lazy Year-3 `HistoryScreen` + `FlatList` |
| **4** | **Round 4** | Pre-destructive local rollback snapshot (Expo SDK 58 OO `Directory`/`File`), Peak-End Session Complete Receipt (in-place inside existing summary flow), Warmup (`W`) exclusion unit tests, and final app-wide craft audit (`TABULAR_NUMS_STYLE`, `>= 48dp` hitSlop, keyboard dismiss on drag, serene `<DepthCard>` empty states) |
| **5** | **Phase 7C** | `eas.json`, `expo-doctor`, Android Release/Preview APK build commands & 12-point real-phone checklist (`D1`–`D12`) |

---

## 2. ROUND 1 — Release Config, Security, Synced Domain, SQLite WAL & Unified Tactile Engine

### 2.1 Synced Domain Security, Anti-DoS, DST & UTF-8 Hardening
> **PARITY RULE:** Apply Tasks **R1.1–R1.5** byte-for-byte identically in **BOTH** `src/domain/` AND `mobile/src/domain/`. Verify `diff -rq src/domain mobile/src/domain` outputs `0` differences.
> **DEFERRED (`ENG-017` `S3`):** Do NOT modify optional `Date.now()` / `new Date()` default params in `src/domain/`.
> **TRACKED (`ENG-028` `S2`):** Closed via Round 1–4 automated test suites + Phase 7C hardware checks `D1`–`D12`.

- **Task R1.1 (`ENG-014`, `S1`):** In `textImport/index.ts` (and `sessionSplitter.ts`) & `textImport/fuzzyMatcher.ts`: cap pasted text at `512 KB` / `5,000` lines; cap candidate exercise names at `80` chars; short-circuit `tokenSimilarity()` to `0` when length `> 48` or length delta `> max(4, floor(maxLen * 0.6))`; rewrite `damerauLevenshtein()` using **3 rolling `Int32Array` rows** instead of an unbounded 2D array. Keep the 8-exercise / 15-set real phone-note fixture passing 100%.
- **Task R1.2 (`ENG-015`, `S2`):** In `fatigue/index.ts`: replace raw `new Date(nowMs - 6 * 86_400_000)` UTC cutoff with `addDaysToDateKey(formatLocalDateKeyFromEpoch(nowMs), -6)`.
- **Task R1.3 (`ENG-016`, `S2`):** In `backup/sha256.ts`: add `MAX_CANONICAL_DEPTH = 64` guard in `canonicalJsonStringify()`; map unpaired UTF-16 surrogates (`0xD800..0xDFFF`) to `0xFFFD` in `utf8Encode()`.
- **Task R1.4 (`ENG-019`, `S1`):** In `backup/hakiCodec.ts`: inside `decryptHakiVault()`, validate `cipher === HAKI_CIPHER_NAME`, `kdf.algorithm === HAKI_KDF_ALGORITHM`, `Number.isInteger(iterations) && iterations >= 10_000 && iterations <= 1_000_000`, `iv.length === 12`, and `salt.length >= 16`.
- **Task R1.5 (`ENG-020`, `S1`):** In `backup/importer.ts`: filter all incoming arrays with `isPlainObject()` before `.map(...)`; recursively strip `'__proto__'`, `'constructor'`, `'prototype'` keys (depth cap `64`); structurally validate `customExercises`; clamp `weightKg` (`[0, 2000]`), `reps` (`[0, 1000]`), `weightIncrementKg` (`[0.25, 25]`), `weightIncrementLb` (`[0.5, 50]`).

### 2.2 Release Manifest, Path Safety, Unified `tactile.ts` & SQLite WAL (`./mobile` Only)
- **Task R1.6 (`ENG-001` `S0`, `ENG-002`–`ENG-004` + Zero-Flash Splash):** In `mobile/app.json`:
  - Add `["expo-image-picker", { "photosPermission": "HAKI accesses your photo library to set your profile avatar and training poster background.", "cameraPermission": false, "microphonePermission": false }]` to `expo.plugins`.
  - Replace `"expo-audio"` with `["expo-audio", { "microphonePermission": false }]` and add `"blockedPermissions": ["android.permission.RECORD_AUDIO"]` under `expo.android`.
  - Configure `expo-splash-screen` with `"image": "./assets/splash-icon.png"`, `"imageWidth": 180`, `"backgroundColor": "#F4F2EC"`, `"dark": { "backgroundColor": "#0B0C0F" }`.
  - Set `android.adaptiveIcon.backgroundColor: "#0B0C0F"`, `android.versionCode: 1`, `android.edgeToEdgeEnabled: true`, `android.softwareKeyboardLayoutMode: "resize"`, and `ios.buildNumber: "1"`.
- **Task R1.7 (`ENG-005` `S1`, `ENG-018` `S1`):**
  - Remove `'profile_avatar_uri'` from `EXPORTED_APP_SETTING_KEYS` in `mobile/src/data/vaultRepository.ts`.
  - Export and harden `isManagedMediaUri(uri)` in `mobile/src/native/files.ts`: decode URI components safely, verify both raw & decoded start with `normalizedDir`, reject `..`, `/`, `\`, `?`, `#`, `%`, `\0` in the relative tail, and require basename `/^(avatar|selfie)-[a-zA-Z0-9._-]+$/`.
  - In `pickImportDocument()`: enforce `MAX_IMPORT_BYTES = 15 * 1024 * 1024` on `asset.size`/`file.size` **before** `file.text()`, and require `isAllowedExt` when `mimeType === 'application/octet-stream'`.
- **Task R1.8 (`ENG-006` `S1` + Unified `mobile/src/native/tactile.ts`):**
  - Create `mobile/src/native/tactile.ts` (keep thin backward-compatible exports in `audio.ts` & `haptics.ts` delegating into `tactile.ts` so existing Phase 2 tests stay green).
  - **Node Test-Runner Safety:** NEVER put top-level `require('../../assets/audio/*.wav')` calls. Wrap static `require(...)` calls inside a lazy `function loadBundledAudioAssets()` invoked **ONLY inside `preload()`** on native runtime, and export pure Node-safe helpers (`resolveTactileRate`, `resolveTactileVolume`, `shouldGateHaptic`).
  - **Spotify-Safe Audio Mode:** Inspect Expo 58's `expo-audio` `.d.ts` and ALWAYS set `{ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false, allowsRecording: false }` (+ exact SDK 58 Android non-ducking key) inside `preload()`.
  - Load `tickPool` (`[detent_tick.wav, detent_tick.wav]`), `glidePlayer` (`air_glide.wav`), `latchPlayer` (`steel_latch.wav`), and `chimePlayer` (`pr_chime.wav`) from `mobile/assets/audio/` with `try/catch` calling `dispose()` on partial failure, per-player `35 ms` in-flight guard around `seekTo(0)` + `play()`, `Off / Subtle / Crisp` (`0.0x / 0.62x / 1.0x`) scaling, and `70 ms` / `24 ms` haptic cooldown.
  - Expose exact methods: `preload()`, `dispose()`, `configure(...)`, `scrubDetent(massFactor?, direction?)`, `magneticSnap()`, `glide(opening?)`, `setLatch(massFactor?, isPR?)`, `hydraulicRelease()`, `calibrationStep(step: 0 | 1 | 2)`, `validationReject()`, `previewSoundLevel(level)`. Call `tactile.preload()` on root boot and `tactile.dispose()` on unmount in `mobile/App.tsx`.
- **Task R1.9 (`ENG-008` `S1`, `ENG-009` `S2`):** In `mobile/src/data/sqliteDatabase.ts`: use SQLite `VACUUM INTO '<escaped_path>';` on the active connection for `onBeforeMigration` snapshots and `exportEmergencyRawBackup()` (falling back to raw `File.copy` only after verifying `PRAGMA wal_checkpoint(TRUNCATE)` returns `busy === 0`, otherwise JSON dump); wrap nested re-entrant `withTransaction()` calls in `SAVEPOINT` / `RELEASE SAVEPOINT` / `ROLLBACK TO SAVEPOINT`.

### 2.3 Store Durability, Undo Inverse Laws & Year-3 Save Perf (`./mobile` Only)
- **Task R1.10 (`UX-012` `P0`):** In `mobile/App.tsx`: add root `AppState` listener calling `void useActiveSessionStore.getState().flushPendingSessionWrites()` when `nextState !== 'active'`; render a fatal recovery screen (`Retry Loading` + `Export Emergency Backup`) whenever `status === 'error'` after boot hydration; add Android `StatusBar.currentHeight` top padding to `RootErrorBoundary` in `mobile/src/kit/ErrorBoundaries.tsx`.
- **Task R1.11 (`ENG-021`, `ENG-022`, `ENG-023` `S2`):** In `mobile/src/state/activeSessionStore.ts`:
  - `undoImportBatch()`: delete unreferenced `target.createdCustomExerciseIds` from SQLite `custom_exercises` and in-memory `profile.customExercises` inside the transaction.
  - `logSet()` / `unlogLastCompletedSet()`: snapshot affected exercise's pre-log `sets` array + `didAutoStartRest` + prior `restTimer` inside `lastLoggedSetCursor`, restoring all three cleanly on Undo.
  - `editCompletedWorkoutRecord()`: recompute `dateKey = getLocalDateKey(Date.parse(nextEndTime))` when `endTime` crosses local midnight.
  - `resetAllData()`: expose `registerOverlayResetHandler(fn)` and invoke all registered handlers on wipe.
- **Task R1.12 (`ENG-025` `S1`, `ENG-027` `S2`):** Gate `repoRef.exportVaultBundle()` in `finishWorkout()` behind `vaultBackupService.isAutoBackupEnabled()` (`false` while stubbed) and hide any stubbed Auto-Backup UI; scope `recomputePRsInTx(profileId, tx, affectedExerciseIds?)` strictly to touched `exerciseId`s.

### 2.4 Round 1 Tests & Gate
- Create `./mobile/src/__tests__/phase7Round1Engineering.test.ts` (wired into `mobile/package.json` `test:all`) testing: path-traversal rejection + `profile_avatar_uri` exclusion, adversarial `.haki` codec & importer fuzzing, 500 KB / 10,000-char DoS budget (`< 50 ms`), DST fatigue determinism, Undo inverse laws & midnight `dateKey`, `finishWorkout()` skipping export, and Node-safe `tactile.ts` import + helpers.
- **Gates:** `diff -rq src/domain mobile/src/domain` (`0` diff), `ZERO_DOM_CLEAN`, `env -C mobile npx tsc --noEmit` (`0` errors), `env -C mobile npm run test:all` (solo, 100% pass), root Web `compile_applet` + `lint_applet` green.

---

## 3. ROUND 2 — Volumetric Depth, Unified 3-Layer Portal, Input Integrity & Copper/Sage WCAG 2.2 AA

> **Scope from Round 2 onward:** Edit **strictly inside `./mobile/`**. Keep `src/domain/`, `mobile/src/domain/`, and root Web/PWA 100% untouched.

### 3.1 Volumetric Physics Depth & Skia Lifecycle (`ENG-010`, `ENG-011`, `ENG-013`)
- **Task R2.1 (`MotionDepthProvider.tsx`):** Create `mobile/src/motion/MotionDepthProvider.tsx` mounted **once** inside `ThemeProvider` (superseding/merging `MotionFieldProvider` so there is only ONE motion provider):
  - `useAnimatedSensor(SensorType.GRAVITY, { interval: 32 })` (ONLY called here!).
  - Inside `useAnimatedReaction`: normalize gravity -> apply **EMA low-pass filter** (`prev * 0.78 + raw * 0.22`) -> check **`0.015` deadband** against last spring target (`if (Math.abs(sx - lastX) < 0.015 && Math.abs(sy - lastY) < 0.015) return;`) -> `withSpring(..., { stiffness: 128, damping: 18, mass: Math.pow(massFactor.value, 0.35) })`.
  - Pause cleanly on `AppState !== 'active'` and respect `useReducedMotion()`. Expose `tiltX`, `tiltY`, `pagerProgress`, `sheetProgress`, `massFactor`, `bloomX`, `bloomY`, `bloomProgress`, `bloomIntensity`, `setLoadKg(kg)`, `triggerBloom(nx?, ny?, intensity?)`, `computeMassFactor(kg)`.
- **Task R2.2 (`ENG-010` `S0` Eliminated -> `VolumetricDepthCanvas.tsx` + DELETE `AmbientWaveCanvas.tsx`):**
  - **DELETE** `mobile/src/motion/AmbientWaveCanvas.tsx` completely (`0` references left anywhere).
  - Create pure declarative Skia 2.14 `mobile/src/motion/VolumetricDepthCanvas.tsx` (explicit `FULL_FILL` — NO `StyleSheet.absoluteFill`; zero `SkPicture`/`SkPathBuilder`/`SkPaint` mutations):
    - Declare **ALL `useDerivedValue` hooks unconditionally at the top of the component** (NEVER inside `isDark ? (...) : (...)` branches!) and mirror `isDark` into `const isDarkSV = useSharedValue(isDark ? 1 : 0)` so 20x rapid theme toggles (`D10`) never crash React Rules-of-Hooks or use stale closures.
    - Plane 1: Volumetric light field (`0.35x` `pagerProgress` parallax + inverse tilt; Dark Carbon anodized sheen / Daylight Paper warm gallery skylight `#FFFEFA` -> `#D8D1C3`).
    - Plane 2: Concentric cavity rings (Dark Carbon specular gradient ring; **Daylight Paper dual-pass blind-debossed cotton-paper cavity rings** `-1.1px` warm umber shadow wall `rgba(38,32,24,0.13)` + `+1.1px` white highlight wall `rgba(255,255,255,0.94)` reacting to tilt).
    - Plane 3: Kinetic copper bloom + expanding hairline ring (`rgba(212,135,84,1)` Dark / `rgba(184,93,42,1)` Light).
    - Guard `if (w <= 0 || h <= 0) return null;` AFTER all hook declarations.
- **Task R2.3 (`DepthCard.tsx`):** Create `mobile/src/kit/DepthCard.tsx` for static hero/focus elevated cards (explicit `FULL_FILL`, `tiltEnabled` strictly `false` in scrolling lists, `depthMultiplier`, `pressDepth` mass-weighted compression):
  - **Dark Carbon:** Strictly `elevation: 0` (crisp `LinearGradient` chamfer bevel + `1dp` border `rgba(255,255,255,0.075)`).
  - **Daylight Paper (Android + iOS Directional Tilt Shadow):** Check installed Reanimated 4.7.1 / RN 0.88.2 `.d.ts` for animated `boxShadow`; if supported cleanly, drive native `boxShadow` (with `elevation: 0`) from `tiltX`/`tiltY`/`pressDepth`; otherwise render a lightweight pointer-events-none sibling shadow layer (Skia `<RoundedRect>` blur or translated translucent `<Animated.View>`) behind the card so Android gets true 120 Hz directional tilt shadows with zero Material `elevation` mud.
- **Task R2.4 (`ENG-011`, `ENG-013`, Status-Bar Seam Fix):**
  - `WavefrontThemeReveal.tsx`: `mountedRef` + `rafIdRef` cleanup; dispose `captured` if unmounted after `await makeImageFromView`; call `setSnapshotState(null)` BEFORE disposing outgoing `SkImage` after `<Canvas>` unmount.
  - `KineticEquipmentRig.tsx`: hoist `baseSlotDy` primitive out of `useAnimatedProps` closure and verify 3x-DPI Fabric SVG transforms.
  - `SafeScreen.tsx` & `App.tsx`: remove `elevation: 20` from `topScrim` (keep `zIndex: 20`) to kill the Android Daylight Paper shadow line under the status bar, and mount a live theme-tracking translucent root `<StatusBar>` (using `expo-status-bar` if already present in `mobile/package.json`, otherwise React Native's built-in `StatusBar` with `barStyle={isDark ? 'light-content' : 'dark-content'}` + `translucent` + `backgroundColor="transparent"` — zero new packages).

### 3.2 Unified 3-Layer Depth Portal & Centralized Root `BackHandler` (`UX-001`–`UX-004`, `UX-015`, `UX-035`)
- **Task R2.5 (`UX-001`–`UX-003`):** Coordinate `PhysicsSheet.tsx`, `Phase5OverlayHost.tsx`, `sheetStore.ts`, and `AppNavigator.tsx` into ONE 3-Layer Spatial Depth Portal (`registerOverlayResetHandler` wired for `ENG-023`, `tactile.glide()` on open/close):
  - **Layer 0 (Receding Viewport):** Coupled to `sheetProgress`: `scale: 1 -> 0.935`, `translateY: 0 -> 12`, `borderRadius: 0 -> 26`, single clean veil (`0.42` Dark / `0.24` Light).
  - **Layer 1 (Machined Sheet):** `1px` top specular hairline, `36 x 4dp` grabber, `36 x 36` circular `x` close button (`hitSlop={6}`), `accessibilityViewIsModal={Boolean(activeSheet)}`, `pointerEvents={activeSheet ? 'auto' : 'none'}` during exit, `Keyboard.addListener` bottom lift (`withTiming` 220 ms), AND `scheduleOnRN(Keyboard.dismiss)` on sheet drag `onStart`.
  - **Layer 2 (Zero Nested Scrims):** Slide secondary pickers (`workout_add_exercise` from `workout_queue`, Swap/Add inside `PreWorkoutPreviewSheet` & `SplitBalanceDiffSheet`) horizontally inside the SAME sheet container with a top-left back chevron.
- **Task R2.6 (`UX-002`, `UX-004`, `UX-015`, `UX-035`):** Single centralized Android `BackHandler` at root (remove competing sheet-level `BackHandler`s) with exact visual priority:
  1. **Keyboard visible** -> `Keyboard.dismiss()` (`return true`).
  2. **`PocketGuardOverlay` locked** -> **CONSUME (`return true`)** + light haptic + `accessibilityViewIsModal` (**NEVER unlock Pocket Guard on Back!**).
  3. **Active root-portal sheet** -> pop internal horizontal sub-view first -> then dismiss sheet.
  4. **Active Layer-20 sub-step** -> `OnboardingScreen` (step `N -> N-1`, consume on Step 1 — NEVER exit app!), `WorkoutDetailScreen` (`isEditing` -> dirty guard), `SmartTextImportScreen` (`preview` -> `input`).
  5. **Active Layer-20 overlay** -> close cleanly (flushing `SettingsVaultScreen` name draft if changed).
  6. **Expanded `ActiveWorkoutScreen`** -> `minimizeWorkout()`.
  7. **Non-`train` tab (`programs` / `history`)** -> return to `train` tab (`return true`).
  8. **Otherwise** -> `return false` (allow OS exit cleanly from `Train` root).
  - Keep first-boot `<OnboardingScreen />` mounted (`display: activeOverlay ? 'none' : 'flex'`) so returning from `"Import now"` never wipes typed fields (`UX-004`).
  - Delete `mobile/src/navigation/Phase3ShowcaseTabs.tsx`, remove its export from `navigation/index.ts`, and delete dead Phase 3 stub cases in `mobile/App.tsx` (`UX-035`).

### 3.3 Input Integrity, Async Error Banners & Copper/Sage WCAG 2.2 AA (`UX-008`, `UX-009`, `UX-013`, `UX-018`, `UX-019`, `UX-025`, `UX-028`, `UX-030`, `UX-031`)
- **Task R2.7 (`UX-019`):** In `WorkoutDetailScreen.tsx`: replace `defaultValue` + `onEndEditing` with controlled `weightText`/`repsText` string drafts parsed synchronously inside `handleSaveEdits`; add `"Discard unsaved edits?"` dirty guard; wrap in `KeyboardAvoidingView`; check `ex.bodyweight` before displaying `"Bodyweight"`.
- **Task R2.8 (`UX-013`, `UX-028`):** Create `mobile/src/screens/import/importDraftNumeric.ts` and use raw string drafts in `SmartTextImportScreen.tsx` for weight (`"82." -> "82.5"`), reps, and duration; step back `preview -> input` on Back; wrap `SmartTextImportScreen`, `SettingsVaultScreen`, and `OnboardingScreen` in `KeyboardAvoidingView`; flush `SettingsVaultScreen` `nameDraft` on Back.
- **Task R2.9 (`UX-018`, `UX-025`):** Wrap all async SQLite sheet mutations in `try/catch/finally` with inline error banners + `tactile.validationReject()` (`await onApprove(...)` before `onClose()` in `SplitBalanceDiffSheet`; keep `PostWorkoutSummaryView` duration draft isolated until Save); add **`Open Settings`** (`Linking.openSettings()`) on denied photo permission in `SettingsVaultScreen` & `PosterStudioScreen`.
- **Task R2.10 (`UX-008`, `UX-009`, `UX-030`, `UX-031` + Seamless Cold-Boot L0 Match):**
  - Upgrade `mobile/src/theme/tokens.ts` to strict WCAG 2.2 AA (`>= 4.5:1`), align `L0` canvas hexes directly to `app.json` splash (`#0B0C0F` Dark Carbon / `#F4F2EC` Daylight Paper) for zero cold-boot shade jump, and add Warm Anodized Copper + Mineral Sage tokens:
    - **Dark Carbon:** `L0_canvas: '#0B0C0F'`, `L1_card: '#14161C'`, `textMuted: 'rgba(243, 241, 234, 0.56)'`, `danger: '#C23B45'` (`dangerInk` `#FAF8F4`), `dangerText: '#F0717A'`, `accentBright: '#6BBF94'`, `copper: '#D48754'`, `copperSoft: 'rgba(212, 135, 84, 0.14)'`, `copperText: '#E29E6E'`, `warning: '#E09860'`, `warningSoft: 'rgba(224, 152, 96, 0.14)'`, `warningText: '#EBAA75'`.
    - **Daylight Paper:** `L0_canvas: '#F4F2EC'`, `L1_card: '#FAF9F5'`, `textMuted: 'rgba(20, 21, 24, 0.64)'`, `accentBright: '#2A694B'`, `danger: '#A62F37'`, `dangerText: '#A62F37'`, `copper: '#B85D2A'`, `copperSoft: 'rgba(184, 93, 42, 0.12)'`, `copperText: '#9E4B1E'` (`>= 4.9:1`), `warning: '#9A561E'`, `warningSoft: 'rgba(154, 86, 30, 0.12)'`, `warningText: '#8C4B16'`.
  - Fix invisible `Trash2` icons in `FinishWorkoutSheet.tsx` & `WorkoutSubSheets.tsx` (`color={palette.dangerInk}`), replace hardcoded hex warnings, fix Daylight Paper `rgba(0,0,0,0)` fade in `ProgramsScreen.tsx` (matching `#F4F2EC` transparent), and unify drifting screen/sheet gutters onto `SPACING.screenHorizontal`.

### 3.4 Round 2 Tests & Gate
- Create `./mobile/src/__tests__/phase7Round2UiContrast.test.ts` (wired into `test:all`) verifying WCAG 2.2 AA contrast (`>= 4.5:1`), `importDraftNumeric.ts`, and complete deletion of `AmbientWaveCanvas.tsx` & `Phase3ShowcaseTabs.tsx`. Mark resolved IDs `Status: FIXED` in `./mobile/UX_AUDIT_REPORT.md`.
- **Gates:** `DOMAIN_VERBATIM_OK`, `ZERO_DOM_CLEAN`, `0` banned primitives, `0` `AmbientWaveCanvas` matches, `0` `elevation: 20` in `SafeScreen.tsx`, `env -C mobile npx tsc --noEmit` (`0` errors), `env -C mobile npm run test:all` (solo, 100% pass), root Web green.

---

## 4. ROUND 3 — Flagship 3-Zone Active Logger, Serene `Train` + Kept Anatomy, A11y, 540 ms Copper Calibration, EXIF Posters & Year-3 `FlatList`

### 4.1 VoiceOver, TalkBack, Touch Targets & Dynamic Type (`UX-005`–`UX-007`, `UX-010`, `UX-011`, `UX-029`)
- **Task R3.1 (`UX-005`–`UX-007`):**
  - `ScrubbableRail.tsx`: accessible `<Pressable accessibilityRole="radio" accessibilityState={{ selected, checked }} accessibilityLabel={opt.label}>` segments + horizontal pan scrubbing + `tactile.scrubDetent()`.
  - `SwipeableRow.tsx`: `accessibilityActions` (`delete`) + `onAccessibilityAction`.
  - `FlywheelStepper.tsx`: remove outer `accessible` collapse when editing so `-`, `+`, and `<TextInput>` stay focusable; scope `accessibilityRole="adjustable"` to value readout when `!isEditing`; fire `tactile.scrubDetent(massFactor, dir)`.
  - `SculptedAnatomyStage.tsx`: invisible accessible per-muscle overlay buttons (`accessibilityRole="button"`, `accessibilityLabel="${label}, ${pct}% ready, ${status}"`, `onPress={() => onSelectMuscle(id)}`).
- **Task R3.2 (`UX-010`, `UX-011`, `UX-029`):** Export accessible `<IconButton>` & `<ChoiceChip>` in `mobile/src/kit/`, wire accessibility metadata across all high-traffic screen controls, fix every `< 44pt/48dp` and overlapping `hitSlop` target from `UX-011` (`>= 8dp` spacing between paired icon buttons), switch `TactileButton` `height` -> `minHeight` (`numberOfLines={2}`), and cap compact chrome at `maxFontSizeMultiplier={1.35}`.

### 4.2 Flagship 3-Zone Active Workout Logger (`UX-014`–`UX-017` + Active Logger Plan Fused)
- **Task R3.3 — Session-Global Drift-Proof Rest Timer (`mobile/src/state/useRestTimer.ts`):**
  - Wire directly to the **existing** `activeSessionStore` `restTimer` (`endAt` / duration — do NOT invent duplicate parallel store fields, and remove any duplicate rest `setInterval` in `ActiveWorkoutScreen.tsx`).
  - Carry the exact live `restTimer` seamlessly across exercises when switching lifts or tapping `Next: <Exercise> ->`, surviving lock-screen sleep (`D6`).
  - Fire `tactile.scrubDetent(0.8, 1)` at `0:10` and `tactile.setLatch(0.9, true)` at `0:00`.
  - Export idempotent `reconcileRestTimerOnForeground(endAtMs, onExpired)` + `resetRestReconcileGuard()` guarded by `lastFiredRestEndAtMs` (wired in `App.tsx` foreground resume so returning from Spotify twice never double-chimes!).
- **Task R3.4 — Tactile Dual-Trigger `<SlideToLogBar>` (`mobile/src/screens/workout/SlideToLogBar.tsx`):**
  - Instant 1-tap OR right-thumb slide (`74%` threshold calling `tactile.magneticSnap()`, `Gesture.Race(pan, tap)`), strictly using `scheduleOnRN` from `'react-native-worklets'` (NEVER `runOnJS`), reading colors from `useTheme().palette`, with full VoiceOver/TalkBack semantics (`accessible`, `accessibilityRole="button"`, `accessibilityLabel`, `accessibilityHint`, `accessibilityState={{ disabled }}`, `onAccessibilityTap`) and copper PR border + PR dot when `isPR === true`.
- **Task R3.5 — 3-Zone One-Thumb `ActiveWorkoutScreen.tsx` + All 6 Frameless Rigs (`UX-014`–`UX-017`):**
  - **Zone 1 (Whisper Header ~12%):** Minimize chevron (`v`), tappable exercise title (`EX 1/5 · SWAP v` opening Layer 1 Queue/Swap sheet with horizontal in-sheet swap + `Just today` vs `Update <Split Day>` scope pill), 1 Hz elapsed clock, `#000000` OLED Pocket Guard lock icon (blocking Back + trapping a11y focus), and quiet secondary bordered `Finish` pill (`UX-017`). Scope `useKeepAwake()` strictly while `ActiveWorkoutScreen` is **expanded** (release when minimized to mini-bar!).
  - **Zone 2 (Frameless 2.5D Rig ~28%):** Keep **ALL 6 Coupled-Physics 2.5D Equipment Rigs** (`barbell`, `cable_stack`, `dumbbell`, `plate_sled`, `weighted_belt`, `kettlebell`) floating **directly over `VolumetricDepthCanvas`** (`frameless={true}`, zero heavy box border). Tapping toggles a clean inline engraved load breakdown pill (`PER SIDE: 20 · 10 · 2.5 kg`, pin stack + brass adder, dumbbell pair, etc.). Sync `motionDepth.setLoadKg(activeWeightKg)`.
  - **Zone 3 (Thumb Cockpit ~60% — Single `<DepthCard pressDepth={cardPress} tiltEnabled>`):**
    - `2dp` top Vernier rest hairline depleting smoothly via Reanimated.
    - Set chips (`S1 ✓ · S2 ✓ · S3 LIVE · S4 · +`) + Warmup (`W`) tag toggle (if supported) + right-aligned **Inline Ghost Target** (`LAST 100 x 8`, filtering strictly via `isWorkingSet` so warmups never pollute Ghost Targets! Shifts to copper `PR PACE` + sets `isPR={true}` on `<SlideToLogBar>` when beating prior best e1RM).
    - Inline persistent 1-line **Setup Pin** (preserved cleanly!).
    - 3-way hero weight input (`48x48dp` `−`/`+` nudgers, horizontal drag-scrub `16dp`/step calling `tactile.scrubDetent`, tap-to-type inline decimal-pad in `KeyboardAvoidingView`) with honest `—` default & 0-load shake + `tactile.validationReject()` + 2s inline hint + `AccessibilityInfo.announceForAccessibility` (`UX-014`).
    - Single hairline-divided Reps (`− N +`) & honest RIR (`— · 0 · 1 · 2 · 3` defaulting to `—` when `!effortSelected`) row + expandable persisted `· Add set note` `<TextInput>`.
    - `<SlideToLogBar>` commit handler (guarded by `loggingRef`): snapshot pre-log state -> commit + prefill next set + start global rest -> pulse `cardPress` (`75 ms` down -> mass-weighted spring up) + `motionDepth.triggerBloom(0.5, 0.78, isPR ? 1.25 : 0.95)` + `tactile.setLatch(massFactor, isPR)` -> 6-second `Set N logged · Undo` whisper (`tactile.hydraulicRelease()`).
    - **Remove 3.2 s Auto-Next yank (`UX-016`):** On final prescribed set, stay calmly on current exercise and reveal stationary **`Next: <Next Exercise> ->`** bar beneath `<DepthCard>` (highlighting in warm copper `Rest complete · Next: <Exercise> ->` if rest expires while still there).

### 4.3 Serene `TrainScreen` (With Kept Anatomy), 540 ms Copper Calibration, Wavefront Sync, EXIF Posters & Lazy Year-3 `FlatList`
- **Task R3.6 (`TrainScreen` + Kept 3-State Anatomy + `useForegroundClock`):**
  - Clean Top Bar (`HAKI` + `Week N` / 0-workout contextual copy + canonical bodyweight pill + circular Avatar orb).
  - **Card 1 (`<DepthCard depthMultiplier={1.0} tiltEnabled>`):** Hero Session + System Readiness + Weekly Tonnage + single primary `Start` / `Resume` CTA + quiet secondary action.
  - **Card 2 (`<DepthCard depthMultiplier={0.65} tiltEnabled>`):** 7 crisp `M T W T F S S` day dots + honest streak copy.
  - **Signature Centerpiece — 3-State Skia `SculptedAnatomyStage` (MUST STAY ON TRAIN!):** Rendered **`18–20dp` below** the two `<DepthCard>`s (wrapped in `WidgetErrorBoundary`, untouched neutral Fresh `>= 85%`, invisible accessible per-muscle buttons `UX-007`, **FORBID any floating popover/callout overlay on the figure** — tap opens `MuscleDetailSheet` directly).
  - Create shared `mobile/src/state/useForegroundClock.ts` (refreshing `{ nowMs, todayKey }` on `AppState` `'active'`) wired into `TrainScreen` (`UX-033`) & `HistoryScreen` (`ENG-024`). Wire `motionDepth.pagerProgress` (`0 -> 0.5 -> 1.0`) + `tactile.glide()` on tab switch.
- **Task R3.7 (540 ms Copper Calibration, Programs Undo, History Empty States & `320dp` Chips — `UX-020`, `UX-022`–`UX-024`):**
  - `SplitBalanceDiffSheet.tsx`: crisp **`540 ms` hairline copper progress beam** (`0% -> 34% -> 70% -> 100%`) locking 3 telemetry rows at **`150 ms / 340 ms / 540 ms`** via `tactile.calibrationStep(0 | 1 | 2)`, snappy `180 ms` `overrideStyle`, and freeze initial calibration once `reviewing_diff` is reached.
  - 6-second Undo banner in `ProgramsScreen` on swipe-remove & `Change Split` (`UX-023`).
  - Empty-state cards + pagination on History `Weekly`/`Monthly`/`3 Months` & Bests (`UX-020`), shared `<EmptySearchState>` across all 5 pickers (`UX-022`), and `320dp` chip wrapping (`UX-024`).
- **Task R3.8 (Unified Wavefront, Guided Setup Guard, EXIF Posters & Lazy Year-3 `FlatList` — `UX-021`, `UX-026`, `UX-027`, `UX-032`, `UX-034`, `UX-036`, `ENG-007`, `ENG-012`, `ENG-026`):**
  - `ThemeProvider.setThemePreference(pref, origin)` persists via `useActiveSessionStore.getState().setThemePreference(pref)` inside the commit path; route `SettingsVaultScreen` theme cards through it (`UX-027`).
  - Guard `"Re-run Guided Setup"` against active workouts + confirmation + `"Cancel"` (`UX-021`), plus `UX-032` cleanups (`createProgramFromPreset` memo, `WeightTrendSheetBody` unit sync, `compareWeightEntriesChrono` in `TrainSheets`, duplicate `onClose` removal).
  - `PosterStudioScreen.tsx`: crisp EXIF-style bottom strip (`HAKI // 54M · 14,200 KG · 2 PRS · 2026.12.11`), Full-Bleed `CARD LOOK` lock + helper note, transient selfie picks in `Paths.cache` with cleanup & SDK 58 sizing/compression (`ENG-007`), `<WidgetErrorBoundary>`, `onLayout` (`w > 0 && h > 0`) + `mountedRef` guard (`ENG-012`), `maxFontSizeMultiplier={1.15}`, `46%` `framedPhotoBox` on `4:5`.
  - `HistoryScreen.tsx` & `ProgramsScreen.tsx`: gate `weeklyBlocks`, `monthlyBlocks`, `quarterBlocks`, `calendarLookup`, `statsOverview` memos strictly on active tab/tier visibility (`ENG-026`), and migrate History timelines & Programs Exercises library to `FlatList` (`UX-036`).

### 4.4 Round 3 Tests & Gate
- Create `./mobile/src/__tests__/phase7Round3A11yPerf.test.ts` (wired into `test:all`) verifying Ghost Target + PR pace math, honest `—` weighted default + 0-load guard + unselected RIR, `computeMassFactor`, `compareWeightEntriesChrono`, search empty helper, EXIF footer, and Full Bleed lock. Mark all resolved IDs `Status: FIXED` in `./mobile/UX_AUDIT_REPORT.md` (**0 remaining `P0`s and `S0`s**).
- **Gates:** `DOMAIN_VERBATIM_OK`, `ZERO_DOM_CLEAN`, `0` banned primitives, `0` `AmbientWaveCanvas`, `useAnimatedSensor` only in `MotionDepthProvider.tsx`, `env -C mobile npx tsc --noEmit` (`0` errors), `env -C mobile npm run test:all` (solo, 100% pass), root Web green.

---

## 5. ROUND 4 — Final Zero-Weakness Polish (Rollback Net, Peak-End Receipt, Warmup Proof & Craft Audit)

- **Task R4.1 (Pre-Destructive Rolling Local Rollback Snapshot — Expo SDK 58 OO API):**
  - In `mobile/src/native/vaultBackupService.ts`, implement `writePreDestructiveRollbackSnapshot(rawVaultJson: string)` and `readPreDestructiveRollbackSnapshot()` using **Expo SDK 58 OO `Directory(Paths.document, 'backups')` and `File`** (NEVER legacy `FileSystem.documentDirectory`!), saving `haki-rollback-latest.haki` silently (never throwing to block the user).
  - Invoke immediately before `.haki` restore (`SettingsVaultScreen`), bulk import (`SmartTextImportScreen`), and program deletion (`ProgramsScreen` / `ProgramSheets`).
  - Surface a calm conditional `"Restore Previous Safety Snapshot"` row (with relative timestamp) inside `SettingsVaultScreen` whenever the snapshot file exists.
- **Task R4.2 (In-Place Peak-End Session Complete Receipt):**
  - Enhance the **existing** post-workout summary flow (`PostWorkoutSummaryView` / `FinishWorkoutSheet` — do NOT duplicate two separate summaries!) with a crisp 3-column architectural metric strip (1 px hairline dividers): **Total Volume** (with subtle sage/muted delta vs prior completed session of the same `programDayId`, omitted cleanly on first session), **Working Sets** (excluding warmups), and **New PRs** (copper if `> 0`, else `—`), plus primary **`Done`** and secondary 1-tap **`Share Poster`** (`PosterStudioScreen` pre-bound to the saved `workoutId`), firing `tactile.setLatch(1.0, prCount > 0)`.
- **Task R4.3 (Warmup `W` Exclusion Automated Unit Test):**
  - Create `./mobile/src/__tests__/phase7Round4WarmupExclusion.test.ts` (wired into `mobile/package.json` `test:all`) proving warmup sets (`W`) never pollute `isWorkingSet`, working-set PR badges, or next-session Inline Ghost Targets.
- **Task R4.4 (Final App-Wide Craft, Keyboard & Ergonomics Sweep):**
  - Ensure every form `ScrollView` (`FinishWorkoutSheet`, `WorkoutSubSheets`, `ProgramSheets`, `TrainSheets`, `ActiveWorkoutScreen`) sets `keyboardShouldPersistTaps="handled"` and `keyboardDismissMode="on-drag"`, and every numeric input sets `returnKeyType="done"` + `onSubmitEditing={() => Keyboard.dismiss()}`.
  - Apply `TABULAR_NUMS_STYLE` (`fontVariant: ['tabular-nums']`) to every dynamic numeric readout across `Train`, `ActiveWorkout`, `History`, `WorkoutDetail`, `Programs`, and `FinishWorkoutSheet`.
  - Verify `>= 48dp` effective hit targets (`hitSlop`) on compact icon buttons/chips, fast launch ergonomics on `PreWorkoutPreviewSheet` & `OnboardingScreen` (keeping `Balance Today's Session`, `Trim Time`, and `Gym Setup` 100% intact with zero dummy workouts), and calm single `<DepthCard>` empty states on 0-data `HistoryScreen` & `ProgramsScreen`.
- **Round 4 Verification Gates:**
  - `diff -rq src/domain mobile/src/domain` (`0` diff), `ZERO_DOM_CLEAN`, `0` banned primitives, `0` `elevation: 20` in `SafeScreen.tsx`, single centralized `BackHandler`, zero raw `audio`/`haptics` imports in `src/screens/`, `env -C mobile npx tsc --noEmit` (`0` errors), `env -C mobile npm run test:all` (solo, 100% pass), root Web green.

---

## 6. PHASE 7C — Android Release APK Prep & 12-Point Physical Device Sign-Off (`D1`–`D12`)

### 6.1 APK Configuration (`./mobile`)
1. Create `./mobile/eas.json` (`development`, `preview` with `"android": { "buildType": "apk" }`, `production`).
2. Verify `mobile/app.json`, icons, `splash-icon.png`, and all 4 mastered `.wav` files in `mobile/assets/audio/`.
3. Run `env -C mobile npx expo-doctor` and fix any SDK 58 config warnings cleanly.
4. Provide exact terminal build commands:
   - **EAS Cloud APK:** `cd mobile && npx eas-cli build -p android --profile preview`
   - **Local Gradle Release APK:** `cd mobile && npx expo prebuild --platform android --clean && cd android && ./gradlew assembleRelease`

### 6.2 Physical Phone Sign-Off Checklist (`D1`–`D12`)
- [ ] **D1 — VoiceOver & TalkBack:** All 3 tabs, `ScrubbableRail`, `SwipeableRow`, `FlywheelStepper`, `SculptedAnatomyStage`, `<SlideToLogBar>`, Layer `9998` modal trap, `#000000` OLED `PocketGuardOverlay`.
- [ ] **D2 — 3-Layer Depth Portal & Android Back Sweep:** Layer 0 `0.935` recession, zero double scrims on horizontal sub-flows, Back dismisses keyboard -> blocked by Pocket Guard -> pops sheets/sub-views -> steps Onboarding back -> minimizes Active Workout -> returns to `Train` -> exits.
- [ ] **D3 — Equal-Impact Daylight Paper & Dark Carbon Visual Check:** Daylight Paper gallery skylight, blind-debossed cavity rings, directional tilt-responsive `<DepthCard>` shadow on Android, zero grey status-bar shadow line, copper bloom & 540 ms calibration beam, WCAG contrast & `Trash2` icons.
- [ ] **D4 — Compact `320dp` Phone + `200%` Font Scale:** Zero clipped buttons, zero mid-word `...` chip truncation, clean 3-zone Active Logger ergonomics.
- [ ] **D5 — Keyboard & Input Torture Test:** Direct `Save Session Edits`, `82.5` decimal & empty typing in Smart Import, pan-drag keyboard dismiss on sheets, `LogWeightSheetBody` note visibility.
- [ ] **D6 — Background Kill Durability, Lock-Screen Rest & Spotify Audio:** Weight edit survives OS kill; 60s screen lock resumes exact rest + single non-duplicate chime on return from Spotify; all 4 mastered `.wav`s play cleanly without pausing music.
- [ ] **D7 — EXIF Mirror Selfie Posters (`4:5` & `9:16`) + Peak-End Receipt:** Finish workout -> inspect 3-column receipt -> 1-tap `Share Poster` -> 5 consecutive exports with zero OOM or clipping.
- [ ] **D8 — Photo Permission Deny (`Open Settings`) + Pre-Destructive Safety Snapshot:** Denied permission opens OS Settings; destructive restore/import writes `haki-rollback-latest.haki` and surfaces 2-tap recovery in Settings.
- [ ] **D9 — Reduced Motion & Stationary Bench Sleep:** OS Reduce Motion calms tilt/blooms; phone flat on bench sleeps via EMA + `0.015` deadband with zero micro-jitter.
- [ ] **D10 — Year-2+ History `FlatList` & 20x Rapid Theme Toggle:** Smooth scroll on 250+ workouts, zero Skia JSI crash or Rules-of-Hooks error on 20x rapid theme toggle.
- [ ] **D11 — Android 3x-DPI All 6 Frameless `KineticEquipmentRig`s + 1-Tap Breakdown:** Dead-centered alignment across all 6 archetypes & crisp 1-tap engraved breakdown.
- [ ] **D12 — Kept `SculptedAnatomyStage` on `TrainScreen`:** Pure neutral 0-workout sculpture + terracotta/crimson mid-week fiber tint sits `18–20dp` cleanly below the 2 `<DepthCard>`s with zero floating callout clutter.

---

## 7. Intentionally Deferred (v1.1 / v2.0 — Do NOT Build Now)
- `ENG-017` (`S3` optional `Date.now()` defaults in `src/domain/`), Lock-Screen Live Activities, iCloud/SAF background sync, SQLite Schema v6 materialized tables, raw C++ Skia offscreen posters, and v2.0 Dynamic 3D Physique System.