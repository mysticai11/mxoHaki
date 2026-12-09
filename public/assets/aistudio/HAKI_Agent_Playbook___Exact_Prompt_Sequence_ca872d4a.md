# HAKI — Step-by-Step Agent Playbook (Start Here)

This folder contains **everything** your coding agent needs to transform HAKI into a calm, architectural, zero-truncation app powered by native 60–120 FPS physics—without clashing animations, broken layouts, or AI slop.

---

## How to Use These 3 Files (Zero Confusion)

1. Save all three Markdown files inside your HAKI repository at:
   - `docs/haki-overhaul/00-START-HERE-AGENT-PLAYBOOK.md` *(this file — for you)*
   - `docs/haki-overhaul/01-HAKI-UI-CRAFT-AND-DEPTH.md` *(visual craft, Dark Carbon depth, P0 bug fixes)*
   - `docs/haki-overhaul/02-HAKI-MOTION-PHYSICS-ENGINE.md` *(complete native TypeScript physics engine)*
2. Start on a fresh Git branch so you can roll back any phase safely:
   ```bash
   git checkout -b feat/haki-ui-motion-overhaul
   ```
3. Send the **4 prompts below one at a time** in exact order.
4. **Do not skip phases or combine prompts.** After each phase, test on your actual Android phone (using a dev-client or release APK with Hermes enabled—not remote JS debug mode) and make a Git commit before moving to the next phase.

---

## Prompt 1 of 4 — Read-Only Codebase Recon (Send This First)

> **Copy and paste this exact prompt to your coding agent:**

```text
Read `docs/haki-overhaul/01-HAKI-UI-CRAFT-AND-DEPTH.md` and `docs/haki-overhaul/02-HAKI-MOTION-PHYSICS-ENGINE.md` thoroughly.

DO NOT edit any files or write feature code yet. Perform a read-only audit of this repository and give me a concise, factual report covering:
1. Exact installed versions in `package.json` for: `react-native`, `expo`, `react-native-reanimated`, `react-native-gesture-handler`, `@shopify/react-native-skia`, `expo-haptics`, `expo-keep-awake`, `react-native-safe-area-context`, navigation packages, and any bottom-sheet or icon libraries.
2. Exact file paths showing how these currently work in the codebase:
   - Theme tokens & theme switching (Daylight Paper / Dark Carbon)
   - Root navigator & bottom tab bar
   - Static ruled lines / specks background
   - The `DRAG 3D` anatomy figure on Home / Train
   - Bottom sheets across the app
3. Every existing motion/layout clash currently in the codebase:
   - Legacy `TouchableOpacity` / `android_ripple` / `LayoutAnimation` / RN `Animated.Value`
   - Any `<Animated.View>` combining `layout` / `entering` / `exiting` with `useAnimatedStyle` transforming `transform` or `opacity`
   - Exact file locations of the P0 truncation, safe-area, overlap, and default-weight bugs across our Top 3 screens (Active Workout Logger, Home / Train, History).

Wait for my approval before modifying any code.
```

**Checkpoint 1:** Review the agent's short report. Check if it uses Reanimated 3.5+ vs. Reanimated 4 (note: on Reanimated 4, `runOnJS` is replaced by `scheduleOnRN` from `react-native-worklets`), and confirm whether `expo-keep-awake` needs installing.

---

## Prompt 2 of 4 — Static UI Craft, Dark Carbon Depth & P0 Fixes (Top 3 Screens First)

> **Copy and paste this exact prompt once Prompt 1 is reviewed:**

```text
Now execute Phase 2 using `docs/haki-overhaul/01-HAKI-UI-CRAFT-AND-DEPTH.md`.

Your ONLY goal in this phase is to make the static UI spotless, calm, architectural, and bug-free—DO NOT implement the Skia wave canvas or physics motion engine yet.

Tasks:
1. Upgrade the theme token system to the exact 4-Level Dark Carbon Depth Ladder (`#0E0F11` canvas, `#151619` card, `#1C1E22` elevated sheet/bar, `#0A0B0D` recessed well, `#23252A` lifted unworked anatomy muscles with subtle rim stroke) and clean Daylight Paper surfaces. Enforce strict concentric corner radii (`innerRadius = outerRadius - padding`) and single-border discipline.
2. Enforce the strict 3-Tier Button Hierarchy (max 1 solid Tier-1 CTA per screen) and eliminate every awkward truncation (`...`), box collision, and inconsistent label across our Top 3 screens:
   - Active Workout Logger (fix coaching vs. target contradiction, remove `"BW"` default on weighted/machine lifts, stop rest timer from crushing workout title, paint bottom safe-area inset, disable `Undo` when 0 sets logged, standardize mono caps labels, fix `Top / Back` label in Lift Menu).
   - Home / Train (hide duplicate floating `Resume` mini-bar when on Train, fix truncated `0w streak / 1 of 5 wk / 80 ...` meta strip, align `180°` / `FRONT · DRAG 3D` / callout cleanly inside page margins, add a quiet 2-dot Fresh/Worked legend, demote secondary buttons cleanly).
   - History (fix `Share Week` colliding with `kg`, fix `"1 sessions"` pluralization globally, remove rogue black border on blank Monday calendar cells, demote `7D/30D/90D` inside Stats to quiet inline chips, compact sparse 30-day volume card height, add chevrons and equal heights to `Weight Trend` and `Strength Record`, add dynamic scroll bottom padding when mini-player is active).
