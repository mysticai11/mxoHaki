# HAKI Native (`./mobile`) — Forensic UX & Native Engineering Audit Report

- **Original Audit Mode:** `AUDIT_ONLY` (historical forensic baseline preserved below)
- **Current Resolution Status (Phase 7 Rounds 1–3 Complete):** **36 / 36 Findings Resolved (`Status: FIXED`) · 0 Open `P0` · 0 Open `S0`**
  - **Round 1 (`Status: FIXED`):** `UX-012` (hydration failure surfacing + `AppState` write flush)
  - **Round 2 (`Status: FIXED`):** `UX-001`, `UX-002`, `UX-003`, `UX-004`, `UX-008`, `UX-009`, `UX-013`, `UX-015`, `UX-018`, `UX-019`, `UX-025`, `UX-028`, `UX-030`, `UX-031`, `UX-035`
  - **Round 3 (`Status: FIXED`):** `UX-005`, `UX-006`, `UX-007`, `UX-010`, `UX-011`, `UX-014`, `UX-016`, `UX-017`, `UX-020`, `UX-021`, `UX-022`, `UX-023`, `UX-024`, `UX-026`, `UX-027`, `UX-029`, `UX-032`, `UX-033`, `UX-034`, `UX-036`
- **Scope:** Strictly `./mobile/` (Expo SDK `~58.1.2` / React Native `0.88.2` / React `19.3.0` / Reanimated `4.7.1` / Skia `2.14.0` / RNGH `~3.3.0`)
- **Platform Bar:** Both **iOS** and **Android** graded equally
- **Accessibility Bar:** Strict **WCAG 2.2 AA** contrast + full **VoiceOver (iOS)** and **TalkBack (Android)** operability for v1.0 launch
- **Intentional Architecture Respected (Zero False Positives):** 100% offline SQLite WAL v5 + signed `.haki` v4 backups (no cloud/login/NetInfo/pull-to-refresh); intentional zero-`<Modal>`, zero-`TouchableOpacity`, zero-`android_ripple`, zero-`BlurView`, zero-`StyleSheet.absoluteFillObject`, zero-`runOnJS` architecture (verified **0 violations** across all files); English-only v1.0.

---

## 1. Executive Summary

HAKI's native core is architecturally disciplined: its offline SQLite WAL persistence, zero-`<Modal>` gesture architecture, `scheduleOnRN` worklet hygiene, `WidgetErrorBoundary` isolation on Skia stages, and plain-English copy (`0` banned primitives, `0` forbidden jargon in production UI) give it a strong engineering foundation.

However, **for a v1.0 launch held equally to iOS, Android, and strict WCAG 2.2 AA + VoiceOver/TalkBack standards, the app currently has 9 P0 launch blockers and 19 P1 high-severity defects** concentrated in five systemic areas:

1. **Dual Layer-9998 Root-Portal Collisions (`PhysicsSheetPortal` vs `Phase5OverlayHost`):** Two independent root-portal sheet systems both sit at `zIndex: 9998 / elevation: 9998` with uncoordinated scrims, uncoordinated `motionField.sheetProgress` depth scaling, inverted Android `BackHandler` LIFO ordering, missing `accessibilityViewIsModal` on `Phase5OverlayHost`, and active backdrop touch-swallowing during exit springs.
2. **Screen-Reader Lockouts on Core Interactive Controls:** `ScrubbableRail` (used on Train, Programs, History, Active Logger, Settings), `SwipeableRow` (History & Programs), `FlywheelStepper` direct-edit mode, `SculptedAnatomyStage` muscle inspection, and **91.6% of `<Pressable>` / 91.7% of `<TextInput>` controls** lack the roles, states, labels, or accessible actions required by VoiceOver and TalkBack.
3. **WCAG 2.2 AA Contrast Failures & Invisible Destructive Icons:** `textMuted` fails WCAG AA across every surface on both **Daylight Paper** (`2.87:1–3.06:1`) and **Dark Carbon** (`4.17:1–4.27:1`); Dark Carbon `dangerInk` on `danger` fails at `3.60:1`; and both `FinishWorkoutSheet` and `LiftOptionsSheet` render a **crimson `Trash2` icon on an identical crimson button (`1.0:1` — completely invisible)**.
4. **Silent Data Loss & Broken Input Mechanics:**
   - Editing weights/reps in `WorkoutDetailScreen` (`Edit Session`) uses uncontrolled `defaultValue` + `onEndEditing` — tapping `Save Session Edits` while a field still has focus **silently drops the final edit**.
   - Editing weights in `SmartTextImportScreen` re-formats `value` on every keystroke, **stripping decimal points immediately** so users cannot type `82.5` (and forcing `1`/`45` on empty reps/duration).
   - `flushPendingSessionWrites()` is **never hooked to `AppState` background/inactive events**, risking loss of set edits inside the 120 ms write debounce if the OS suspends the app.
   - Hydration SQLite failures are caught inside `activeSessionStore.hydrate()` without rethrowing, bypassing `RootErrorBoundary` and leaving users on an unrecoverable empty shell.
   - `HistoryScreen` silently truncates Weekly, Monthly, and 3-Month blocks at 15 entries with no `"Show More"` button and renders blank empty voids when 0 workouts exist.
5. **Broken Back/Keyboard/Feature Contracts:** First-boot Onboarding exits the app on Android Back instead of stepping back; Pocket Guard minimizes the workout on Android Back; `ActiveWorkoutScreen`'s drawer advertises `· Notes` with no notes field inside; `SettingsVaultScreen` bypasses `WavefrontThemeReveal` (while `ThemeProvider` never persists theme changes to SQLite); `"Re-run Guided Setup"` can lock users out of an active workout and overwrite their split; and denied photo permissions offer no `"Open Settings"` recovery path.

### Finding Totals

| Dimension | Breakdown |
|---|---|
| **Total Findings** | **36** (`UX-001` – `UX-036`) |
| **By Severity** | **9 `P0`** (Launch Blockers) · **19 `P1`** (High) · **6 `P2`** (Medium) · **2 `P3`** (Low) |
| **By Certainty** | **31 `CONFIRMED`** · **3 `LIKELY`** · **2 `VERIFY-ON-DEVICE`** |
| **By Quadrant** | **13 `DO FIRST`** · **12 `QUICK WINS`** · **8 `PLAN NEXT`** · **3 `CONSIDER LATER`** |

### 34-Point Forensic Scorecard

| # | Audit Point | Status | Primary Finding IDs |
|---|---|---|---|
| 01 | First-Impression Clarity & Onboarding Value | **FAIL** | `UX-004`, `UX-021`, `UX-027` |
| 02 | Navigation Architecture & Mental Model | **FAIL** | `UX-001`, `UX-002`, `UX-004`, `UX-023` |
| 03 | Root-Portal Layering, Backdrop & Sheet Stack (`9998`) | **FAIL** | `UX-001`, `UX-002`, `UX-003`, `UX-035` |
| 04 | Android Hardware Back & iOS Swipe-Back Hierarchy | **FAIL** | `UX-002`, `UX-004`, `UX-015`, `UX-019` |
| 05 | Tap Depth & Primary Gym-Floor Ergonomics | **WARN** | `UX-014`, `UX-016`, `UX-017` |
| 06 | Above-the-Fold Discipline & Tier-1 CTA Budget | **WARN** | `UX-017`, `UX-034` |
| 07 | Touch Targets (`>= 44pt` iOS / `>= 48dp` Android) | **FAIL** | `UX-011`, `UX-029` |
| 08 | Narrow-Screen (`320dp–360dp`) & Safe-Area Resilience | **FAIL** | `UX-024`, `UX-026`, `UX-034` |
| 09 | Typography, Tabular Numerals & Dynamic Type Scaling | **FAIL** | `UX-010`, `UX-030` |
| 10 | Color Contrast (WCAG 2.2 AA — Both Themes) | **FAIL** | `UX-008`, `UX-009`, `UX-031` |
| 11 | VoiceOver (iOS) & TalkBack (Android) Operability | **FAIL** | `UX-003`, `UX-005`, `UX-006`, `UX-007` |
| 12 | Copy Clarity, Tone & Jargon Hygiene | **PASS** | Zero banned copy in production screens (`Phase3ShowcaseTabs.tsx` dead file noted in `UX-035`) |
| 13 | Honest Empty, Zero-History & No-Search-Result States | **FAIL** | `UX-020`, `UX-022` |
| 14 | Loading, Async Feedback & Double-Submit Protection | **FAIL** | `UX-018`, `UX-032` |
| 15 | Error Handling, Recovery & Hydration Failure Shield | **FAIL** | `UX-012`, `UX-018`, `UX-025` |
| 16 | Destructive-Action Safety & Undo Guarantees | **FAIL** | `UX-021`, `UX-023`, `UX-027` |
| 17 | Keyboard Ergonomics, Avoidance & Focus Flow | **FAIL** | `UX-003`, `UX-013`, `UX-019`, `UX-028` |
| 18 | Form & Numeric Input Reliability | **FAIL** | `UX-013`, `UX-019`, `UX-028` |
| 19 | Data Persistence Durability & Background Flush | **FAIL** | `UX-012`, `UX-025` |
| 20 | Active Workout Logger & Honest Load/Effort Contract | **FAIL** | `UX-014`, `UX-015`, `UX-016`, `UX-017` |
| 21 | Rest Timer, Audio/Haptics & Keep-Awake Behavior | **WARN** | `UX-011`, `UX-015` (timer timestamp math & `useKeepAwake` pass; verify background audio on device) |
| 22 | Pocket Guard Lock Integrity & Accessibility | **FAIL** | `UX-015` |
| 23 | Anatomy Recovery Stage & Interactive Inspection | **WARN** | `UX-007`, `UX-033` (Skia luminance-preserving `color` blend passes visually; stale `nowMs` + TalkBack gap) |
| 24 | Programs Split Editing & `Balance My Split` Diff FSM | **FAIL** | `UX-018`, `UX-022`, `UX-023`, `UX-031` |
| 25 | History 4-Tier Timeline, Calendar, Stats & Bests | **FAIL** | `UX-020`, `UX-031`, `UX-036` |
| 26 | Post-Workout `Edit Session` Integrity | **FAIL** | `UX-019` |
| 27 | 4-Tier Mirror Selfie Poster Studio & PNG Export | **FAIL** | `UX-025`, `UX-026`, `UX-034` |
| 28 | Smart Text / CSV Import & Lossless Undo | **FAIL** | `UX-013`, `UX-024`, `UX-028` |
| 29 | Settings, Theme Wavefront, Units & `.haki` v4 Backup | **FAIL** | `UX-021`, `UX-024`, `UX-025`, `UX-027` |
| 30 | Native Permissions & OS Settings Recovery | **FAIL** | `UX-025` |
| 31 | Motion, Reduced Motion & Scroll/List Performance | **WARN** | `UX-036` (`AmbientWaveCanvas` & `WavefrontThemeReveal` respect Reduced Motion; zero `FlatList` virtualization) |
| 32 | Native Architecture Rules (RN 0.88.2 / Reanimated 4 / Skia) | **PASS** | `0` `<Modal>`, `0` `TouchableOpacity`, `0` `android_ripple`, `0` `BlurView`, `0` `StyleSheet.absoluteFillObject`, `0` `runOnJS` |
| 33 | Design-System Token Adherence & Visual Consistency | **FAIL** | `UX-030`, `UX-031`, `UX-035` |
| 34 | Dead Code & Prototype Remnants | **WARN** | `UX-035` |

---

## 2. App Map

### 2.1 Runtime Stack (`mobile/package.json`)

| Package | Exact Version | Role |
|---|---|---|
| `expo` | `~58.1.2` | Expo SDK host |
| `react` / `react-native` | `19.3.0` / `0.88.2` | Core UI runtime (Fabric / New Architecture) |
| `react-native-reanimated` | `4.7.1` | UI-thread spring & gesture animations |
| `react-native-worklets` | `0.13.0` | `scheduleOnRN` worklet bridge |
| `react-native-gesture-handler` | `~3.3.0` | Root gesture tree, pan/tap gestures |
| `@shopify/react-native-skia` | `2.14.0` | `AmbientWaveCanvas`, `SculptedAnatomyStage`, `KineticEquipmentRig`, `WavefrontThemeReveal`, `makeImageFromView` |
| `react-native-svg` | `15.16.0` | `WeightTrendSheetBody` sparkline |
| `react-native-safe-area-context` | `~5.11.1` | Edge-to-edge inset management |
| `expo-sqlite` | `~58.0.18` | Offline WAL v5 primary store |
| `expo-audio` / `expo-haptics` | `~58.0.12` / `~58.0.8` | Mechanical sound cues & tactile feedback |
| `expo-file-system` / `expo-sharing` | `~58.0.17` / `~58.0.24` | Media persistence, `.haki` v4 & PNG export |
| `expo-image-picker` / `expo-document-picker` | `~58.0.10` / `~58.0.5` | Avatar, Mirror Selfie, CSV/TXT/`.haki` pickers |
| `expo-keep-awake` / `expo-linear-gradient` / `expo-splash-screen` | `~58.0.4` / `~58.0.4` / `~58.0.15` | Active logger screen awake, gradients, boot splash |
| `zustand` / `lucide-react-native` / `typescript` | `^5.1.0` / `^1.89.0` / `~6.0.3` | State stores, vector icons, typechecking |

### 2.2 Navigation & Z-Index Layering Tree

