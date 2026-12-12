# HAKI Mobile — Real-Device Video Audit & Flagship Screen-by-Screen Elevation Prompt

> **Context:** This prompt is grounded in a 1-hour real-device test on a flagship Android phone + frame-by-frame review of two full device screen recordings (`Record_2026-12-12-18-11-59.mp4` and `Record_2026-12-12-18-14-15.mp4`).
> **Execution Rule:** Enforce a strict **2-Stage Gate**. **Stage 1** inspects every cited file, confirms root causes with exact line numbers, and presents a clean Wave Plan — **STOP and wait for approval before editing code**. **Stage 2** executes wave-by-wave and passes all local verification gates (no EAS build dispatch).

---

## HARD INVARIANTS (NEVER VIOLATE)
1. **Domain Parity:** `diff -rq src/domain mobile/src/domain` = `0`. Never touch root Web/PWA UI files (`src/web/`, `index.html`, `vite.config.ts`).
2. **Zero Banned Primitives in `mobile/src/` & `mobile/App.tsx`:** Zero `<Modal`, `TouchableOpacity`, `android_ripple`, `BlurView`, `StyleSheet.absoluteFill*`, or `runOnJS(`.
3. **Preserve New Flagship Brand Icon Pack:** Do NOT overwrite `mobile/assets/icon.png`, `android-icon-*.png`, `splash-icon.png`, or `favicon.png`.
4. **Offline-First & Zero Data Loss:** SQLite WAL v5 remains single source of truth; zero network calls; `mobile/package-lock.json` stays synced (`npm ci --include=dev` exits `0`).

---

## PART 1 — CRITICAL REAL-DEVICE BUGS (USER-REPORTED + CAUGHT IN RECORDINGS)