3. Standardize the bottom-sheet header across all sheets so the drag handle has dedicated vertical space (`10dp` top, `38x4dp` handle, `14dp` bottom gap) and NEVER overlaps sheet titles like `Lats & Upper Back`.
4. Unify theme naming (`Daylight Paper` / `Dark Carbon` in identical order everywhere), weight decimals (`72.0 kg`), tabular numerals (`tabular-nums`), and safe-area top masks so scrolled content never collides with the Android status bar.
5. Remove legacy conflicting animations (`LayoutAnimation`, stacked `entering` staggers on pushed screens, and duplicate static ruled lines where appropriate).

Constraints:
- Do NOT alter any SQLite schemas, offline storage, backup formats, or progression/TDEE calculation logic.
- Run `npx tsc --noEmit` after your edits and fix all TypeScript errors.
- Report exact files modified and confirm each P0 item above is fixed.
```

**Checkpoint 2:** Open the app on your real phone in both **Daylight Paper** and **Dark Carbon**. Confirm there are zero clipped labels, zero overlapping buttons, and clean depth. Then commit:
```bash
git add -A && git commit -m "phase 2: static UI craft, depth ladder, and top-3 screen P0 fixes"
```

---

## Prompt 3 of 4 — Native Physics & Motion Engine (Top 3 Screens)

> **Copy and paste this exact prompt once Phase 2 is committed:**

```text
Now execute Phase 3 using `docs/haki-overhaul/02-HAKI-MOTION-PHYSICS-ENGINE.md`.

Build the complete centralized motion engine under `src/motion/` following every module, physics constant, zero-clash rule, and Thermal Sleep requirement in the blueprint (adapting only minor API imports if Phase 1 showed Reanimated 4 `scheduleOnRN` or an existing `@gorhom/bottom-sheet` setup).

Tasks:
1. Create the shared engine files:
   - `src/motion/tokens.ts`
   - `src/motion/haptics.ts` (wired to Settings Haptics toggle with `70ms` gate)
   - `src/motion/engine.ts` (Hermes-safe `Date.now()`, lock-free flat numeric ring buffer)
   - `src/motion/RootTouchObserver.tsx` (passive `Gesture.Manual()` + `useScrollStringHandler`)
   - `src/motion/components/TactilePress.tsx` (split layout/transform safety, parallel hold-charge with `80ms` deadzone, `scrollSafe` mode)
   - `src/motion/components/ScrubbableRail.tsx` (scroll-safe horizontal scrub, rubber-band walls, auto-sleeping velocity smear, `startTransition`)
   - `src/motion/components/OdometerNumber.tsx` & `FlywheelStepper.tsx` (per-digit mechanical roll, display-unit integer stepping so pounds never drift, `adjustable` accessibility)
   - `src/motion/components/PhysicsSheet.tsx` (unified velocity sheet + viewport `0.975` Z-recession + Android `BackHandler` + `elevation: 9998`)
   - `src/motion/components/AnatomyFigureMotion.tsx` (preserves real illustrated muscle assets, inertial drag + `0° ↔ 180°` snap + smooth callout glide)
   - `src/motion/skia/AmbientWaveCanvas.tsx` (58dp taut strings, `0.028` Dark Carbon architectural rest alpha / `0.06` Daylight Paper, zero-alloc reused `SkPath`, mandatory Thermal Sleep)
   - `src/motion/skia/SakugaFXCanvas.tsx` (24-slot zero-alloc pool, strictly for New PR / Finish Workout / Plan Built ONLY)
   - `src/motion/skia/WavefrontThemeReveal.tsx` (pre-captured on press-in, `.dispose()` VRAM cleanup, non-blocking fallback)
   - `src/motion/useRestTimer.ts` (`endAt` timestamp-based + `expo-keep-awake`)
   - `src/motion/navigation.ts` (shared-axis depth stack/modal transitions)