```text
RootErrorBoundary (mobile/App.tsx:493 — RN core SafeAreaView fallback)
└─ GestureHandlerRootView (mobile/App.tsx:495)
   └─ SafeAreaProvider (mobile/App.tsx:496)
      └─ ThemeProvider (mobile/App.tsx:497)
         └─ MotionFieldProvider (mobile/App.tsx:498)
            └─ Phase5OverlayProvider (mobile/App.tsx:499)
               └─ WavefrontThemeReveal (mobile/App.tsx:500, Layer 9999 reveal mask)
                  └─ RootTouchObserver (mobile/App.tsx:425)
                     ├─ AppNavigator (mobile/App.tsx:427, Layer 0)
                     │  ├─ AmbientWaveCanvas (zIndex: 0)
                     │  ├─ Animated Viewport (scales down on motionField.sheetProgress)
                     │  │  ├─ Tab 0: TrainScreen
                     │  │  ├─ Tab 1: ProgramsScreen
                     │  │  └─ Tab 2: HistoryScreen
                     │  ├─ ActiveSessionMiniBar (above tab dock when workout minimized)
                     │  ├─ Bottom Tab Dock (3 tabs: Train / Programs / History)
                     │  └─ Fullscreen Layer 20 Overlays (mutually exclusive):
                     │     ├─ First-Boot OnboardingScreen (when !onboardingCompleted && !activeOverlay)
                     │     ├─ ActiveWorkoutScreen (zIndex: 20, elevation: 20)
                     │     │  ├─ PocketGuardOverlay (zIndex: 50, elevation: 50)
                     │     │  └─ PostWorkoutSummaryView (zIndex: 25, elevation: 25)
                     │     ├─ SettingsVaultScreen (activeOverlay.id === 'settings')
                     │     ├─ SmartTextImportScreen (activeOverlay.id === 'smart_import')
                     │     ├─ WorkoutDetailScreen (activeOverlay.id === 'workout_detail')
                     │     └─ OnboardingScreen (activeOverlay.id === 'onboarding')
                     │
                     ├─ PhysicsSheetPortal (mobile/App.tsx:429 — Layer 9998, sheetStore)
                     │  └─ Handles: muscle_detail, log_weight, quick_profile, confirm_dialog (stub), default (Phase 3 stub)
                     │
                     └─ Phase5OverlayHost (mobile/App.tsx:430 — Layer 9998, Phase5OverlayContext)
                        └─ Handles: pre_workout_preview, finish_workout, workout_queue, workout_swap,
                                    workout_add_exercise, workout_lift_options, overwrite_active_confirm,
                                    split_balance_diff, change_split, add_program_exercise, lift_dossier,
                                    weight_trend, strength_records, poster_studio
```

### 2.3 Core User Journeys Mapped

- **J1 — First-Time Onboarding → First Logged Workout:** Boot (`App.tsx`) → 4-step `OnboardingScreen` → `TrainScreen` → `PreWorkoutPreviewSheet` → `ActiveWorkoutScreen` → `FinishWorkoutSheet` → `PostWorkoutSummaryView`.
- **J2 — Daily Gym-Floor Workout Logging Loop:** `TrainScreen` → `PreWorkoutPreviewSheet` (customize/reorder/swap/add) → `ActiveWorkoutScreen` (load/reps steppers, Setup Pin, RIR/Set Type drawer, Rest Strip, Pocket Guard, Queue/Swap/Options sheets) → `FinishWorkoutSheet` (duration/time/notes or Discard) → `PostWorkoutSummaryView` (`Edit Time` → `TrainScreen`).
- **J3 — Weekly Split Customization & `Balance My Split`:** `ProgramsScreen` → Weekday chips / reorder / swipe-remove / `Add` / `Change Split` / `Balance My Split` (`SplitBalanceDiffSheet` 3-step calibration → style override → per-day diff edits → Apply → 6.5 s Undo) / `Exercises` library search + `LiftDossierSheetBody`.
- **J4 — History Review, Editing & 4-Tier Poster Export:** `HistoryScreen` → Hub cards (`WeightTrendSheetBody`, `StrengthRecordsSheetBody`) → 4-Tier Timeline (Daily/Weekly/Monthly/3 Months) → Swipe-delete + 6 s Undo → `WorkoutDetailScreen` (`Edit Session` + 6 s Undo / `Repeat This Session`) → `PosterStudioScreen` (4:5 / 9:16, theme, Mirror Selfie photo, PNG share) + Calendar + Stats + Bests.
- **J5 — Smart Text / CSV Import & Undo:** `Train` / `Programs` / `History` / `Settings` / `Onboarding` → `SmartTextImportScreen` (3 modes, paste/file/examples) → `Preview & Edit` (catalog match, custom fallback, kg/lb toggle, duplicate skip, inline load/reps edit) → `Import` → `Undo Import`.
- **J6 — Settings, Theme, Preferences, `.haki` v4 Backup & Reset:** `TrainScreen` avatar → `SettingsVaultScreen` (avatar photo, name, focus, theme, sound rail, haptics, kg/lb + plates, gym setup, rest timer, volume target, `.haki` export & dry-run merge/replace restore, Re-run Guided Setup, double-confirm `Reset All Data`).

### 2.4 Design-System Hygiene & Quantitative Recon (`mobile/src/screens/`)

| Metric | Measured Count | Hard-Coded Ratio | Notes |
|---|---|---|---|
| Raw Hex / RGBA vs `palette.*` | `34 hex + 8 rgba = 42` vs `1,162 palette.*` | **3.5% raw** | Concentrated in `PosterStudioScreen.tsx` (20), `SettingsVaultScreen.tsx` (6), `TrainScreen.tsx` (4), `TrainSheets.tsx` (4), `SmartTextImportScreen.tsx` (3), `ProgramsScreen.tsx` (3), `HistoryScreen.tsx` (2) |
| Raw `fontSize` vs `TYPOGRAPHY.*` | `284 raw` vs `0 TYPOGRAPHY.*` | **100.0% raw** | `TYPOGRAPHY` scale in `mobile/src/theme/tokens.ts:255-321` is completely unused across all screens |
| Raw spacing vs `SPACING.*` | `630 raw` vs `5 SPACING.*` | **99.2% raw** | Horizontal gutter drifts between `16dp` (`TrainScreen`, `ProgramsScreen`, `HistoryScreen`), `18dp` (`Phase5OverlayHost`, `ActiveWorkoutScreen`), and `20dp` (`OnboardingScreen`, `PhysicsSheet`, `SettingsVaultScreen`, `SmartTextImportScreen`) |
| `<Pressable>` accessibility coverage | `13/154` role · `19/154` label | **8.4% / 12.3%** | Massive VoiceOver/TalkBack gap across interactive rows, chips, and icon buttons |
| `<TextInput>` accessibility coverage | `2/24` `accessibilityLabel` | **8.3%** | 22 inputs rely solely on visual placeholders |
| Banned primitives (`<Modal>`, `TouchableOpacity`, `android_ripple`, `BlurView`, `StyleSheet.absoluteFillObject`, `runOnJS`) | `0` usages | **0.0% (PASS)** | Clean across `mobile/App.tsx` and `mobile/src/` |

### 2.5 Exact WCAG 2.2 AA Contrast Audit (`mobile/src/theme/tokens.ts`)

| Theme | Foreground Token | Background Token | Contrast Ratio | WCAG 2.2 AA (4.5:1 Normal / 3.0:1 Large) | Verdict |
|---|---|---|---|---|---|
| **Daylight Paper** | `textMuted` (`rgba(20,21,24,0.46)`, `tokens.ts:185`) | `L3_well` (`#E3DDD1`) | **2.87:1** | Fails Normal **and** Large | **FAIL (`P0`)** |
| **Daylight Paper** | `textMuted` (`rgba(20,21,24,0.46)`) | `L0_bg` (`#F1EDE4`) | **2.96:1** | Fails Normal **and** Large | **FAIL (`P0`)** |
| **Daylight Paper** | `textMuted` (`rgba(20,21,24,0.46)`) | `L1_surface` (`#FAF8F4`) | **3.02:1** | Fails Normal (`< 4.5:1`) | **FAIL (`P0`)** |
| **Daylight Paper** | `textMuted` (`rgba(20,21,24,0.46)`) | `L2_elevated` (`#FFFFFF`) | **3.06:1** | Fails Normal (`< 4.5:1`) | **FAIL (`P0`)** |
| **Dark Carbon** | `dangerInk` (`#FAF8F4`, `tokens.ts:146`) | `danger` (`#DF525B`, `tokens.ts:143`) | **3.60:1** | Fails Normal (`< 4.5:1`) on destructive CTAs | **FAIL (`P1`)** |
| **Dark Carbon** | `textMuted` (`rgba(243,241,234,0.46)`, `tokens.ts:130`) | `L2_elevated` (`#1C1E22`) | **4.17:1** | Fails Normal (`< 4.5:1`) | **FAIL (`P1`)** |
| **Dark Carbon** | `textMuted` (`rgba(243,241,234,0.46)`) | `L0_bg` / `L1_surface` / `L3_well` | **4.25–4.27:1** | Fails Normal (`< 4.5:1`) | **FAIL (`P1`)** |
| **Dark Carbon** | `danger` (`#DF525B`) | `L2_elevated` (`#1C1E22`) | **4.37:1** | Fails Normal (`< 4.5:1`) inside sheets | **FAIL (`P2`)** |
| **Daylight Paper** | `accentBright` (`#367D5B`, `tokens.ts:193`) | `L3_well` (`#E3DDD1`) / `L0_bg` | **3.66:1** / **4.24:1** | Fails Normal (`< 4.5:1`) | **FAIL (`P2`)** |
| **Daylight Paper** | `danger` (`#B83B42`, `tokens.ts:198`) | `L3_well` (`#E3DDD1`) | **4.15:1** | Fails Normal (`< 4.5:1`) | **FAIL (`P2`)** |
| **Daylight Paper** | Raw `#D48754` (`SmartTextImportScreen.tsx:822`) | `rgba(212,135,84,0.14)` on `#FAF8F4` | **2.55:1** | Fails Normal **and** Large | **FAIL (`P1`)** |
| **Both Themes** | `palette.danger` Trash2 icon (`FinishWorkoutSheet.tsx:338`, `WorkoutSubSheets.tsx:647`) | `palette.danger` CTA fill | **1.00:1** | Completely invisible icon | **FAIL (`P1`)** |

---

## 3. Priority Matrix & Phase 7B Fix Batch Grouping

### 3.1 Launch Blockers (`P0` — Must Fix Before Release)

1. **`UX-001`** — Layer `9998` dual-portal collision (`PhysicsSheetPortal` vs `Phase5OverlayHost`): double scrim stacking, fixed JSX z-order override, and shared `motionField.sheetProgress` snap-back race.
2. **`UX-002`** — Android `BackHandler` LIFO inversion between `PhysicsSheetPortal` and `Phase5OverlayHost` closes an invisible background sheet while leaving the visible top sheet open.
3. **`UX-003`** — `Phase5OverlayHost` omits `accessibilityViewIsModal` (VoiceOver/TalkBack focus escapes every Phase 5/6 sheet) and keeps backdrop touch interception active during exit springs; `PhysicsSheetPortal` omits keyboard avoidance (`LogWeightSheetBody`).
4. **`UX-004`** — First-boot `OnboardingScreen` exits the entire app on Android hardware Back (instead of stepping back) and wipes typed form state when returning from `"Import now"`.
5. **`UX-005`** — `ScrubbableRail` is completely inoperable under VoiceOver and TalkBack (RNGH-only gesture, `pointerEvents="none"` labels, zero child focus or `accessibilityActions`).
6. **`UX-006`** — `SwipeableRow` (History & Programs) has zero `accessibilityActions` (`delete`), and `FlywheelStepper` wraps its child `-`/`+` buttons and direct-edit `<TextInput>` inside an outer `accessible` container that blocks screen-reader focus.
7. **`UX-008`** — Daylight Paper `textMuted` (`2.87:1–3.06:1`) fails WCAG 2.2 AA even for large text across every screen, card, and recessed well.
8. **`UX-012`** — `activeSessionStore.hydrate()` swallows SQLite boot errors (bypassing `RootErrorBoundary` into a broken empty shell) and `flushPendingSessionWrites()` is never invoked on `AppState` background/inactive transitions.
9. **`UX-019`** — `WorkoutDetailScreen` (`Edit Session`) loses the user's final weight/reps edit on direct Save (`defaultValue` + `onEndEditing` race) and silently discards all unsaved edits on Android Back.

### 3.2 Impact × Effort Matrix

| Quadrant | Finding IDs |
|---|---|
| **`DO FIRST` (High Impact, S/M Effort)** | `UX-001`, `UX-002`, `UX-003`, `UX-004`, `UX-005`, `UX-006`, `UX-008`, `UX-009`, `UX-012`, `UX-013`, `UX-014`, `UX-019`, `UX-020` |
| **`QUICK WINS` (Meaningful Impact, S Effort)** | `UX-011`, `UX-015`, `UX-016`, `UX-017`, `UX-018`, `UX-021`, `UX-022`, `UX-023`, `UX-024`, `UX-025`, `UX-026`, `UX-027` |
| **`PLAN NEXT` (High Impact, M/L Effort)** | `UX-007`, `UX-010`, `UX-028`, `UX-029`, `UX-030`, `UX-031`, `UX-034`, `UX-036` |
| **`CONSIDER LATER` (Low/Medium Impact, S/M Effort)** | `UX-032`, `UX-033`, `UX-035` |

### 3.3 Recommended Phase 7B Fix Batch Grouping

Group Phase 7B execution into **6 clean, non-overlapping implementation batches** (execute in order A → F):