### 1. Sheet `×` Close Buttons Are Dead Across the Entire App (P0 — Confirmed in Video)
- **Observed Symptom:** Tapping the top-right `×` close button on bottom sheets (`Exercise Details`, `PreWorkoutPreviewSheet`, `Change Split`, `Weight Trend`, `Muscle Detail`) plays a press flash but **does not close the sheet**—the user is forced to swipe down manually to dismiss.
- **Root Cause to Audit & Fix:** In `PhysicsSheet.tsx` and `Phase5OverlayHost.tsx`, the sheet header's `Gesture.Pan()` drag-to-dismiss gesture (or nested `TactilePressable` scroll-cancel handler) is intercepting/swallowing taps on the `×` close button.
- **Fix:** Isolate the `×` close button outside or above the header pan-gesture responder (e.g. `simultaneousWithExternalGesture` / `.blocksExternalGesture` exclusion, or scope the drag pan strictly to the grabber + title area excluding the `×` button's `48×48dp` hit zone) and verify 1-tap dismissal works 100% reliably on every single sheet.

### 2. `SlideToLogBar` Slide-Right Gesture Is Dead on Android (Only Tap Works) (P0 — Confirmed in Video)
- **Observed Symptom:** Dragging horizontally on `SlideToLogBar` does not slide the thumb—only tapping commits the set.
- **Root Cause to Audit & Fix:** Audit `SlideToLogBar.tsx` + parent `ScrollView` + `RootTouchObserver.tsx`. Ensure `Gesture.Pan()` has `.activeOffsetX([-6, 6]).failOffsetY([-18, 18])` (and `.shouldCancelWhenOutside(false)`), runs in `Gesture.Exclusive(pan, tap)` with clean `worklet` translation updates, and is NEVER blocked by parent scroll or touch observers. Both **instant tap** AND **smooth 1:1 slide-right latch** must work effortlessly on real Android hardware.

### 3. Undo Toast Overlaps & Destroys the Active Exercise Title (P0 — Confirmed in Video)
- **Observed Symptom:** After every logged set, the Undo pill (`Set 1 logged ↺ Undo` / `Logged Seated / Lying Leg Curl · S2 ↺ Undo`) floats directly over the active exercise title (`Standing Calf Raise`, `Hack Squat Machine`, `Machine Shoulder Press`), slicing the title in half and ruining the logger's aesthetics.
- **Fix:** **NEVER position the Undo pill over the exercise title.** Dock the compact Undo whisper pill cleanly in a dedicated non-overlapping slot **directly above the bottom Quick-Lift Queue bar** (or cleanly inside the top status strip replacing `EX 2/4 · 00:11` while keeping the Exercise Title 100% unobstructed at all times).

### 4. Poster Studio Export Captures Wrong/Stale Workout & Drops Mirror Selfie + `//` Bug + Missing Save-to-Gallery (P0 — Caught in Video!)
- **Observed Symptoms:**
  1. **Critical Export Bug (Caught in Video):** Preview showed the user's real workout (`Legs & Shoulders B · 1,225 kg · 31 min · Lifter`) WITH their mirror selfie photo, yet tapping `Export & Share PNG` exported a completely different stale/sample workout (`Mystic · 2,972 kg · 47 min · Dumbbell Romanian Deadlift`) **with no photo**! Audit `PosterStudioScreen.tsx` & `PosterCard` capture ref (`react-native-view-shot` / Skia `makeImageSnapshot`) to ensure the exported PNG captures the **exact live workout, author name, and user mirror selfie** 1:1 with the preview.
  2. **Remove `//` Typography Glitch:** In the poster footer (`HAKI // 31 MIN · 1,225 KG · 2 PRS · 2026.12.12`), remove the ugly `//` separator and use clean Swiss typographic middots (`HAKI · 31 MIN · 1,225 KG · 2 PRS · 2026.12.12`).
  3. **Two Separate Export Actions:** Replace the single `Export & Share PNG` button with **two clean side-by-side actions**:
     - **`Save to Gallery`** (writes the rendered PNG directly to the device photo gallery via `expo-media-library` with clean permission handling + `Saved to Gallery` confirmation toast).
     - **`Share`** (opens the native Android/iOS share sheet via `expo-sharing`).

### 5. Sluggishness on Flagship Hardware + Jarring / Inconsistent Navigation & Broken Scroll Positions (P0 — Confirmed in Video)
- **Observed Symptoms:**
  1. **Sluggish feel on a flagship Android phone** while some screens snap open abruptly with zero transition (`0 ms` cut) and others lag (`Starting Workout...` stall).
  2. **Broken scroll positions:** Navigating to `Onboarding` Steps 2–3, `History → Bests`, `Programs → Exercises`, or `Train` frequently opens scrolled halfway down or at the bottom instead of the top!
- **Root Causes & Architectural Fixes:**
  1. **Eliminate Flagship GPU/JS Bottlenecks:**
     - Audit `VolumetricDepthCanvas.tsx`: running a full-screen 1440p SKSL per-pixel shader on every touch frame + simultaneous `TactilePressable` / `OdometerNumber` / `ScrollView` compositing adds real GPU frame latency on Android. Optimize the SKSL shader (avoid redundant `exp()` / `pow()` / vignette math per pixel, freeze `Canvas` redraws immediately when `energy < 0.005` and `bloomIntensity < 0.005`, and ensure zero React re-renders during touch/scroll).
     - Audit `Starting Workout...` stall (`PreWorkoutPreviewSheet` → `ActiveWorkoutScreen`): move non-critical post-navigation work out of the tap handler so opening Active Workout starts its GPU transition on the very next frame (`< 16 ms`).
  2. **Unified, Cohesive Navigation Motion System (`AppNavigator.tsx`):**
     - **Main Tabs (`Train ↔ Programs ↔ History`):** Consistent directional horizontal glide (`translateX: ±14 dp → 0` + `opacity: 0.7 → 1`, `200 ms` crisp `Easing.out(Easing.cubic)` — never `0 ms` harsh cut, never slow).
     - **Fullscreen Detail / Utility Overlays (`Settings`, `Smart Import`, `Workout Detail`, `Exercise Baselines`, `Poster Studio`):** Consistent smooth horizontal push/pop (`translateX: 24 dp → 0` + `opacity`, `220 ms` crisp ease-out) so every overlay opens from the exact same spatial grammar—never random bottom/middle/instant pops.
     - **Active Workout Cockpit:** Smooth dedicated vertical rise (`translateY: 28 dp → 0` + `opacity`, `240 ms`) with persistent `BottomDock` cleanly sliding away.
     - **Bottom Sheets:** Consistent bottom-up critically damped spring (`stiffness: 320, damping: 32, mass: 0.85` — snappy, never sluggish).
  3. **Scroll-to-Top Guarantee:** Reset `ScrollView` / `FlatList` scroll offset to `y = 0` deterministically whenever entering a fresh Onboarding step (`Step 1 → 2 → 3 → 4`), opening a fullscreen overlay (`Settings`, `Smart Import`, `Workout Detail`, `Exercise Baselines`), or switching sub-rails (`Weekly Split / Split Balance / Exercises`, `Timeline / Calendar / Stats / Bests`).

### 6. Clipped `OdometerNumber` Digits & Over-Aggressive PR Chime Audio (P1 — Caught in Video!)
- **Observed Symptoms:**
  1. During rapid weight changes (`72.5 kg`, `32.5 kg`), the `DigitDrum` vertical mask clips digits mid-roll. Increase the drum line-height / vertical padding headroom inside `OdometerNumber.tsx` so digits never clip during smear-snap.
  2. The two-tone `PR` chime fires on ordinary Set 1 / Set 2 logs (even back-to-back on the same exercise!) and on Session Complete, feeling noisy and arcade-like. Strictly gate `pr_chime.wav` so it fires **at most once per exercise per session** and **ONLY** when beating an actual prior historical working PR (never on first-ever logged baseline sets or Session Complete).

### 7. Smart Import "Also Seed Personal Records" Does Not Immediately Reflect in `History → Bests` (P1 — Caught in Video!)
- **Observed Symptom:** Importing 6 lifts in Baselines mode with `"Also seed Personal Records from these weights"` checked showed `Import Saved`, yet tapping `Done` returned to `History → Bests` without showing the newly seeded records.
- **Fix:** Verify `SmartTextImportScreen` / `vaultRepository` persists seeded PRs cleanly and immediately bumps `factsVersion` / refreshes `HistoryScreen` selectors so `History → Bests` reflects all seeded records on Frame 1.

---

## PART 2 — NEW UX & GESTURE UPGRADES (USER-REQUESTED)

### 8. Dedicated "Exercise Baselines / Starting Weights" Screen (Accessible from Programs & Settings)
- **Requirement:** Add a clean, dedicated **`Exercise Baselines`** fullscreen screen (accessible via a clear row in `Settings` AND a compact `Baselines` entry button in `Programs → Exercises` header).
- **Capabilities:**
  - Search + muscle-group filter chips (`All`, `Chest`, `Back`, `Shoulders`, `Quads`, `Hamstrings`, `Arms`, `Core`) over a **unified hairline-divided list** of all exercises.
  - Shows each lift's current working baseline (`80 kg × 8`) or `Not set` right-aligned.
  - 1-tap inline quick-edit stepper/sheet to set, adjust, or clear any exercise's working baseline weight & target reps—persisted atomically to SQLite and `.haki v4` vault, with zero clutter.

### 9. Gesture-First Reorder & Swipe-to-Delete (Remove Physical `↑`/`↓` & Trash Buttons!)
Replace cluttered physical up/down arrows and red trash icon buttons with clean, tactile, interruptible gestures across all 4 surfaces:
1. **Pre-Workout Session Preview (`PreWorkoutPreviewSheet.tsx`):** Remove physical `↑`/`↓` arrows and red trash buttons. Use a subtle left **grip handle (`≡`) with smooth vertical drag-to-reorder** + **swipe-left to remove** (with 6s Undo toast). Keep only compact set-count stepper + swap action cleanly aligned.
2. **Active Workout Session Queue (`WorkoutSubSheets.tsx`):** Remove physical `↑`/`↓` and delete buttons → **vertical drag-to-reorder** + **swipe-left to remove** (with Undo).
3. **Programs → Weekly Split Day List (`ProgramsScreen.tsx`):** Remove physical `↑`/`↓` arrow buttons → **vertical drag-to-reorder** + **swipe-left to remove**.
4. **Weight Trend / Recent Weigh-Ins (`HistorySheets.tsx`):** Remove physical red trash buttons on every weigh-in row → wrap rows in **`SwipeableRow` swipe-left to delete** (with 6s Undo).

### 10. Active Workout Logger — Radical Declutter & Minimal Fast-Logging Redesign (`ActiveWorkoutScreen.tsx`)
- **Problem:** Current cockpit card stacks 10+ competing rows (`Rest` banner + `Set` chips + `PR PACE` + `LAST` + `Warm-up` + Weight box + Vernier + Reps + RIR + `Pin setup · Add note` + `Log Set` + `Review & Save` + Queue), making it feel cramped and busy.
- **Flagship Minimal Redesign:**
  - **Clean Top Bar:** `←` | `EX 1/4 · 00:12` | Lock | `Finish`. Exercise title sits cleanly below with **zero overlapping toasts**.
  - **Calm Equipment Stage:** Frameless 2.5D rig + single concise 1-line load readout below.
  - **Streamlined Cockpit Card (Only What You Touch Between Heavy Sets):**
    - Row 1: Compact Set pills (`S1`, `S2`, `+`) on left; single `···` menu button on right (move `Warm-up`, `Pin setup`, `Add note`, `Save as Baseline`, and `Add Warm-Up Ramp` cleanly inside `···` — show a tiny non-intrusive `W` badge only when the current set IS marked warm-up).
    - Row 2: Single subtle inline `LAST: 80 kg × 8` 1-tap Ghost Target chip (left) — remove noisy `FIRST LOGGED BASELINE` and `PR PACE` clutter badges (communicate PR pace calmly via the subtle anodized copper tint on the Log bar itself!).
    - Row 3: **Hero Weight Well** (`−  80 kg  +` with smooth horizontal scrub + knurled vernier strip, generous breathing room, unclipped odometer digits).
    - Row 4: **Compact Reps & RIR Row** (`REPS − 8 +` | `RIR 0 1 2 3`) with clean spacing.
    - Row 5: **Dual-Mode `SlideToLogBar`** (both 1-tap AND buttery 1:1 slide-right working on Android).
  - **Floating Rest & Undo:** Compact Rest pill docked cleanly between cockpit and queue (or cleanly integrated without shifting the cockpit vertically), and non-overlapping Undo pill docked cleanly above the Queue bar.

### 11. Anatomical Figure — True Smooth 360° Turntable Rotation (`SculptedAnatomyStage.tsx`)
- **Requirement:** Currently the anatomy stage hits a hard stop at `0°` (Front) and `180°` (Back) and doesn't rotate continuously 360° from all angles.
- **Upgrade:** Upgrade `SculptedAnatomyStage` into a **continuous, infinite 360° horizontal drag turntable** (removing the `Math.max(0, Math.min(180, ...))` wall so dragging left or right spins continuously `0° → 90° → 180° → 270° → 360°` with inertial momentum, snapping smoothly to the nearest clean viewing quadrant `0° Front / 90° Right Profile / 180° Back / 270° Left Profile` or continuous 360° perspective-foreshortened silhouette).
  - If side-profile studio assets are not bundled yet, synthesize crisp matching monochrome **Left & Right Lateral Profile** silhouettes/paths in `anatomyVectors.ts` (or render a clean multi-angle 360° Skia vector/mesh sculpture layer seamlessly integrated with the existing 14-muscle fatigue coloring and monochrome fresh policy) so all 4 quadrants (`Front`, `Right`, `Back`, `Left`) rotate smoothly 360° with zero blank frames and full muscle tap inspection.

### 12. Settings Page — Executive Swiss-Hardware Redesign (`SettingsVaultScreen.tsx`)
- **Problem:** Currently feels bulky with tall boxed theme cards, heavy checkboxes, and a sprawling plate chip wall.
- **Redesign:**
  - **Compact Profile Header Row:** Avatar + Name + Training Focus pill inside a single refined surface card (tap to edit).
  - **Unified Hairline-Divided Grouped Sections** (Linear / Apple Settings / Things 3 craft):
    - **Appearance & Feedback:** Compact 3-segment `ScrubbableRail` (`System | Paper | Carbon`), compact `Sound Cues` rail (`Off | Subtle | Crisp`), and a sleek native-feel animated toggle switch for `Tactile Haptics` (replacing the clunky green square checkbox).
    - **Training Setup:** `Weight Unit` (`kg | lb`) with subtle 1-line plate summary text (remove the 6-chip pill wall), `Gym Equipment`, `Default Rest Timer`, `Weekly Volume Target`, and a direct **`Exercise Baselines`** row opening the new Baselines screen.
    - **Vault & Data:** Clean hairline rows for `Import Notes or CSV`, `Export .haki Backup`, `Restore Backup`, `Restore Safety Snapshot`, and `Re-run Guided Setup`.
    - **Danger Zone:** Calm, restrained bottom `Reset All Data` action (inline 2-step confirmation, zero loud giant red box).

### 13. Crisp, Unmistakable Micro-Interactions & Screen-by-Screen Craft Audit
- Upgrade tactile feedback so it feels **sharp, snappy, and unmistakably premium** (never mushy or weak):
  - Pair every primary tap, stepper detent, switch toggle, drag-reorder pickup/drop, swipe-delete threshold, and set latch with calibrated Android haptics + tight, zero-lag `140–200 ms` critically damped / subtle-overshoot GPU spring response.
  - Perform a final **screen-by-screen polish pass** across **all 9 screens** (`Onboarding`, `Train`, `Programs`, `Exercise Baselines`, `History`, `Workout Detail`, `Active Workout`, `Smart Import`, `Poster Studio`, `Settings`) checking spacing rhythm, typography contrast, unified hairline groups, zero overflow/truncation at `360–430dp`, and zero blank frames.

### 14. Dynamic Equipment Rigs (`KineticEquipmentRig.tsx`) — Instant, Crisp 120 Hz Mechanical Feel (Beat the Web Version)
- **Observed Symptom:** When increasing or decreasing weight on the Barbell, Cable Stack, 45° Sled, Dumbbells, Belt, or Kettlebell rigs, the mobile visual instrument lags behind rapid taps and feels sluggish/mushy compared to the snappier Web version.
- **Root Causes to Audit & Fix:**
  - Isolate `KineticEquipmentRig` inside a strict `React.memo` leaf driven by primitive props (`weightKg`, `equipmentType`, `unit`, `logPulseKey`) so tapping `−`/`+` or scrubbing does NOT trigger cascading parent re-renders or re-allocate SVG/Skia path geometry every tick.
  - Tighten all rig motion physics (barbell plate slide-in, cable stack pin travel, sled plate stacking, dumbbell collar expansion, clack recoil) to **crisp, snappy mechanical springs** (`stiffness: 380–460, damping: 28–32, mass: 0.65`, calling `cancelAnimation(...)` immediately on rapid taps so consecutive `+2.5 kg` presses stay 100% locked to finger speed with zero catch-up lag).
  - Elevate the visual finish of all 6 rigs (crisp machined bevels, clean specular metallic edge highlights, sharp weight engravings, and smooth pin/plate detent snap) so the mobile rigs look and feel **sharper and more premium than Web**.

---

## EXECUTION PROTOCOL (STRICT 2-STAGE GATE)

1. **Stage 1 (READ-ONLY — STOP FOR APPROVAL):** Inspect every affected file in `./mobile/`, produce a concise file-and-line root-cause table for Items 1–14 (especially confirming exact causes for dead `×` sheet buttons, dead `SlideToLogBar` drag, Poster Studio wrong-workout export, and flagship sluggishness), and present a clean 3-Wave execution plan. **Wait for explicit approval before modifying code.**
2. **Stage 2 (Wave-by-Wave + All 7 Local Gates):** Implement Waves 1–3 cleanly with regression tests for all new/fixed behaviors (sheet `×` dismiss, `SlideToLogBar` pan + tap, Poster Studio live workout + photo capture, Exercise Baselines screen, swipe-to-delete + drag-reorder, 360° anatomy angle wrapping, and PR seeding refresh), then verify all 7 gates (`diff -rq src/domain mobile/src/domain` = `0`, `tsc --noEmit` = `0`, `npm run test:all` 100% green, 0 banned primitives, `npm ci --include=dev` = `0`, root Web build untouched & green, lifecycle/scroll-reset audit). Do NOT dispatch an EAS build.