2. Mount the root layer cake in `App.tsx` (Layer 0 `AmbientWaveCanvas` -> Layer 10 transparent-background Navigator -> Layer 9998/9999 `PhysicsSheet`, `WavefrontThemeReveal`, `SakugaFXCanvas`). Remove any remaining legacy static ruled-line background so lines never double up.
3. Wire all primitives cleanly into our Top 3 screens + Bottom Tab Bar:
   - Active Workout Logger: `FlywheelStepper` + `OdometerNumber`, `ScrubbableRail` for RIR & Set Type, Hero `Log Set` sequence (squash -> animated check -> set pill fill -> smooth `useRestTimer` swap -> PR/Finish Sakuga burst ONLY), unified `PhysicsSheet` for Exercise Menu.
   - Home / Train: `AnatomyFigureMotion` + smooth callout glide, `PhysicsSheet` for Muscle Detail / Body Weight (`72.0 kg` odometer) / Missed Workout, `TactilePress` CTAs, `useScrollStringHandler`.
   - History & Bottom Tab Bar: `ScrubbableRail` for `Timeline / Calendar / Stats / PRs` and the 3-tab bottom bar pill, animated Stats count-up, `useScrollStringHandler`.
4. Run a mandatory grep sweep confirming:
   - ZERO `TouchableOpacity` or `android_ripple` nested inside `TactilePress`
   - ZERO `<Animated.View>` nodes combining `layout`/`entering`/`exiting` with `useAnimatedStyle` transforming `transform`/`opacity`.

Constraints:
- Do NOT alter SQLite schemas, offline storage, or progression/TDEE engines.
- Run `npx tsc --noEmit` and verify zero TypeScript errors.
```

**Checkpoint 3:** Test on your real Android phone (release or dev-client build):
- Flick-scroll vertically right over the `Timeline/PRs` rail and anatomy figure (vertical scroll must never get stolen).
- Tap `TextInput` fields (Search, Body Weight note) and confirm keyboard works normally.
- Step weights in both `kg` (`2.5`) and `lb` (`220 → 225`, never `226`).
- Background the phone for 1 minute during a rest timer and return (clock must stay exact).
- Let the phone sit still for 2 seconds (strings must settle and stop burning GPU).
Then commit:
```bash
git add -A && git commit -m "phase 3: native physics & motion engine on top 3 screens"
```

---

## Prompt 4 of 4 — Full-App Propagation & Final 20-Point Sign-Off

> **Copy and paste this exact prompt once Phase 3 is committed:**

```text
Now execute Phase 4 to make the entire HAKI application cohesive, signature, and bug-free from end to end.

Apply the exact same standards from `01-HAKI-UI-CRAFT-AND-DEPTH.md` and primitives from `src/motion/` across all remaining screens:
1. **Onboarding (Steps 1–3):**
   - Step 1: `TactilePress` (`tiltMax: 3.2`) on `Daylight Paper` / `Dark Carbon` cards wired to `WavefrontThemeReveal` (`onPressIn` prepares snapshot, `onPress` reveals + emits wavefront), `ScrubbableRail` for `kg / lb`, hold-charge primary CTA.
   - Step 2: Fix CTA label (never `Finish` on Step 2 of 3), add radio indicators to every plan card, add clean bottom scroll fade above CTA dock.
   - Step 3 ("Building your plan"): Tie chronometer ring (`SPRING.chronometer`) and milestone ticks to real task completion (minimum `900ms` floor) and trigger one `IMPULSE.CELEBRATION` + `haptic.success()` when sealed.
2. **Programs & Split Balance:**
   - Fix `5-Day Prime Hypertrophy` vs `7 planned workouts per cycle` contradiction.
   - Fix cramped Split Balance day editor (2-line lift wrapping, clean single sub-line metadata, `44dp+` touch targets, drag-handle queue reorder where applicable, horizontal scroll fade on preset chips).
3. **Poster Studio:**
   - Fix top safe-area collision (`< History` / `Poster Studio`), fix 9:16 row overlaps, keep `80 kg` inline on one baseline inside Tonnage tile, replace the pixel-art padlock with a clean hairline vector icon, wire `ScrubbableRail` to Day/Week/Month and format toggles.
4. **Settings & Vault:**
   - Wire `Daylight Paper` / `Dark Carbon` toggle to `WavefrontThemeReveal` and `setHapticsEnabled` to Haptics toggle.
   - Separate destructive actions (`Discard Workout`, `Reset All Training Data`) visually with muted crimson styling and mandatory confirmation.
5. **Final Verification:**
   - Run `npx tsc --noEmit`.
   - Run the complete 20-point checklist in `01-HAKI-UI-CRAFT-AND-DEPTH.md` and the Android performance/clash checks in `02-HAKI-MOTION-PHYSICS-ENGINE.md`.
   - Provide a factual completion report listing files changed, verified checks, and any remaining limitations.
```

**Checkpoint 4:** Do a full walkthrough of every screen in both Daylight Paper and Dark Carbon, then commit:
```bash
git add -A && git commit -m "phase 4: full-app UI craft & motion engine completion"
```