- **Batch A — Layer 9998 Portal Unification & BackHandler Hierarchy (`P0`):** `UX-001`, `UX-002`, `UX-003`, `UX-004`, `UX-015`, `UX-035`
  - Unify `PhysicsSheetPortal` + `Phase5OverlayHost` under one single root sheet stack (or strict mutex + LIFO BackHandler coordinator), add `accessibilityViewIsModal`, fix exit `pointerEvents`, add keyboard avoidance to `PhysicsSheetPortal`, wire Android Back inside `OnboardingScreen`, `PocketGuardOverlay`, `PreWorkoutPreviewSheet` sub-modes, `SplitBalanceDiffSheet` picker, `WorkoutDetailScreen` edit mode, and `SmartTextImportScreen` preview step, and remove dead Phase 3 stubs.
- **Batch B — Durability, Error Recovery & Input Integrity (`P0`/`P1`):** `UX-012`, `UX-013`, `UX-018`, `UX-019`, `UX-025`, `UX-028`
  - Wire `AppState` background flush (`flushPendingSessionWrites()`), surface SQLite hydration failure in `App.tsx` / `RootErrorBoundary` (plus `SafeAreaProvider` inset support in `ErrorBoundaries.tsx`), fix `WorkoutDetailScreen` controlled numeric inputs + unsaved-draft guard, fix `SmartTextImportScreen` decimal/empty input editing, wrap all async sheet/screen SQLite mutations in `try/catch/finally` with inline error banners, and add `Linking.openSettings()` recovery on denied photo permissions.
- **Batch C — WCAG 2.2 AA Contrast, Invisible Icons & Design Tokens (`P0`/`P1`):** `UX-008`, `UX-009`, `UX-030`, `UX-031`
  - Upgrade `textMuted`, Dark Carbon `danger`/`dangerInk`, Daylight Paper `accentBright` & `danger` in `tokens.ts` to pass `>= 4.5:1` across L0–L3; change `Trash2` icon color on `variant="danger"` buttons to `palette.dangerInk`; replace hardcoded `#D48754`/`#DE505B` and Daylight Paper `rgba(0,0,0,0)` gradient fade; normalize horizontal screen gutters and remove dead `TYPOGRAPHY` drift.
- **Batch D — VoiceOver, TalkBack & Touch-Target Hardening (`P0`/`P1`):** `UX-005`, `UX-006`, `UX-007`, `UX-010`, `UX-011`, `UX-029`
  - Make `ScrubbableRail`, `SwipeableRow`, `FlywheelStepper`, and `SculptedAnatomyStage` fully operable via VoiceOver/TalkBack; add missing `accessibilityRole`/`accessibilityLabel`/`accessibilityState` across `<Pressable>` and `<TextInput>` primitives; fix `< 44pt/48dp` targets and overlapping `hitSlop` zones; add `maxFontSizeMultiplier` / wrapping resilience for Dynamic Type.
- **Batch E — Gym-Floor Logger & Program/History Edge States (`P1`):** `UX-014`, `UX-016`, `UX-017`, `UX-020`, `UX-022`, `UX-023`, `UX-024`, `UX-033`
  - Add real Notes input (or remove phantom `· Notes` label) in `ActiveWorkoutScreen` drawer, add inline message on 0-load weighted shake + honest `—` load display, cancel `autoNextTimeoutRef` on manual queue tap, downgrade top-right `Finish` to secondary so only `Log Set N` is solid Tier-1, add empty states + pagination for History Weekly/Monthly/3-Month tiers and all 3 exercise search pickers, add Undo on Programs swipe-remove + confirmation on `Change Split`, fix `320dp` chip truncation in Settings & Smart Import, and refresh Train readiness on foreground resume.
- **Batch F — Settings Wavefront, Poster Studio & List Virtualization (`P1`/`P2`):** `UX-021`, `UX-026`, `UX-027`, `UX-032`, `UX-034`, `UX-036`
  - Route `SettingsVaultScreen` theme taps through unified Wavefront + SQLite persistence (`ThemeProvider` + `activeSessionStore`), guard `"Re-run Guided Setup"` against active workouts & split overwrite, persist/cleanup Mirror Selfie files cleanly and surface Full-Bleed Card Look state in `PosterStudioScreen` (wrapped in `WidgetErrorBoundary`), and migrate long lists (`HistoryScreen` timeline, `ProgramsScreen` library, exercise pickers) to `FlatList`.

---

## 4. Forensic Findings

### Layer 9998 Root-Portal Collisions & Navigation Architecture (Points 02, 03, 04)

#### `UX-001` — Dual Layer-9998 Root Portals Collide on Z-Order, Double Scrim, and Shared Viewport Scale
- **Audit Points:** 02, 03 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Frequent | **Effort:** `M` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/App.tsx:429-430` mounts `<PhysicsSheetPortal renderContent={renderSheetContent} />` immediately before `<Phase5OverlayHost renderSheet={renderPhase5Sheet} />` as siblings.
  - `mobile/src/kit/PhysicsSheet.tsx:340-341` and `mobile/src/navigation/Phase5OverlayHost.tsx:541-542` both declare identical `zIndex: 9998, elevation: 9998`.
  - Neither `sheetStore.openSheet()` (`mobile/src/state/sheetStore.ts:116-140`) nor `Phase5OverlayContext.openPhase5Sheet()` (`mobile/src/navigation/Phase5OverlayHost.tsx:136-146`) checks or closes the other portal.
  - Both portals independently write `motionField.sheetProgress.value` (`mobile/src/kit/PhysicsSheet.tsx:100,104` and `mobile/src/navigation/Phase5OverlayHost.tsx:305,319`), blindly resetting it to `0` on close.
- **What's wrong:** Because `Phase5OverlayHost` is mounted after `PhysicsSheetPortal` at identical z-index/elevation, it always paints on top regardless of open sequence. Opening a `PhysicsSheetPortal` sheet (e.g., `log_weight` or `muscle_detail`) while a `Phase5OverlayHost` sheet is open (or vice versa) stacks two opaque backdrops (~87% opacity), paints the newer `PhysicsSheetPortal` sheet invisibly *behind* `Phase5OverlayHost`, and when either closes it snaps `motionField.sheetProgress` to `0` underneath the remaining open sheet.
- **Who it hurts:** Any user opening secondary sheets during transitions, tapping overlapping triggers, or future Phase 6/7 flows invoking `sheetStore` while a Phase 5/6 sheet is dismissing.
- **Exact fix:** Consolidate `PhysicsSheetPortal` (`sheetStore`) and `Phase5OverlayHost` into a single unified Root Sheet Stack Manager at Layer `9998` with one shared backdrop, one monotonic stack order, and one owner of `motionField.sheetProgress`. As an immediate interim guard before full consolidation, make `openPhase5Sheet` call `useSheetStore.getState().closeAll()` and `openSheet` call `closePhase5Sheet()` synchronously, and guard `sheetProgress -> 0` so it only resets when both stacks are empty.

#### `UX-002` — Android `BackHandler` LIFO Inversion Closes Hidden Background Sheet Instead of Visible Top Sheet
- **Audit Points:** 03, 04 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Intermittent | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Android
- **Evidence:**
  - `mobile/src/navigation/Phase5OverlayHost.tsx:180-210` registers a single `BackHandler.addEventListener('hardwareBackPress', ...)` inside `Phase5OverlayProvider` at app mount.
  - `mobile/src/kit/PhysicsSheet.tsx:124-135` registers a second `BackHandler.addEventListener('hardwareBackPress', ...)` inside `PhysicsSheetPortal` whenever `stack.length > 0`.
- **What's wrong:** React Native dispatches `hardwareBackPress` listeners in reverse registration order (LIFO). Because `PhysicsSheetPortal` registers its listener dynamically *after* `Phase5OverlayProvider` mounted, whenever both portals have an active sheet, `PhysicsSheetPortal`'s listener fires first and closes the sheet hidden *behind* `Phase5OverlayHost`, while the visually topmost `Phase5OverlayHost` sheet ignores the Back press.
- **Who it hurts:** Android users using hardware Back or edge-swipe Back navigation.
- **Exact fix:** Move all `BackHandler` routing into a single centralized coordinator at the root (`App.tsx` or unified Sheet Stack Manager) enforcing strict visual top-down precedence: (1) `PocketGuardOverlay` (consume/block), (2) topmost root-portal sheet (or its internal sub-mode like Swap/Add picker), (3) internal sub-step of active fullscreen Layer-20 screen (Onboarding step back, `WorkoutDetailScreen` edit exit, `SmartTextImportScreen` preview → input), (4) active Layer-20 fullscreen overlay close, (5) `ActiveWorkoutScreen` minimize (`minimizeWorkout()`).

#### `UX-003` — `Phase5OverlayHost` Leaks Screen-Reader Focus, Swallows Taps During Exit, and `PhysicsSheetPortal` Lacks Keyboard Avoidance
- **Audit Points:** 03, 11, 17 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Always | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/navigation/Phase5OverlayHost.tsx:410-427`: root overlay `<View>` omits `accessibilityViewIsModal` (unlike `mobile/src/kit/PhysicsSheet.tsx:207` which sets it), keeps `pointerEvents="box-none"` permanently during the exit spring, and keeps backdrop `<Pressable>` mounted and touch-active while animating out (unlike `PhysicsSheet.tsx:206` which switches to `pointerEvents={hasActiveSheet ? 'auto' : 'none'}`).
  - `mobile/src/kit/PhysicsSheet.tsx:196-330`: contains zero `Keyboard.addListener` or `KeyboardAvoidingView` offset, even though `LogWeightSheetBody` (`mobile/src/screens/train/TrainSheets.tsx:123,152`) renders two `<TextInput>` fields inside it.
  - `mobile/src/navigation/Phase5OverlayHost.tsx:136-146`: stores only a single `activeSheet` (no history stack), so opening `workout_add_exercise` from `workout_queue` overwrites `workout_queue` instead of pushing onto a stack; closing drops back to the logger instead of returning to the queue. Also close button geometry mismatches (`34×34`, `borderRadius: 11` in `Phase5OverlayHost.tsx:611-618` vs `36×36`, `borderRadius: 18` circle in `PhysicsSheet.tsx:399-406`).
- **What's wrong:** (1) VoiceOver and TalkBack swipe focus escapes every Phase 5/6 sheet (`PreWorkoutPreviewSheet`, `FinishWorkoutSheet`, `SplitBalanceDiffSheet`, `PosterStudioScreen`, etc.) into obscured background tabs; (2) tapping the screen during a sheet's 250 ms exit spring is swallowed by the fading scrim; (3) opening the keyboard in `LogWeightSheetBody` hides the Optional Note input and `Save Weight` CTA on small iOS/Android viewports.
- **Who it hurts:** All VoiceOver/TalkBack users, fast tappers dismissing sheets, and users logging weight notes on compact phones (`<= 375pt`).
- **Exact fix:** Add `accessibilityViewIsModal={Boolean(activeSheet)}` and `pointerEvents={activeSheet ? 'auto' : 'none'}` to `Phase5OverlayHost.tsx:410`; disable backdrop `onPress` once dismissal starts; port `Phase5OverlayHost`'s `Keyboard.addListener` bottom-inset lift into `PhysicsSheetPortal` (or unify portals); support a proper sheet stack (`pushSheet`/`popSheet`) and standardize the close button to `44×44` effective touch target.

#### `UX-004` — First-Boot Onboarding Exits App on Android Back and Wipes Typed Inputs on `"Import now"` Return
- **Audit Points:** 01, 02, 04 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Always (Android Back) / Frequent (Import) | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Android (Back) / Both (State wipe)
- **Evidence:**
  - `mobile/src/navigation/AppNavigator.tsx:143-144`: `const showFirstBootOnboarding = Boolean(profile && !onboardingCompleted && !activeOverlay);` renders `<OnboardingScreen />` at lines `373-387` directly when `activeOverlay === null`.
  - `mobile/src/navigation/Phase5OverlayHost.tsx:190-199`: Android `BackHandler` only checks `if (activeOverlay) { if (activeOverlay.id === 'onboarding') return true; ... }`. During first-boot launch, `activeOverlay` is `null`, so `BackHandler` returns `false`, letting Android exit the app immediately on Steps 1–4 instead of stepping back.
  - `mobile/src/screens/onboarding/OnboardingScreen.tsx:377-388` + `mobile/src/navigation/AppNavigator.tsx:379-382`: tapping `"Import now"` opens `activeOverlay = { id: 'smart_import' }`, which flips `showFirstBootOnboarding` to `false` and **unmounts** `<OnboardingScreen />`. Returning from Smart Import remounts `<OnboardingScreen />` fresh, erasing the user's typed Name, Weight, Unit, and Goal.
- **What's wrong:** New Android users pressing Back on Step 3 of Onboarding get kicked to the home screen; users checking the Import flow from Step 1 lose all fields they already filled in.
- **Who it hurts:** Every new Android user during onboarding and any new user exploring import on iOS or Android.
- **Exact fix:** Route first-boot onboarding back presses to `OnboardingScreen`'s `handleBack` (step `N -> N-1`, consume on Step 1) via the centralized BackHandler coordinator; keep `<OnboardingScreen />` mounted (hidden via `display: 'none'` or lift its draft fields into a small store/ref) while `smart_import` overlays it.

---

### Accessibility, Contrast & Touch Targets (Points 07, 09, 10, 11)

#### `UX-005` — `ScrubbableRail` Is Completely Inoperable on VoiceOver and TalkBack
- **Audit Points:** 11 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Always | **Effort:** `M` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/kit/ScrubbableRail.tsx:248-305`: wraps options inside `<GestureDetector gesture={composedGesture}>` with `<Animated.View accessibilityRole="radiogroup">`. Every option label `<View>` at line `282` has `pointerEvents="none"` and renders a bare `<Text>` with no `<Pressable>`, no `accessibilityRole="radio"`, no `accessibilityState={{ checked }}`, and no `accessibilityActions` (`increment`/`decrement`).
- **What's wrong:** VoiceOver and TalkBack users cannot focus individual tabs/segments or trigger RNGH `Gesture.Tap`/`Gesture.Pan` coordinates. Every `ScrubbableRail` in the app — **Programs sub-tabs (`Weekly Split / Split Balance / Exercises`), History sub-tabs (`Timeline / Calendar / Stats / Bests`), Active Logger (`RIR` and `Set Type`), Train (`Front / Back` anatomy view), and Settings (`Sound Off / Subtle / Crisp`)** — is a hard dead end for blind and screen-reader users.
- **Who it hurts:** All VoiceOver (iOS) and TalkBack (Android) users.
- **Exact fix:** Render each option segment as an accessible `<Pressable accessibilityRole="radio" accessibilityState={{ selected: isActive, checked: isActive }} accessibilityLabel={opt.label} onPress={() => selectIndex(i)}>` inside the rail (with `Gesture.Pan().activeOffsetX([-8, 8])` layered cleanly so swipe-scrubbing still works for sighted touch users while tap/double-tap activates each radio cleanly under VoiceOver/TalkBack).

#### `UX-006` — `SwipeableRow` Lacks Accessible Delete Actions and `FlywheelStepper` Traps Screen-Reader Focus
- **Audit Points:** 11 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Always | **Effort:** `M` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/kit/SwipeableRow.tsx:152-184`: swipe-to-delete relies strictly on `Gesture.Pan()`; zero `accessibilityActions={[{ name: 'delete', label: deleteLabel }]}` or `onAccessibilityAction` handler exists.
  - `mobile/src/kit/FlywheelStepper.tsx:338-349`: sets `accessible` on the outer `<View>` container (line `340`), which **collapses all child controls into one accessibility node** — hiding the `-` and `+` `<Pressable>` keycaps AND blocking focus on the inline direct-edit `<TextInput>` when `isEditing === true`!
- **What's wrong:** Screen-reader users cannot delete workouts in History or remove exercises from Programs, and cannot type a numeric value into any `FlywheelStepper` (Onboarding bodyweight, Active Logger load/reps, Weight Trend weigh-in).
- **Who it hurts:** All VoiceOver and TalkBack users.
- **Exact fix:** (1) On `SwipeableRow`, add `accessibilityActions={!disabled ? [{ name: 'delete', label: deleteLabel }] : undefined}` and `onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'delete') onDelete(); }}`. (2) On `FlywheelStepper`, set `accessible={!isEditing}` (or remove `accessible` from the outer wrapper and make the center readout `accessibilityRole="adjustable"` with `increment`/`decrement` actions while keeping `-`, `+`, and `<TextInput>` independently focusable).

#### `UX-007` — `SculptedAnatomyStage` Exposes Zero Per-Muscle Access for Screen-Reader Users
- **Audit Points:** 11, 23 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always | **Effort:** `M` | **Quadrant:** `PLAN NEXT` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/instruments/SculptedAnatomyStage.tsx:399-400`: Skia `<Canvas>` wraps the figure with a single coarse `accessibilityLabel` (`"Body recovery figure..."`); individual muscle hit-testing runs strictly via tap `(x, y)` coordinates in JS with no accessible child targets or fallback muscle list.
- **What's wrong:** VoiceOver and TalkBack users cannot inspect any individual muscle's recovery percentage or open `MuscleDetailSheet` from `TrainScreen`.
- **Who it hurts:** VoiceOver and TalkBack users checking muscle readiness on Train.
- **Exact fix:** Expose an accessible muscle-readiness summary list or transparent `accessible` overlay buttons positioned over each visible anatomical region's bounding box (`accessibilityRole="button"`, `accessibilityLabel="${region.label}, ${pct}% ready, ${status}"`, `onPress={() => onSelectMuscle(region.id)}`).

#### `UX-008` — Daylight Paper `textMuted` Fails WCAG 2.2 AA Even for Large Text (`2.87:1–3.06:1`)
- **Audit Points:** 10 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Always | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/theme/tokens.ts:185`: Daylight Paper defines `textMuted: 'rgba(20, 21, 24, 0.46)'`, which composites to **2.87:1** on `L3_well (#E3DDD1)`, **2.96:1** on `L0_bg (#F1EDE4)`, **3.02:1** on `L1_surface (#FAF8F4)`, and **3.06:1** on `L2_elevated (#FFFFFF)`.
  - `mobile/src/theme/tokens.ts:130`: Dark Carbon `textMuted: 'rgba(243, 241, 234, 0.46)'` composites to **4.17:1–4.27:1** across L0–L3 (also below `4.5:1` for normal 10–13 pt text).
  - Used for eyebrows, exercise metadata, dates, empty-state descriptions, and labels on every screen.
- **What's wrong:** Hundreds of secondary labels, timestamps, set prescriptions, and helper texts fail strict WCAG 2.2 AA (`4.5:1` minimum for `< 18pt` text) in both themes — severely washed out on Daylight Paper in gym lighting.
- **Who it hurts:** Low-vision users, older lifters, and anyone reading Daylight Paper under bright gym overhead lights.
- **Exact fix:** Raise Daylight Paper `textMuted` to `'rgba(20, 21, 24, 0.64)'` (`>= 4.8:1` on `L3_well` `#E3DDD1` and `>= 5.3:1` on `L0_bg` `#F1EDE4`) and Dark Carbon `textMuted` to `'rgba(243, 241, 234, 0.56)'` (`>= 5.4:1` on `L2_elevated` `#1C1E22`). Also darken Daylight Paper `accentBright` (`tokens.ts:193`) from `#367D5B` to `#2A694B` (`>= 4.9:1` on `L3_well`) and `danger` (`tokens.ts:198`) from `#B83B42` to `#A62F37` (`>= 4.9:1` on `L3_well`).

#### `UX-009` — Invisible Crimson `Trash2` Icons on Crimson Danger Buttons (`1.0:1`) & Failing Dark Carbon Danger Text (`3.60:1`)
- **Audit Points:** 10 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/kit/TactileButton.tsx:245` renders `variant="danger"` with solid `backgroundColor: palette.danger`.
  - `mobile/src/screens/workout/FinishWorkoutSheet.tsx:338` passes `leftIcon={<Trash2 size={15} strokeWidth={2} color={palette.danger} />}` into `TactileButton variant="danger"`.
  - `mobile/src/screens/workout/WorkoutSubSheets.tsx:647` passes `leftIcon={<Trash2 size={15} strokeWidth={2.2} color={palette.danger} />}` into `TactileButton variant="danger"`.
  - `mobile/src/theme/tokens.ts:143,146`: Dark Carbon `dangerInk` (`#FAF8F4`) on `danger` (`#DF525B`) measures **3.60:1** (`< 4.5:1` WCAG AA normal text). Dark Carbon `danger` (`#DF525B`) text on `L2_elevated` (`#1C1E22`) measures **4.37:1**.
- **What's wrong:** Both destructive `Discard Workout` and `Remove Exercise` buttons paint a red icon on top of an identical red fill (`1.0:1` contrast — leaving an awkward blank gap to the left of the button label), and Dark Carbon destructive CTA text fails WCAG AA.
- **Who it hurts:** All sighted and low-vision users viewing destructive actions.
- **Exact fix:** Change `color={palette.danger}` to `color={palette.dangerInk}` at `FinishWorkoutSheet.tsx:338` and `WorkoutSubSheets.tsx:647`. In `tokens.ts:143`, deepen Dark Carbon `danger` fill token to `#C23B45` (so `#FAF8F4` on `#C23B45` hits **4.92:1**) and introduce `dangerText: '#F0717A'` (`>= 5.8:1` on `L2_elevated`) for crimson text on dark surfaces.

#### `UX-010` — Fixed-Height `TactileButton` & Unbounded Dynamic Type Clip Text at `1.5×–2.0×` OS Font Scale
- **Audit Points:** 09 | **Certainty:** `LIKELY` | **Severity:** `P1` | **Frequency:** Frequent (Large Text users) | **Effort:** `M` | **Quadrant:** `PLAN NEXT` | **Platform:** Both (iOS Dynamic Type & Android Font Size)
- **Evidence:**
  - `mobile/src/kit/TactileButton.tsx:191-204,329`: enforces fixed `height` (`sm: 36`, `md: 44`, `lg: 52`) paired with `numberOfLines={1}` and no `maxFontSizeMultiplier` cap.
  - Across all screens, `allowFontScaling` / `maxFontSizeMultiplier` is ONLY set in `mobile/src/kit/OdometerNumber.tsx:60,112,133,150` (`allowFontScaling={false}`). All other `284` `<Text>` nodes scale unbounded inside fixed-height pills (`setChip` `height: 34`, `finishTopBtn` `height: 32`, `restStrip` `height: 36`, `modePill` `minHeight: 38`).
- **What's wrong:** Enabling iOS Dynamic Type `AX1–AX3` or Android `1.5×–2.0×` font scale vertically clips button labels inside fixed heights and truncates single-line primary CTAs (`Log Set 1`, `Save & Finish`, `Apply Balanced Split`).
- **Who it hurts:** Users relying on OS Large Text / Dynamic Type accessibility settings.
- **Exact fix:** Convert `TactileButton` `height` to `minHeight` with vertical padding and allow `numberOfLines={2}` when scaled, cap ultra-compact chrome labels (`topBar` clock, tab bar labels, `setChip`) at `maxFontSizeMultiplier={1.35}`, and verify at 200% font size on device.

#### `UX-011` — Systematic Sub-44pt/48dp Touch Targets and Overlapping `hitSlop` Zones
- **Audit Points:** 07, 21 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS `44pt` & Android `48dp`)
- **Evidence:**
  - `mobile/src/screens/onboarding/OnboardingScreen.tsx:212-221,704-711`: `backBtn` is `38×38`, **zero `hitSlop`**, missing `accessibilityRole="button"`; `unitBtn` (`780-787`) is `minHeight: 40`, zero `hitSlop`.
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:976-1030,1572-1590`: `compactTopBtn` (Lock, Pause) are `32×32` with `hitSlop={6}` (`44×44` < Android `48dp`), separated by `gap: 6` so adjacent `hitSlop`s overlap by `6dp`. `restAdjustBtn` (`1622-1629`, `-15s`/`+30s`) are `height: 24` + `hitSlop={8}` = **`40dp` tall** (`< 44pt/48dp`). `setChip` (`1706-1714`) and `queueLiftPill` (`1809-1818`) are `height: 34` with **zero `hitSlop`**.
  - `mobile/src/screens/workout/PreWorkoutPreviewSheet.tsx:195-222,1042-1047`: reorder Up/Down arrows are `24×20` with `hitSlop={8}` = `40×36` (`< 44pt/48dp`) and separated by `gap: 2` (overlapping vertically by `14dp`!).
  - `mobile/src/screens/programs/ProgramsScreen.tsx:513-547,975-982` & `mobile/src/screens/programs/SplitBalanceDiffSheet.tsx:614-679,871-878`: `28×28` icon controls with `hitSlop={6}` = **`40×40`** and `gap: 5` (overlapping horizontally by `7dp`!).
  - `mobile/src/screens/history/WorkoutDetailScreen.tsx:389-468,935-942`: timing `-`/`+` `stepBtn` are `30×30` with **zero `hitSlop`** and zero `accessibilityLabel`.
  - `mobile/src/screens/settings/SettingsVaultScreen.tsx:373-382,1076-1083,1162-1170,1192-1200`: `backBtn` `40×40` (zero `hitSlop`), `smallActionBtn` ~`28dp` tall (zero `hitSlop`), `flexChip` `minHeight: 38` (zero `hitSlop`).
  - `mobile/src/screens/import/SmartTextImportScreen.tsx:392-401,1077-1089,1225-1232,1261-1269,1601-1607`: `backBtn` `40×40`, `modePill` `minHeight: 38`, `deleteSetBtn` `32×32` — all with **zero `hitSlop`**.
  - `mobile/src/screens/history/PosterStudioScreen.tsx:1417-1425`: `segmentBtn` `minHeight: 38`, zero `hitSlop`.
  - `mobile/src/screens/train/TrainSheets.tsx:517,546,724-732`: `toggleChip` `height: 38`, zero `hitSlop`.
- **What's wrong:** Fat-fingered gym-floor taps frequently miss small controls or trigger the wrong adjacent button (e.g., tapping `Move Down` hits `Move Up`, tapping `Lock` hits `Pause`, tapping `Delete Set` misses).
- **Who it hurts:** Sweaty/fatigued gym users, one-handed users, and motor-impaired users on both iOS and Android.
- **Exact fix:** Enforce `minHeight: 44` (or `hitSlop` reaching `>= 48dp` with non-overlapping directional insets `{ top, bottom, left, right }`) on every interactive control listed above, and widen horizontal/vertical gaps between paired icon buttons to at least `8–10dp`.

---

### Persistence, Hydration, Input Integrity & Failure Paths (Points 14, 15, 17, 18, 19)

#### `UX-012` — Hydration Boot Failures Bypass `RootErrorBoundary` and Pending Set Edits Are Not Flushed on Background
- **Audit Points:** 15, 19 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Rare (Boot fail) / Occasional (Background kill) | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/state/activeSessionStore.ts:606-611`: `hydrate()` catches SQLite errors internally, sets `{ status: 'error', error: ... }`, and **returns normally without rethrowing**. `mobile/App.tsx:457-470` never reads `status === 'error'` and never throws to `RootErrorBoundary` (`App.tsx:493`), so a failed SQLite open renders a blank shell with `profile === null` and no emergency backup export button.
  - `mobile/src/kit/ErrorBoundaries.tsx:14,188`: `RootErrorBoundary` imports RN core `SafeAreaView` (which adds `0` status-bar inset on Android).
  - `mobile/src/state/activeSessionStore.ts:495` exposes `flushPendingSessionWrites`, which is **only called inside `phase2NativeCore.test.ts:194`** — zero `AppState` listener in `App.tsx` calls it when the app moves to `'background'` or `'inactive'`.
- **What's wrong:** (1) If SQLite fails to hydrate (corrupt disk, storage full), the user never sees `RootErrorBoundary`'s emergency backup export or Retry CTA; (2) if the user adjusts a set's load/reps and immediately switches apps or locks the phone within the 120 ms coalescing window (`activeSessionStore.ts:7`), the pending write can be dropped if the OS terminates the app.
- **Who it hurts:** Users encountering storage errors or rapidly backgrounding the app mid-workout.
- **Exact fix:** (1) In `App.tsx`, read `status` and `error` from `useActiveSessionStore`; when `status === 'error'`, render a dedicated fatal recovery screen with `"Retry"` + `"Export Emergency Backup"` (same helper as `RootErrorBoundary`), and add `StatusBar.currentHeight` top padding on Android in `ErrorBoundaries.tsx`. (2) Add a root `AppState.addEventListener('change', (next) => { if (next !== 'active') void useActiveSessionStore.getState().flushPendingSessionWrites(); })` in `App.tsx`.

#### `UX-013` — `SmartTextImportScreen` Strips Decimal Points on Weight Inputs and Locks Empty Reps/Duration Fields
- **Audit Points:** 17, 18, 28 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always (when editing decimals or clearing values) | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/import/SmartTextImportScreen.tsx:993-1033`: binds `value={displayVal}` where `displayVal = String(Math.round(kgToUnit(st.weightKg, batchUnit) * 10) / 10)` and parses via `parseFloat` inside `onChangeText`. Typing `82.` parses to `82` → immediately re-renders `value="82"`, deleting the decimal point so typing `82.5` produces `825`.
  - `mobile/src/screens/import/SmartTextImportScreen.tsx:1049-1063`: `reps` input forces `parseInt(..., 10) || 1` on every keystroke; backspacing `"8"` snaps immediately to `"1"`, turning a typed `"12"` into `"112"`.
  - `mobile/src/screens/import/SmartTextImportScreen.tsx:759-766`: `durationMinutes` forces `parseInt(txt, 10) || 45` on every keystroke; clearing `"45"` snaps back to `"45"`, turning a typed `"60"` into `"360"`.
- **What's wrong:** Users cannot type fractional weights (`82.5`, `22.5`) or cleanly overwrite reps/duration in the Smart Text Import preview editor.
- **Who it hurts:** Anyone editing imported sets or `"Forgot My Phone"` durations.
- **Exact fix:** Store transient raw string drafts (`draftText`) per editable cell (or keep raw string state synced on `batchUnit` switch) and commit numeric parsing on blur/commit (and synchronously inside `handleCommit` from refs/raw text before saving).

#### `UX-018` — Uncaught Async SQLite Writes Freeze Buttons Permanently in `"Saving…"` / `"Starting…"` States
- **Audit Points:** 14, 15, 24 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Rare (on I/O failure) | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/workout/PreWorkoutPreviewSheet.tsx:631-650`: `handleBeginWorkout` sets `setStarting(true)` and awaits `startCustomDraftSession` with no `try/catch/finally` and no error banner.
  - `mobile/src/screens/workout/FinishWorkoutSheet.tsx:101-127`: `handleSave` sets `setBusy(true)` with no `try/catch/finally`; if `finishWorkout` returns `null`, only calls `haptics.error()` with zero visible error message.
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:421-436`: `PostWorkoutSummaryView.handleSaveTimeEdit` has no `try/catch/finally` (`savingTime` stays stuck `true`), and mutates visible `durationMin` before saving (closing `Edit session time` without pressing `Save Time` leaves the unsaved value on screen).
  - `mobile/src/screens/train/TrainSheets.tsx:90-106` (`LogWeightSheetBody`), `mobile/src/screens/history/HistorySheets.tsx:110-121` (`WeightTrendSheetBody`), `mobile/src/screens/programs/ProgramSheets.tsx:64-73` (`ChangeSplitSheetBody`), `mobile/src/screens/history/WorkoutDetailScreen.tsx:195-230` (`handleSaveEdits`), `mobile/src/screens/workout/WorkoutSubSheets.tsx:726-731` (`OverwriteConfirmSheetBody`), and `mobile/src/screens/settings/SettingsVaultScreen.tsx:347-358` (`handleExecuteWipe`): all lack `catch` and/or `finally` + visible error banners.
  - `mobile/src/screens/programs/SplitBalanceDiffSheet.tsx:282-297`: calls `onClose()` **before** `await onApprove(targetProgram, summaryLabel)`, hiding any write failure after the sheet has already vanished.
- **What's wrong:** Any SQLite write error causes an unhandled promise rejection, permanently disables the submit CTA in a loading state, or closes the sheet pretending the save succeeded.
- **Who it hurts:** Any user hitting a transient SQLite lock, low-disk write failure, or invalid state.
- **Exact fix:** Wrap every async mutation handler in `try { ... } catch (err) { setError(err instanceof Error ? err.message : 'Could not save changes.'); haptics.error(); } finally { setBusy(false); }`, render an inline high-contrast error banner on failure, and in `SplitBalanceDiffSheet` await `onApprove` *before* `onClose()`.

#### `UX-019` — `WorkoutDetailScreen` (`Edit Session`) Silently Drops Last Edited Value on Direct Save & Discards Drafts on Back
- **Audit Points:** 04, 17, 18, 26 | **Certainty:** `CONFIRMED` | **Severity:** `P0` | **Frequency:** Frequent | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/history/WorkoutDetailScreen.tsx:542-591`: weight and reps `<TextInput>`s are uncontrolled (`defaultValue`) and only write to `draftExercises` inside `onEndEditing` (lines `545`, `574`). When a user types a new weight/reps and taps `Save Session Edits` directly (`line 625`), `handleSaveEdits` executes using the pre-blur `draftExercises` closure before `Keyboard.dismiss()` (`line 210`) triggers `onEndEditing`.
  - `mobile/src/screens/history/WorkoutDetailScreen.tsx:267-276` + `mobile/src/navigation/Phase5OverlayHost.tsx:194-199`: pressing Android hardware Back while `isEditing === true` closes the entire `WorkoutDetailScreen` instead of exiting edit mode; tapping the top-left Back arrow silently discards edits with zero confirmation.
  - `mobile/src/screens/history/WorkoutDetailScreen.tsx:337-345`: zero `KeyboardAvoidingView` around the editable set list.
  - `mobile/src/screens/history/WorkoutDetailScreen.tsx:726-728`: read view renders `Bodyweight × {s.reps}` for any `weightKg === 0` set even on weighted barbell/machine exercises.
- **What's wrong:** Users editing a past workout's final set and tapping Save lose that edit silently; pressing Android Back loses all edits immediately.
- **Who it hurts:** Users correcting weights, reps, or durations in History.
- **Exact fix:** Switch `WorkoutDetailScreen` set inputs to controlled string drafts (`weightText`, `repsText`) parsed synchronously inside `handleSaveEdits`; track `isDirty` and prompt `"Discard unsaved edits?"` on Back/Cancel when dirty; wire Android Back to exit edit mode first; wrap in `KeyboardAvoidingView`; check `ex.bodyweight` before printing `"Bodyweight"`.

---

### Core Gym-Floor Active Workout Experience (Points 05, 06, 20, 21, 22)

#### `UX-014` — Phantom `"· Notes"` in Active Logger Drawer & Silent 0-Load Shake Without Explanation
- **Audit Points:** 05, 20 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Frequent | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:1275-1324`: the collapsed drawer header promises `Reps Left: {currentRir} · {setTypeLabel} · Notes`, but expanding `drawerOpen` only renders `REPS IN RESERVE (RIR)` and `SET TYPE` — there is **no Notes input**.
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:824,867-870`: unlogged weighted sets with `weightKg === null` display `0` in `FlywheelStepper` (violating honest `—` load defaults); tapping `Log Set 1` shakes the CTA and fires `haptics.error()` with **zero visual message** and **zero screen-reader announcement**.
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:832,879`: `currentRir = activeSet.rir ?? 2` renders RIR `2` visually selected on `ScrubbableRail` even when `activeSet.effortSelected === false`, then `logSet` (`line 879`) saves `rir: null` because `effortSelected` is false!
- **What's wrong:** (1) Users open the drawer looking for Notes and find nothing; (2) first-time users on a new exercise see `0 kg`, tap `Log Set 1`, and get a mysterious silent shake; (3) users think RIR `2` is being logged because the rail highlights `2`, when `null` is actually saved unless they tap a different value and back.
- **Who it hurts:** Every new lifter and anyone tracking RIR or exercise notes mid-session.
- **Exact fix:** Either add an inline Notes `<TextInput>` inside `drawerExpanded` (persisted on the exercise/session) or rename the collapsed summary to `Reps Left · Set Type`; show a crisp 2-second inline validation hint (`"Set a weight above 0 before logging"`) + `AccessibilityInfo.announceForAccessibility` when rejecting 0-load weighted sets; add an explicit `"Off / —"` unselected state on the RIR rail when `!activeSet.effortSelected`.

#### `UX-015` — Pocket Guard Bypassed by Android Hardware Back and Leaks Screen-Reader Focus
- **Audit Points:** 04, 11, 21, 22 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always (Android) / Always (A11y) | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Android & VoiceOver/TalkBack
- **Evidence:**
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:686,1515-1521`: `pocketGuardOpen` is local component state unknown to `Phase5OverlayHost.tsx:200-204`. Pressing Android Back while Pocket Guard is locked minimizes the workout to the mini-bar right out from under the lock overlay.
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:310-374`: `PocketGuardOverlay` lacks `accessibilityViewIsModal`, allowing VoiceOver/TalkBack swipe focus to reach the underlying `Log Set` and `Finish` controls.
- **What's wrong:** Pocket Guard fails its core safety job on Android Back gestures and leaks focus under screen readers.
- **Who it hurts:** Android users pocketing their phone between sets and screen-reader users.
- **Exact fix:** Register a `BackHandler` listener inside `PocketGuardOverlay` that returns `true` (consuming Back while locked, with a light haptic cue), and add `accessibilityViewIsModal` to `PocketGuardOverlay`'s root `<View>`.

#### `UX-016` — `Auto-Next` 3.2 s Timer Yanks User Away After Manual Exercise Selection & No In-Flight Lock on `Log Set`
- **Audit Points:** 05, 20 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Occasional | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:913-926` schedules a 3,200 ms timeout calling `setActiveFocusCursor(nextExIdx, ...)`.
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:1470-1477` (Queue Deck exercise pills) and `line 1155` (Set chips) never clear `autoNextTimeoutRef` or `setAutoNextPrompt(null)`.
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:865-885`: `handleLogCurrentSet` has no in-flight `loggingRef` guard against rapid double-taps.
- **What's wrong:** If a lifter finishes Exercise 1 and immediately taps Exercise 4 in the queue deck (supersetting or equipment taken), 3 seconds later the stale `Auto-Next` timer forcefully jumps them back to Exercise 2.
- **Who it hurts:** Lifters jumping out of order or double-tapping `Log Set`.
- **Exact fix:** Create a `cancelAutoNext()` helper and invoke it on every manual focus change (queue pill tap, set chip tap, queue sheet jump, swap/add sheet open); guard `handleLogCurrentSet` with an in-flight ref lock.

#### `UX-017` — Dual Solid Tier-1 CTAs in `ActiveWorkoutScreen` Viewport & Missing Keyboard Avoidance
- **Audit Points:** 05, 06, 17, 20 | **Certainty:** `CONFIRMED` | **Severity:** `P2` | **Frequency:** Always | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:1024-1030` renders top-right `Finish` with solid `backgroundColor: palette.ctaBg`, while `line 1423` renders bottom-dock `Log Set N` with `variant="primary"` (`palette.ctaBg`) in the same viewport — violating HAKI's max-1-solid-Tier-1-CTA-per-viewport rule.
  - `mobile/src/screens/workout/ActiveWorkoutScreen.tsx:1038-1042`: `ScrollView` has no `KeyboardAvoidingView` when editing `pinInput` or `FlywheelStepper` direct-edit fields.
- **What's wrong:** `Finish` visually competes with `Log Set N`, and typing into `FlywheelStepper` on shorter screens can sit behind the OS keyboard.
- **Who it hurts:** All gym-floor lifters.
- **Exact fix:** Style top-right `Finish` as a secondary bordered surface button (`palette.surface` + `palette.borderStrong`, matching the empty-session header at line `798`), and wrap the main stage in `KeyboardAvoidingView` (`behavior={Platform.OS === 'ios' ? 'padding' : undefined}`).

---

### Empty States, Data Truncation, Programs & History (Points 13, 16, 24, 25)

#### `UX-020` — History Silently Truncates Weekly/Monthly/3-Month History at 15 Items & Shows Blank Voids When Empty
- **Audit Points:** 13, 25 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always (Empty / >15 weeks) | **Effort:** `S` | **Quadrant:** `DO FIRST` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/history/HistoryScreen.tsx:525-651`: Weekly (`527`), Monthly (`570`), and 3 Months (`613`) slices apply `.slice(0, timelineLimit)` (`15`) with **no `"Show More"` button** (unlike Daily at `508-519`) and **no empty-state card** when `length === 0` (unlike Daily at `426-434`).
  - `mobile/src/screens/history/HistoryScreen.tsx:1120` and `mobile/src/screens/history/HistorySheets.tsx:425`: Personal Bests hard-cap at `slice(0, 30)` and `slice(0, 40)` with no pagination or disclosure.
- **What's wrong:** New users switching Timeline to `Weekly`/`Monthly`/`3 Months` see an unexplained blank screen; long-term lifters (`> 15 weeks` / `> 30 exercises`) silently lose access to older weekly recaps and PRs.
- **Who it hurts:** Both Day-1 users and Year-1+ power users.
- **Exact fix:** Add empty-state `MachinedCard`s + `"Show More"` pagination buttons (or virtualized `FlatList`) to Weekly, Monthly, 3-Month tiers and the PR ledgers.

#### `UX-022` — Five Exercise Search Pickers Render a Blank Void on Zero Matches
- **Audit Points:** 13, 24 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Frequent | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/programs/ProgramsScreen.tsx:763-806` (Exercises library tab)
  - `mobile/src/screens/programs/ProgramSheets.tsx:249-271` (`AddProgramExerciseSheetBody`)
  - `mobile/src/screens/programs/SplitBalanceDiffSheet.tsx:348-376` (Inline swap/add picker)
  - `mobile/src/screens/workout/PreWorkoutPreviewSheet.tsx:749-799` (Pre-workout swap/add search)
  - `mobile/src/screens/workout/WorkoutSubSheets.tsx:393-435,515-540` (Active logger swap/add search)
- **What's wrong:** Typing a query with 0 matches (or combining a muscle filter + query with 0 matches) renders nothing below the search bar — no explanation and no `"Clear search"` button.
- **Who it hurts:** Anyone mistyping an exercise name or searching for a movement outside the catalog.
- **Exact fix:** Render a shared `<EmptySearchState query={query} onClear={() => ...} />` component across all 5 pickers with plain-English copy (`No exercises match "${query}"`) and a 1-tap `Clear Search` button.

#### `UX-023` — Destructive Program Edits Lack Undo/Confirmation & Sheet Sub-Views Hijack Back Navigation
- **Audit Points:** 02, 04, 16, 24 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Frequent | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/programs/ProgramsScreen.tsx:235-240,469-475`: swiping left on an exercise row immediately deletes it from the split with **zero Undo banner** and **zero confirmation**.
  - `mobile/src/screens/programs/ProgramSheets.tsx:64-73`: `ChangeSplitSheetBody.handleApply` immediately replaces the entire program with a preset, wiping all custom exercises/sets/reorders without warning or Undo.
  - `mobile/src/screens/workout/PreWorkoutPreviewSheet.tsx:419-424` (`subMode === 'swap' | 'add'`) and `mobile/src/screens/programs/SplitBalanceDiffSheet.tsx:300-379` (`pickerMode`): pressing Android hardware Back dismisses the entire sheet instead of returning from the inline exercise picker to the main sheet list.
  - `mobile/src/screens/programs/SplitBalanceDiffSheet.tsx:107-153`: the `useEffect` dependency array includes `program` and `workouts`; any store update while reviewing the diff re-triggers the 960 ms calibrating loader.
- **What's wrong:** Accidental swipes or preset taps permanently destroy customized splits; Android Back exits whole multi-step sheets unexpectedly.
- **Who it hurts:** Users editing their Weekly Split or customizing a Pre-Workout Preview.
- **Exact fix:** Show a 6-second Undo banner in `ProgramsScreen` after swipe-removing an exercise OR changing split presets (reusing the existing `undoSnapshot` banner pattern); wire internal Back handlers for `PreWorkoutPreviewSheet.subMode` and `SplitBalanceDiffSheet.pickerMode`; freeze initial calibration on mount once `reviewing_diff` is reached unless `overrideStyle` changes.

---

### Settings, Theme Wavefront, Permissions, Poster Studio & Narrow Viewports (Points 08, 16, 27, 28, 29, 30)

#### `UX-021` — `"Re-run Guided Setup"` Can Lock Users Out of an Active Workout and Overwrite Their Split
- **Audit Points:** 01, 16, 29 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Occasional | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/settings/SettingsVaultScreen.tsx:953-957`: tapping `"Re-run Guided Setup"` immediately calls `await setOnboardingCompleted(false); onBack();` with zero confirmation and zero check for `activeSession`.
  - `mobile/src/navigation/AppNavigator.tsx:143-144,373`: `showFirstBootOnboarding` mounts `<OnboardingScreen />` full-screen on top of the active workout mini-bar; completing Step 4 calls `createProgramFromPreset` + `updateProgram` (`OnboardingScreen.tsx:141-147`), silently overwriting the user's customized split.
- **What's wrong:** A single accidental tap locks a mid-workout user behind 4 mandatory onboarding steps and risks overwriting their customized training program.
- **Who it hurts:** Users exploring Settings during a session or revisiting preferences.
- **Exact fix:** Disable/warn `"Re-run Guided Setup"` while `activeSession !== null`, add an inline confirmation warning that Step 4 selects a new split preset, and provide a `"Cancel"` escape hatch when re-running setup on an existing profile.

#### `UX-024` — 3- and 4-Column Single-Line Chip Rows Truncate Mid-Word on `320dp–360dp` Phones
- **Audit Points:** 08, 28, 29 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always (`<= 360dp`) | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iPhone SE / compact Android)
- **Evidence:**
  - `mobile/src/screens/settings/SettingsVaultScreen.tsx:500-530,1188-1204`: renders 4 `flex: 1` single-line chips (`Hypertrophy`, `Strength`, `Recomp`, `General`) inside one non-wrapping row (`(320 - 40 - 32 - 24) / 4 = 56dp` each → `Hyper...` / `Stre...`). Same on `719-749` (`Barbell & DB`) and `793-823` (`High Volume`).
  - `mobile/src/screens/import/SmartTextImportScreen.tsx:424-454,1257-1273`: renders 3 `flex: 1` single-line pills (`Starting Weights`, `Past History`, `Forgot My Phone`) inside one non-wrapping row (`(320 - 40 - 16) / 3 = 88dp` each → `Starting W...`, `Forgot My...`).
- **What's wrong:** Violates HAKI's zero mid-word truncation rule on narrow screens (`320dp–360dp`).
- **Who it hurts:** iPhone SE, iPhone Mini, and compact Android users.
- **Exact fix:** Switch `SettingsVaultScreen` 4-item Focus row to a clean 2×2 grid (`flexWrap: 'wrap'` with `width: '48%'`), allow `flexWrap: 'wrap'` or 2-line centered text (`minHeight: 44`) on `SmartTextImportScreen`'s 3 mode pills and Settings' 3-item preference rows.

#### `UX-025` — Denied Photo Permissions Offer Zero `"Open Settings"` Recovery Path
- **Audit Points:** 15, 27, 29, 30 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Frequent (after initial OS Deny) | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - Static grep confirms `Linking.` is imported **0 times** across `mobile/src/` and `mobile/App.tsx`.
  - `mobile/src/screens/settings/SettingsVaultScreen.tsx:186-195` (`handlePickAvatar`) and `mobile/src/screens/history/PosterStudioScreen.tsx:147-159` (`handlePickPhoto`) display a plain text error notice on `res.status === 'permission_denied'` with no button to open OS App Settings.
- **What's wrong:** Once a user taps "Don't Allow" on the iOS/Android photo library prompt, iOS never re-shows the prompt — users are permanently trapped on an error message with no 1-tap path to grant access.
- **Who it hurts:** Any user who initially declined Photos permission and later wants an avatar or Mirror Selfie poster.
- **Exact fix:** Track `permissionDenied: boolean` in notice state and render an `"Open Settings"` button calling `Linking.openSettings()` whenever `res.status === 'permission_denied'`.

#### `UX-026` — `PosterStudioScreen`: Silent `Card Look` Override Under Full-Bleed Photo, Orphaned Selfie Files & Missing `WidgetErrorBoundary`
- **Audit Points:** 08, 27 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Frequent | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/history/PosterStudioScreen.tsx:73-75,880-917`: `getPosterPalette(cardTheme, hasFullPhoto)` forces Dark Carbon whenever `hasFullPhoto === true`, yet the `CARD LOOK` (`Dark Carbon / Daylight Paper`) toggle remains interactive — tapping `Daylight Paper` fires haptics and highlights the button while changing **nothing** on the poster.
  - `mobile/src/screens/history/PosterStudioScreen.tsx:122,147-168`: `pickMirrorSelfieImage()` copies the chosen image into persistent `Paths.document/media/selfie_*.jpg`, but `photoUri` is ephemeral component state. Closing Poster Studio without tapping Trash leaves orphaned JPEG files permanently on disk and loses the photo on reopen.
  - `mobile/src/screens/history/PosterStudioScreen.tsx:263-286`: Skia `makeImageFromView` canvas is not wrapped in `WidgetErrorBoundary`.
- **What's wrong:** Users tapping `Daylight Paper` over a full-bleed photo think the control is broken; repeated poster creations silently bloat app storage with orphaned selfie copies.
- **Who it hurts:** Users customizing Mirror Selfie training posters.
- **Exact fix:** Disable the `CARD LOOK` row with a crisp helper label (`"Auto Dark scrim active for Full Bleed photo — switch to Framed 3:4 for Daylight Paper"`) when `hasFullPhoto === true`; persist `lastPosterSelfieUri` (or store poster selfies in `Paths.cache` with unmount cleanup when not persisted); wrap the preview canvas in `WidgetErrorBoundary`.

#### `UX-027` — `SettingsVaultScreen` Bypasses `WavefrontThemeReveal` While `ThemeProvider` Fails to Persist to SQLite
- **Audit Points:** 01, 16, 29 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always | **Effort:** `S` | **Quadrant:** `QUICK WINS` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/settings/SettingsVaultScreen.tsx:130,546` calls `useActiveSessionStore((s) => s.setThemePreference)` directly (bypassing `useTheme().setThemePreference(opt.id, origin)`), so the Skia `WavefrontThemeReveal` circular transition **never fires** in Settings.
  - Conversely, `mobile/src/theme/ThemeProvider.tsx:80,92` (`setThemePreference`) triggers `WavefrontThemeReveal` and updates `usePreferencesStore`, but **never calls `activeSessionStore.setThemePreference()`** — so any caller using `useTheme().setThemePreference` (such as `TrainSheets.tsx:482-508`) loses its theme choice on cold app restart!
- **What's wrong:** Theme switching is split across two incompatible APIs: one animates without persisting, the other persists without animating.
- **Who it hurts:** Every user changing between System, Daylight Paper, and Dark Carbon.
- **Exact fix:** Make `ThemeProvider.setThemePreference` delegate persistence to `useActiveSessionStore.getState().setThemePreference(pref)` inside the commit callback, and have `SettingsVaultScreen` measure the tapped card's screen center (`onPress={(e) => ...}`) and call `useTheme().setThemePreference(opt.id, { x, y })`.

#### `UX-028` — Missing `KeyboardAvoidingView` & Step-Back Handling in `SmartTextImportScreen` and `SettingsVaultScreen`
- **Audit Points:** 17, 18, 28 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Frequent | **Effort:** `M` | **Quadrant:** `PLAN NEXT` | **Platform:** iOS (primary) & Android
- **Evidence:**
  - `mobile/src/screens/import/SmartTextImportScreen.tsx:380-420,1151-1208`: zero `KeyboardAvoidingView`; on iOS, opening the keyboard inside `textArea` or preview set inputs hides bottom inputs and covers the sticky footer. Also `backBtn` (`line 393`) and Android Back (`Phase5OverlayHost.tsx:194-199`) close the entire screen from `step === 'preview'` instead of stepping back to `step === 'input'` or confirming discard of pasted text.
  - `mobile/src/screens/settings/SettingsVaultScreen.tsx:180-184,393-401,451-467`: zero `KeyboardAvoidingView`, and `nameInput` only persists on `onBlur`/`onSubmitEditing` with no `try/catch` and no flush if the user taps Back while the input is still focused.
  - `mobile/src/screens/onboarding/OnboardingScreen.tsx:229-243`: zero `KeyboardAvoidingView` on Step 1 (`nameInput` and `FlywheelStepper` direct edit).
- **What's wrong:** Keyboard hides bottom inputs/footers on iOS, Back in Smart Import preview destroys parsed edits, and editing profile name + tapping Back can drop the rename.
- **Who it hurts:** iOS users typing notes/names and Android users pressing Back during import preview.
- **Exact fix:** Wrap `SmartTextImportScreen`, `SettingsVaultScreen`, and `OnboardingScreen` in `KeyboardAvoidingView`; in `SmartTextImportScreen`, make Back on `step === 'preview'` return to `step === 'input'`; in `SettingsVaultScreen`, flush `handleCommitName()` inside `onBack` if `nameDraft.trim() !== profileDisplayName`.

---

### Systematic Accessibility, Token, Performance & Hygiene Findings (Points 07, 09, 10, 11, 23, 25, 27, 31, 33, 34)

#### `UX-029` — 91.6% of `<Pressable>` and 91.7% of `<TextInput>` Controls Lack Accessibility Metadata
- **Audit Points:** 07, 11 | **Certainty:** `CONFIRMED` | **Severity:** `P1` | **Frequency:** Always | **Effort:** `L` | **Quadrant:** `PLAN NEXT` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - Static audit across `mobile/src/screens/`, `mobile/src/kit/`, `mobile/src/navigation/`, `mobile/src/instruments/`, `mobile/App.tsx`: **154 `<Pressable>`** elements, only **13 (8.4%)** set `accessibilityRole` and **19 (12.3%)** set `accessibilityLabel`; **24 `<TextInput>`** elements, only **2 (8.3%)** set `accessibilityLabel`.
  - Concrete high-traffic examples: `HistoryScreen.tsx:545,588,631` (Weekly/Monthly/Quarter Share buttons missing label/role), `HistoryScreen.tsx:716-740` (calendar day buttons missing `accessibilityState={{ selected }}` and workout count), `HistoryScreen.tsx:960` (Session Volume bars missing label/role), `ActiveWorkoutScreen.tsx:1153,1198,1260,1468` (set chips, `+ Set`, drawer toggle, queue pills missing role/state), `SettingsVaultScreen.tsx:504,543,612,656,723,760,797` (all preference chips & Haptics switch missing `accessibilityRole="radio"/"switch"` & `accessibilityState`), `PosterStudioScreen.tsx:852,891,925,1098` (all poster controls missing role/state).
- **What's wrong:** VoiceOver and TalkBack announce interactive rows, switches, and radio chips as silent unlabeled elements without selected/checked state.
- **Who it hurts:** All VoiceOver and TalkBack users.
- **Exact fix:** Build reusable accessible `<ChipButton>`, `<SwitchRow>`, `<IconButton>`, and `<LabeledTextInput>` primitives in `mobile/src/kit/` that require `accessibilityLabel` and automatically wire `accessibilityRole` + `accessibilityState`, then migrate all screen controls to them.

#### `UX-030` — Unused `TYPOGRAPHY` Scale (100% Raw `fontSize`) & Drifting Screen Gutters (`16 / 18 / 20dp`)
- **Audit Points:** 09, 33 | **Certainty:** `CONFIRMED` | **Severity:** `P2` | **Frequency:** Always | **Effort:** `L` | **Quadrant:** `PLAN NEXT` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/theme/tokens.ts:255-321` exports `TYPOGRAPHY` (`0` usages across `284` screen `fontSize` declarations) and `tokens.ts:250` exports `SPACING.screenHorizontal = 16` (`5` usages vs `630` raw spacing values).
  - Horizontal padding varies across screens: `16dp` (`TrainScreen.tsx:628`, `ProgramsScreen.tsx:816`, `HistoryScreen.tsx:1167`), `18dp` (`Phase5OverlayHost.tsx:592,620`, `ActiveWorkoutScreen.tsx:1641,1781`), `20dp` (`OnboardingScreen.tsx:689`, `PhysicsSheet.tsx:361`, `SettingsVaultScreen.tsx:1072,1101`, `SmartTextImportScreen.tsx:1221,1250`).
- **What's wrong:** Visual rhythm shifts visibly when moving between tabs, Layer-20 screens, and root-portal sheets, and typography adjustments cannot be made centrally.
- **Who it hurts:** Design maintainability and visual polish across screens.
- **Exact fix:** Standardize all full-bleed screens and sheets on `SPACING.screenHorizontal` (`16dp` or `18dp` globally) and adopt semantic `TYPOGRAPHY.*` presets in shared kit text components.

#### `UX-031` — Hardcoded Raw Hex Colors & Muddy Daylight Paper Gradient Fade
- **Audit Points:** 10, 24, 25, 33 | **Certainty:** `CONFIRMED` | **Severity:** `P2` | **Frequency:** Always | **Effort:** `S` | **Quadrant:** `PLAN NEXT` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/programs/ProgramsScreen.tsx:754-760`: muscle filter right-edge fade uses `colors={['rgba(0,0,0,0)', palette.bg]}`. On **Daylight Paper** (`#F1EDE4`), interpolating from transparent black (`rgba(0,0,0,0)`) to warm cream creates a **dark grey muddy smudge** across the right edge of the chip strip.
  - `mobile/src/screens/programs/ProgramsScreen.tsx:621-622`, `mobile/src/screens/history/HistoryScreen.tsx:1046-1047`, `mobile/src/screens/import/SmartTextImportScreen.tsx:817-822`: hardcoded `#D48754` (amber) and `#DE505B` (red) bypass `palette.*`; on Daylight Paper `#D48754` text on `rgba(212,135,84,0.14)` fails contrast at **2.55:1**.
- **What's wrong:** Raw color literals break Daylight Paper polish and WCAG contrast.
- **Who it hurts:** Daylight Paper users on Programs, History Stats, and Smart Import duplicate banners.
- **Exact fix:** Replace `rgba(0,0,0,0)` with theme-matched transparent background (`isDark ? 'rgba(13,14,16,0)' : 'rgba(241,237,228,0)'`); add semantic `palette.warning`, `palette.warningSoft`, `palette.warningText` tokens (`>= 4.5:1` in both themes) and replace all hardcoded `#D48754` / `#DE505B` references.

#### `UX-032` — Minor Render & State Sync Inefficiencies (`ChangeSplit`, `WeightTrend`, `TrainSheets` Sort)
- **Audit Points:** 14 | **Certainty:** `CONFIRMED` | **Severity:** `P2` | **Frequency:** Occasional | **Effort:** `S` | **Quadrant:** `CONSIDER LATER` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/programs/ProgramSheets.tsx:82-84`: invokes `createProgramFromPreset(preset.id)` inside `.map()` on every render instead of memoizing once.
  - `mobile/src/screens/history/HistorySheets.tsx:73`: `WeightTrendSheetBody` initializes `draftDisplay` once via `useState(initialDisplay)`, going stale if `unit` changes or latest weight is deleted.
  - `mobile/src/screens/train/TrainSheets.tsx:79`: `recentEntries` sorts solely by `b.dateKey.localeCompare(a.dateKey)` without the deterministic `createdAt`/`id` tie-breaker used in `activeSessionStore.ts:1889-1891` and `HistorySheets.tsx:56`.
  - `mobile/src/screens/workout/PreWorkoutPreviewSheet.tsx:648-649` + `mobile/App.tsx:247-250`: double-calls `closePhase5Sheet()` on workout launch.
- **What's wrong:** Unnecessary allocations per tap, stale weigh-in stepper default after unit switch, and non-deterministic same-day weigh-in ordering between Train and History.
- **Who it hurts:** Users logging multiple same-day weigh-ins or toggling units.
- **Exact fix:** Memoize preset previews outside render; sync `draftDisplay` via `useEffect` when `unit` changes; use `compareWeightEntriesChrono` in `TrainSheets.tsx:79`; remove duplicate `onClose()` call in `PreWorkoutPreviewSheet`.

#### `UX-033` — `TrainScreen` Recovery Readiness Uses Stale `nowMs` Across Background/Foreground Resume
- **Audit Points:** 23 | **Certainty:** `CONFIRMED` | **Severity:** `P2` | **Frequency:** Frequent (long-lived sessions) | **Effort:** `S` | **Quadrant:** `CONSIDER LATER` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/train/TrainScreen.tsx:177-189`: computes `const nowMs = Date.now()` in render, while `recovery` `useMemo` depends on `todayKey` (not an hourly/foreground clock tick). If the app stays suspended in memory overnight or for 8 hours and resumes to `TrainScreen` without a workout write, `todayKey` and `nowMs` stay stale until a re-render.
  - `mobile/src/screens/train/TrainScreen.tsx:357`: displays `Week 1` even when `workouts.length === 0`.
- **What's wrong:** Muscle recovery percentages and date greeting can lag behind wall-clock time after OS resume.
- **Who it hurts:** Daily users keeping HAKI resident in background memory.
- **Exact fix:** Subscribe to `AppState` `'active'` transitions in `TrainScreen` (or a shared `useForegroundClock()` hook) to refresh `nowMs` and `todayKey` on every app foreground resume.

#### `UX-034` — `PosterStudioScreen` Framed 3:4 Photo + Large Font Scale Risk Clipping Bottom Exercises (`VERIFY-ON-DEVICE`)
- **Audit Points:** 06, 08, 27 | **Certainty:** `VERIFY-ON-DEVICE` | **Severity:** `P2` | **Frequency:** Occasional (Framed 3:4 on `<= 375pt`) | **Effort:** `M` | **Quadrant:** `PLAN NEXT` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/src/screens/history/PosterStudioScreen.tsx:268-275,421,1194-1199,1268-1274`: `posterCanvas` enforces strict `aspectRatio: 4 / 5` with `overflow: 'hidden'`. In `framed` mode, the 3:4 photo (`width: '54%'`) + header + 2-line title + KPI strip + 4 exercise rows must fit inside `~360dp` height on a `320dp–360dp` device — any OS font scaling (`>= 1.2×`) overflows and clips the bottom rows silently inside `overflow: 'hidden'`.
- **What's wrong:** Exported PNGs on compact phones or scaled fonts may crop the bottom exercises.
- **Who it hurts:** Compact-screen or Large-Text users exporting `4:5` Framed Mirror Selfie posters.
- **Exact fix:** Cap `maxFontSizeMultiplier={1.15}` inside the fixed-aspect exported poster canvas (posters are graphic exports, not scrolling prose), tighten `framedPhotoBox` width to `46%` on `4:5`, and verify capture output on a `320dp`/`375pt` device.

#### `UX-035` — Leftover Phase 3 Stubs in `App.tsx` and Unused `Phase3ShowcaseTabs.tsx` Dead Code
- **Audit Points:** 03, 33, 34 | **Certainty:** `CONFIRMED` | **Severity:** `P3` | **Frequency:** Rare | **Effort:** `S` | **Quadrant:** `CONSIDER LATER` | **Platform:** Both (iOS & Android)
- **Evidence:**
  - `mobile/App.tsx:110-199`: `SheetContentResolver` still contains Phase 3 developer demo copy (`"Push Stacked Confirm Sheet"`, `"Root-portal sheet ready for Phase 6 feature binding (${entry.id})."`) and a no-op `confirm_dialog` button that calls `closeSheet` without running any callback.
  - `mobile/src/navigation/Phase3ShowcaseTabs.tsx` is still exported by `mobile/src/navigation/index.ts:6` despite never being rendered in production (`Phase3ShowcaseTabs.tsx:340` also holds the only remaining `"Posterior Chain"` copy in `mobile/src/`).
- **What's wrong:** Dead showcase code bloats bundle size and leaves non-functional stub dialogs reachable if `sheetStore` is called with unknown IDs.
- **Who it hurts:** Bundle hygiene and future maintainers.
- **Exact fix:** Delete `Phase3ShowcaseTabs.tsx`, remove its export from `mobile/src/navigation/index.ts`, and remove the dead Phase 3 fallback cases from `App.tsx` during Layer-9998 portal consolidation.

#### `UX-036` — Zero `FlatList` Virtualization Across Long Lists (History Timeline, Exercise Library, Pickers)
- **Audit Points:** 25, 31 | **Certainty:** `LIKELY` | **Severity:** `P3` (scales to `P1` at Year-2+ history) | **Frequency:** Frequent (heavy users) | **Effort:** `M` | **Quadrant:** `PLAN NEXT` | **Platform:** Both (Android mid-tier primary)
- **Evidence:**
  - Static grep confirms **0 `FlatList` / `SectionList` / `FlashList` usages** across all of `mobile/src/`.
  - `ProgramsScreen.tsx:764` (`EXERCISE_CATALOG` + custom exercises), `HistoryScreen.tsx:437` (`completedWorkoutsDesc`), `PreWorkoutPreviewSheet.tsx:762`, `WorkoutSubSheets.tsx:403,522`, and `SmartTextImportScreen.tsx:736` all map items inside `ScrollView`. While `ProgramsScreen` and `HistoryScreen` mitigate initial mount with manual `20`/`15`-item `"Show More"` pagination, expanding 100+ items mounts every `SwipeableRow` + Reanimated shared value simultaneously.
- **What's wrong:** Expanding multiple pages on mid-tier Android increases JS thread memory and layout cost linearly instead of staying O(viewport).
- **Who it hurts:** Year-1+ lifters scrolling deep History or browsing the full exercise library on mid-range Android devices.
- **Exact fix:** Migrate `HistoryScreen` Daily/Weekly/Monthly/Quarter timelines and `ProgramsScreen` Exercises library to `Animated.FlatList` (with `ListHeaderComponent` and `windowSize={7}`), verifying 60 fps scroll on Android.

---

## 5. Journey Walkthroughs (`J1`–`J6`)

### J1 — First-Time Onboarding → First Logged Workout
- **Tap Count (Happy Path):** `6` taps (`Continue` ×3 → `Finish Setup` → `Start` → `Begin Workout`).
- **Happy Path:** Boot hydrates SQLite (`App.tsx:457`) → `showFirstBootOnboarding` renders `OnboardingScreen` → Step 1 (Name/Bodyweight/Unit/Goal) → Step 2 (Gym Setup) → Step 3 (Experience/Volume Target) → Step 4 (Split Preset) → `TrainScreen` displays Today's Session + neutral untouched studio figure.
- **Empty / First-Time Path:** Good default values (`75 kg` / `165 lb`, `Hypertrophy`, `Full Gym`); neutral studio PNG figure renders cleanly with zero muddy soot.
- **Cancel / Back Path:** **BROKEN (`UX-004`):** Android hardware Back on Steps 2–4 exits the app instead of stepping back; tapping `"Import now"` on Step 1 then returning wipes typed Name/Weight/Goal.
- **Error / Failure Path:** **BROKEN (`UX-012`, `UX-018`):** SQLite boot error bypasses `RootErrorBoundary`; `OnboardingScreen` finish handler lacks `try/catch` error banner.

### J2 — Daily Gym-Floor Workout Logging Loop
- **Tap Count (Happy Path):** `3` taps to log first set (`Start` on Train → `Begin Workout` in Preview → `Log Set 1` in Logger).
- **Happy Path:** `TrainScreen` → `PreWorkoutPreviewSheet` (reorder via drag or arrows, swap, add, adjust sets) → `ActiveWorkoutScreen` (`useKeepAwake` active, 6-Rig `KineticEquipmentRig`, Load/Reps `FlywheelStepper`, `Log Set 1` starts timestamp-based Rest Strip, 4 s Undo toast) → `Finish` → `FinishWorkoutSheet` → `Save & Finish` → `PostWorkoutSummaryView` (optional `Edit session time`) → `Back to Train`.
- **Empty / First-Time Path:** **BROKEN (`UX-014`):** First-time weighted exercises show `0` instead of `—` and shake silently when tapping `Log Set 1`; drawer advertises `· Notes` with no notes field; RIR rail highlights `2` while saving `null`.
- **Cancel / Back Path:** **BROKEN (`UX-015`, `UX-016`, `UX-023`):** Android Back while Pocket Guard is locked minimizes the workout; Android Back inside Preview's Swap/Add sub-view closes the entire Preview sheet; manually switching exercises during the 3.2 s Auto-Next banner still jumps away to the auto-next target.
- **Error / Failure Path:** **BROKEN (`UX-009`, `UX-012`, `UX-018`):** Invisible crimson `Trash2` icon on `Discard Workout` & `Remove Exercise`; uncaught SQLite writes lock `Starting...`/`Saving...`/`Updating Time...`; backgrounding within 120 ms of a stepper edit never flushes pending writes.

### J3 — Weekly Split Customization & `Balance My Split`
- **Tap Count (Happy Path):** `4` taps (`Programs` tab → `Split Balance` → `Balance My Split` → `Apply Balanced Split`).
- **Happy Path:** Header stacks cleanly with zero `320dp` edge bleed; readable weekday chips (`Chest`, `Legs`, `Rest`); `Balance My Split` runs 3-step `CalibrationPhase` FSM, lets user override training style & toggle days/sets, commits atomically, and shows a 6.5 s Undo banner.
- **Empty / First-Time Path:** **BROKEN (`UX-022`):** Zero-match search in `Exercises` library, `AddProgramExerciseSheetBody`, and `SplitBalanceDiffSheet` picker renders an empty blank list.
- **Cancel / Back Path:** **BROKEN (`UX-023`):** Android Back inside `SplitBalanceDiffSheet`'s exercise picker closes the entire diff sheet; swipe-removing an exercise from Weekly Split has zero Undo or confirmation; `Change Split` silently overwrites custom edits.
- **Error / Failure Path:** **BROKEN (`UX-018`, `UX-005`):** `SplitBalanceDiffSheet` closes *before* `await onApprove` completes (hiding write failures); `ScrubbableRail` sub-tabs are unreachable on VoiceOver/TalkBack.

### J4 — History Review, `Edit Session` & 4-Tier Poster Export
- **Tap Count (Happy Path):** `3` taps to open Poster (`History` tab → Share icon → `Export & Share PNG`); `4` taps to edit (`History` → workout row → Pencil → `Save Session Edits`).
- **Happy Path:** Equal-height `Weight Trend` and `Strength Records` hub cards render untruncated; Daily swipe-delete has 6 s Undo; Calendar renders tapped day's workouts directly below grid; Stats KPI cards stay contained; Poster Studio captures via Skia `makeImageFromView` and disposes snapshot in `finally`.
- **Empty / First-Time Path:** **BROKEN (`UX-020`):** Switching Timeline to `Weekly`, `Monthly`, or `3 Months` with 0 sessions renders an empty void; >15 weeks/months are silently truncated with no `"Show More"`.
- **Cancel / Back Path:** **BROKEN (`UX-019`):** Android Back during `Edit Session` closes `WorkoutDetailScreen` and silently destroys all edits.
- **Error / Failure Path:** **BROKEN (`UX-019`, `UX-025`, `UX-026`):** Editing a set and tapping `Save Session Edits` directly loses the last edited weight/reps; denied Photos permission in Poster Studio has no `"Open Settings"` button; `Card Look` toggle silently does nothing under Full-Bleed photos; orphaned selfie files accumulate in `Paths.document`.

### J5 — Smart Text / CSV Import & Lossless Undo
- **Tap Count (Happy Path):** `4` taps (`Import` → paste/load/example → `Preview & Edit` → `Import N sessions`).
- **Happy Path:** Offline parser detects Strong/Hevy/FitNotes CSV or freeform notes, surfaces catalog matches + `"Keep as Custom Exercise"` + duplicate detection + conditional `KG/LB` toggle, commits atomically, and provides lossless `"Undo Import"`.
- **Empty / First-Time Path:** Empty input or 0 recognized sets shows a clear single inline error banner (PASS).
- **Cancel / Back Path:** **BROKEN (`UX-028`):** Tapping top-left Back or Android Back on `step === 'preview'` exits the entire screen instead of returning to `step === 'input'`.
- **Error / Failure Path:** **BROKEN (`UX-013`, `UX-024`, `UX-028`):** Typing decimal weights (`82.5`) strips the `.` immediately; clearing reps/duration snaps back to `1`/`45`; 3 mode pills truncate on `320dp`; no `KeyboardAvoidingView`.

### J6 — Settings, Theme, Preferences, `.haki` v4 Backup & Reset
- **Tap Count (Happy Path):** `2` taps to reach Settings (`Train` top-right avatar → `Settings & Backup`); `3` taps for double-confirm Reset.
- **Happy Path:** Signed `.haki` v4 export, dry-run verified `Merge`/`Replace` restore with clear tamper error banner, authentic metric/imperial plate inventory (`45 lb`, `25 lb`, etc. — zero `44.09 lb`), sound rail preview, and 2-step crimson Reset.
- **Empty / First-Time Path:** Clean defaults and monogram initials fallback when no avatar is set.
- **Cancel / Back Path:** **BROKEN (`UX-021`, `UX-028`):** `"Re-run Guided Setup"` has no confirmation or active-workout guard; editing name and immediately tapping Back can drop the edit before `onBlur`.
- **Error / Failure Path:** **BROKEN (`UX-018`, `UX-025`, `UX-027`):** `handleExecuteWipe` lacks `catch` error display; denied avatar permission has no `"Open Settings"` button; theme taps skip `WavefrontThemeReveal`; 4-column Focus chips truncate on `320dp`.

---

## 6. Physical Device Verification Checklist (`VERIFY-ON-DEVICE`)

Execute all 10 checks on real hardware (one compact iOS device such as iPhone SE / Mini `375pt` + one mid-tier Android device `360dp`, plus `320dp` display-size scaling):

- [ ] **D1 — VoiceOver (iOS) & TalkBack (Android) Core Loop:** Enable screen reader → navigate `Train` → `Programs` (`Weekly Split / Split Balance / Exercises`) → `History` (`Timeline / Calendar / Stats / Bests`) → `PreWorkoutPreviewSheet` → `ActiveWorkoutScreen` (`FlywheelStepper` direct edit, `RIR`, `Set Type`, `Pocket Guard`). **Pass criteria:** Focus stays trapped inside every open sheet (`accessibilityViewIsModal`), every `ScrubbableRail` option is selectable, `SwipeableRow` exposes `Delete`, and `PocketGuardOverlay` blocks background focus.
- [ ] **D2 — Layer 9998 Collision & Android Back Sweep:** Rapidly trigger `log_weight` / `muscle_detail` while dismissing `pre_workout_preview` or `poster_studio`, and press Android Back across Onboarding Steps 1–4, Pocket Guard, Preview Swap sub-view, Split Balance picker, `WorkoutDetailScreen` Edit mode, and `SmartTextImportScreen` Preview. **Pass criteria:** Zero double scrims, zero stuck viewport scale, zero app exits during Onboarding, and Back always pops the visually topmost sub-view/sheet first.
- [ ] **D3 — Daylight Paper & Dark Carbon Outdoor/Gym Contrast:** View `Train`, `Programs`, `History Stats`, `FinishWorkoutSheet`, and `SettingsVaultScreen` at 50% brightness in both themes. **Pass criteria:** Every muted label, warning banner, and destructive button icon/label is crisp and legible (`>= 4.5:1`), and `ProgramsScreen` muscle filter fade shows zero grey smudge on Daylight Paper.
- [ ] **D4 — Narrow Viewport (`320dp` Android / `375pt` iPhone SE) + 200% Font Scaling:** Enable 200% OS Font Size / iOS Dynamic Type AX3 → inspect `Train`, `ActiveWorkoutScreen` top bar (`Finish` button), `Programs` header, `Settings` Focus/Gym/Volume chips, `SmartTextImportScreen` mode pills, and `PosterStudioScreen`. **Pass criteria:** Zero clipped text, zero horizontal overflow, zero mid-word `...` truncation on headings/chips.
- [ ] **D5 — Keyboard Ergonomics & Numeric Input Torture Test (iOS & Android):** Edit sets in `WorkoutDetailScreen` and immediately tap `Save Session Edits` without dismissing keyboard; type `82.5` and clear/replace reps & duration in `SmartTextImportScreen`; type an Optional Note in `LogWeightSheetBody` (`Train`). **Pass criteria:** Final edit saves 100% accurately, decimals type smoothly, and keyboard never covers focused inputs or Save buttons.
- [ ] **D6 — Background Kill Durability & Rest Timer Wake:** Adjust a set's weight in `ActiveWorkoutScreen` and immediately force-swipe/background the app; also start a 90 s rest timer, lock the phone for 60 s, and unlock. **Pass criteria:** Last weight edit survives restart (`AppState` flush), rest timer resumes accurately at `0:30` from `endsAtMs`, and `expo-audio` cue mixes cleanly with Spotify/Apple Music (`mixWithOthers`).
- [ ] **D7 — Skia Mirror Selfie Poster PNG Export (`4:5` & `9:16`, Full Bleed & Framed 3:4):** Attach a real camera-roll photo on both iOS and Android, test `Top`/`Center`/`Bottom` focal anchor and `Balanced`/`Deep` scrim, tap `Export & Share PNG`, and inspect the exported PNG in Photos/Gallery. **Pass criteria:** Zero cropped bottom rows, crisp text legibility, zero OOM crash after 5 consecutive exports (`snapshot.dispose()`).
- [ ] **D8 — Photo Permission Deny → OS Settings Recovery:** Tap `"Don't Allow"` on iOS/Android photo picker in `SettingsVaultScreen` and `PosterStudioScreen`, then retry. **Pass criteria:** Clear message with working `"Open Settings"` button that opens the app's OS permission screen.
- [ ] **D9 — Reduced Motion Compliance:** Enable iOS `Reduce Motion` / Android `Remove Animations` → switch themes (`WavefrontThemeReveal`), open sheets, scroll tabs, and observe `AmbientWaveCanvas`. **Pass criteria:** Zero looping wave drift, instant non-vestibular theme/sheet transitions.
- [ ] **D10 — Year-2 History & 100+ Exercise Library Scroll FPS (Mid-Tier Android):** Seed 250+ workouts via `.haki` restore and scroll `History` Timeline + `Programs` Exercises library. **Pass criteria:** Steady 60 fps scroll with zero frame drops or memory spikes after switching to `FlatList`.

---

## 7. Systemic Recommendations

1. **Single Root Overlay & BackHandler Coordinator (`Layer 9998`):** Eliminating the split between `sheetStore`/`PhysicsSheetPortal` and `Phase5OverlayHost` removes an entire class of z-index, scrim, `motionField.sheetProgress`, keyboard-avoidance, and Android `BackHandler` LIFO bugs permanently. Every modal sheet in HAKI should pass through one stack manager with one `accessibilityViewIsModal` container and one `BackHandler` chain.
2. **Accessible-By-Default Kit Primitives (`mobile/src/kit/`):** Instead of patching 154 `<Pressable>` and 24 `<TextInput>` sites ad-hoc, introduce `<IconButton>`, `<ChoiceChip>`, `<SwitchRow>`, and `<NumericField>` primitives that enforce `>= 44pt/48dp` touch targets, require `accessibilityLabel`, automatically wire `accessibilityRole`/`accessibilityState`, and handle decimal/empty string drafts cleanly before committing numbers.
3. **Single Source of Truth for Theme, Typography & Contrast:** Bind `ThemeProvider` directly to `activeSessionStore.setThemePreference` (so every theme switch both animates via `WavefrontThemeReveal` and persists to SQLite), verify every foreground/background token pair with an automated WCAG 2.2 AA contrast unit test in `mobile/src/__tests__/`, and enforce `TYPOGRAPHY.*` and `SPACING.screenHorizontal` tokens via lint/review.
4. **Uniform Async Mutation & Error-Boundary Contract:** Pair a small `useAsyncAction()` hook (in-flight lock + `try/catch/finally` + standardized inline error banner) with a root `AppState` durability listener (`flushPendingSessionWrites()` + foreground clock tick) and a hydration-error fallback wired to `exportEmergencyRawBackup`, ensuring zero silent failures or stuck buttons anywhere in the app.
5. **Virtualized Lists for Multi-Year Scale:** Adopt `Animated.FlatList` on History timelines and Exercise pickers now so HAKI stays effortless at 500+ logged sessions and 200+ custom/catalog exercises without manual `"Show More"` truncation caps.
