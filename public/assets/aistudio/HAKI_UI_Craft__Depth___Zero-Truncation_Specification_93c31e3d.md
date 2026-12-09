# HAKI — UI Craft, Architectural Depth & Zero-Truncation Specification

> **Role:** Principal Product Designer & Staff React Native UX Engineer  
> **Objective:** Make every static screen in HAKI look calm, clean, architectural, and unmistakably premium—eliminating every truncation, button clash, overlap, and data inconsistency **without adding AI slop or gimmicks.**  
> **Priority Order:** Top 3 daily screens first (**Active Workout Logger**, **Home / Train**, **History**), followed by Onboarding, Programs & Split Balance, Poster Studio, and Settings.

---

## 1. Visual Identity & Anti-Slop Constitution

HAKI is a precision strength-training instrument used one-handed between heavy sets in dim gyms and bright daylight.

### Core Laws
1. **Subtractive Restraint:** When a screen feels busy or cluttered, **remove** competing borders, heavy shadows, or duplicate buttons before adding anything new.
2. **Architectural Calm at Rest:** Every screen must look balanced and intentional in a frozen screenshot before a single animation plays.
3. **Preserve HAKI's Typography Trio:** Keep the editorial serif display headings (`Fraunces`), crisp sans body/controls (`Inter`), and tabular monospace telemetry (`JetBrains Mono`).
4. **Zero AI Slop:** Strictly forbidden across the entire app:
   - Neon glows, iridescent/rainbow chrome rims, or gratuitous gradients.
   - Heavy stacked glassmorphism blurs that hurt Android GPU performance.
   - Fake motivational AI banners, decorative badges, or novelty widgets.
   - Clashing pixel-art icons or mixed stroke-weight icon sets.
   - Lighter "inner wells" inside cards with mismatched corner radii or thin stray highlight arcs at card corners.

---

## 2. Color Depth System — Architectural Dark Carbon & Daylight Paper

Dark Carbon must be **neither pitch-black void (`#000000`) nor washed-out muddy grey (`#222222`)**. Use a calibrated 4-level obsidian depth ladder with subtle `1dp` directional hairlines so surfaces float cleanly in physical space.

### 2.1 Dark Carbon 4-Level Depth Ladder
| Layer | Token Role | Hex / Value | Border / Edge Treatment |
| :--- | :--- | :--- | :--- |
| **L0 — Canvas** | App background behind all content | `#0E0F11` | Matte obsidian base (with `0.028` rest alpha acoustic lines) |
| **L1 — Primary Surface** | Standard cards, lift cards, hub tiles | `#151619` | `1dp` border `rgba(255,255,255,0.08)` + subtle top specular lip `rgba(255,255,255,0.05)` |
| **L2 — Elevated Surface** | Bottom sheets, modals, floating mini-bar, active tab pill | `#1C1E22` | `1dp` border `rgba(255,255,255,0.12)` + soft shadow |
| **L3 — Recessed Well** | Segmented rail tracks, search bars, text inputs | `#0A0B0D` | `1dp` inset border `rgba(255,255,255,0.06)` |
| **Primary Ink** | Headings, key metrics, Tier-1 button fill | `#F3F1EA` | High legibility without harsh `#FFFFFF` halation |
| **Muted Ink** | Subtitles, secondary telemetry | `#9A9891` | WCAG AA compliant against L0/L1/L2 |
| **Anatomy Neutral Fill** | Unworked muscle groups on body map | `#23252A` | `1dp` silhouette rim stroke `rgba(255,255,255,0.14)` so the body never vanishes |
| **Semantic Fresh / Positive** | Ready muscles, completed sets, consistency | `#6CAE86` | Soft tint fill `rgba(108,174,134,0.15)` |
| **Semantic Worked / Danger** | Fatigued muscles, destructive actions | `#DF525B` | Soft tint fill `rgba(223,82,91,0.15)` |

### 2.2 Daylight Paper Depth Ladder
| Layer | Token Role | Hex / Value | Border / Edge Treatment |
| :--- | :--- | :--- | :--- |
| **L0 — Canvas** | Archival warm notebook background | `#F1EDE4` | `0.06` rest alpha ruled lines |
| **L1 — Primary Surface** | Cards & containers | `#FAF8F4` | `1dp` border `rgba(20,21,24,0.085)` + whisper shadow (`rgba(20,21,24,0.05)`, radius `14`, offsetY `6`) |
| **L2 — Elevated Surface** | Bottom sheets, modals, active tab pill | `#FFFFFF` | `1dp` border `rgba(20,21,24,0.11)` |
| **L3 — Recessed Well** | Segmented rail tracks, inputs | `#E2DCD0` | `1dp` border `rgba(20,21,24,0.08)` |
| **Primary Ink** | Headings, primary button fill | `#141518` | Crisp ink contrast |
| **Muted Ink** | Subtitles, secondary telemetry | `#5C5952` | WCAG AA compliant |
| **Semantic Fresh / Positive** | Ready muscles, completed sets | `#2F6D4F` | Soft tint fill `rgba(47,109,79,0.12)` |
| **Semantic Worked / Danger** | Fatigued muscles, destructive actions | `#B83B42` | Soft tint fill `rgba(184,59,66,0.12)` |

---

## 3. Strict 3-Tier Button Hierarchy & Concentric Geometry

### 3.1 Eliminate Competing Buttons (Max 1 Primary Per Screen)
| Tier | Visual Style | Height | Rule |
| :--- | :--- | :---: | :--- |
| **Tier 1 — Primary** | Solid high-contrast fill (`Primary Ink` bg, `Canvas` text), full pill (`999dp`) | `54 dp` | **Maximum 1 per screen** (`Start / Resume`, `Log Set`, `Prepare My Plan`, `Save Weigh-In`). |
| **Tier 2 — Secondary** | `L1` surface fill, `1dp` subtle border, zero heavy shadow | `46–48 dp` | Supporting actions (`Quick Fresh`, `Energy`, `Undo`, `History`, `Full Trend`). |
| **Tier 3 — Utility / Ghost** | Borderless text + chevron, or quiet dashed/recessed chip | `36–42 dp` *(with `hitSlop` to `48dp`)* | Low-weight actions (`Catch up ›`, `+ Empty Workout`, `< Minimize`, `7D / 30D / 90D`). |
| **Destructive** | Semantic crimson text + subtle crimson hairline border | `48 dp` | Always separated visually from Tier 1 and protected by confirmation (`Discard Workout`, `Remove Lift`, `Reset All Data`). |

### 3.2 Concentric Corner Radius Law
Every nested active thumb, pill, or inner surface must satisfy:
$$r_{\text{inner}} = \max(4,\; r_{\text{outer}} - \text{padding})$$
- Standard segmented rail: `borderRadius: 16`, `padding: 4`, `height: 48` $\rightarrow$ inner active thumb `borderRadius: 12`.
- Compact segmented rail: `borderRadius: 13`, `padding: 3`, `height: 40` $\rightarrow$ inner active thumb `borderRadius: 10`.
- Remove all mismatched top-corner highlight arcs and double-bordered inner boxes.

### 3.3 Typography, Consistency & Iconography
- **Tabular Numerals Everywhere:** Apply `fontVariant: ['tabular-nums']` to every timer, rest countdown, weight, rep counter, set ratio, percentage, and date.
- **Single Label Casing System:** Use `JetBrains Mono` uppercase (tracked `0.07em`) strictly for section eyebrows and compact telemetry; use `Inter` sentence case for headings, buttons, and form helpers (fix mixed `Reps left in tank` next to uppercase mono headers).
- **One Theme Naming Pair Everywhere:** Always `Daylight Paper` and `Dark Carbon` in the exact same order across Onboarding, Settings, and Poster Studio (remove `Carbon Dark | Cotton Paper` mismatches).
- **One Selection Language:** Solid fill = selected for rails and chips; consistent right-aligned radio circle (hollow unselected / filled selected) on **every** selectable list card.
- **Unified Vector Icons:** Use one clean geometric line-icon family (`1.75dp` stroke, rounded caps, e.g. `lucide-react-native`). Replace the hexagon `Train` tab icon, the spinner-like dashed `Settings` icon, and the pixelated padlock in Poster Studio.
- **Pluralization & Decimals:** Use a shared `pluralize(n, singular, plural)` helper everywhere (`1 session` vs. `2 sessions`). Format body weight consistently to 1 decimal place (`72.0 kg` in header, sheet, and trend).

---

## 4. Zero-Truncation & Safe-Area Architecture

1. **Zero Clipping on Core Data:**
   - Never truncate exercise names mid-word on single cramped lines (`Romanian Dea...`, `Incline Barb...`). Put lift names in `flex: 1, minWidth: 0` with `numberOfLines={2}`, paired with a `flexShrink: 0` right-aligned `tabular-nums` column.
   - Keep numeric values and units locked on one line (`80\u00A0kg`, never `80` stacked over `kg`).
   - Never force 4 wide labels into one narrow segmented rail (`Top+Back...`). Shorten cleanly (`Top / Back`) or use a 2-row chip grid.
2. **Safe Areas & Scroll Masks:**
   - Every root screen, pushed screen, and full-screen modal (**Poster Studio**, **Active Workout**) must apply `paddingTop: insets.top + 8`.
   - Align top-level tab titles (`Train`, `Programs`, `History`) to the exact same vertical inset (eliminate the `~24dp` height mismatch).
   - Place a subtle solid-to-transparent safe-area scrim (`height: insets.top + 10`) above scrollable views so cards never visually collide with the Android status bar clock/icons.
   - Paint every bottom sticky bar cleanly across `insets.bottom` (no unpainted background strip showing under the Logger action dock).
   - Dynamically add `miniPlayerHeight + 16dp` to every `ScrollView` / `FlatList` `contentContainerStyle.paddingBottom` whenever the floating `Resume` bar is visible.
3. **Minimum Touch Targets:** Enforce `$48 \times 48\text{ dp}$` effective hit area on every button, close icon, chip, and reorder control (using `hitSlop` on compact visual elements).

---

## 5. Complete P0 Bug Registry (Fix Before Motion Polish)

| # | Screen | Exact Bug to Eliminate | Required Fix |
| :-: | :--- | :--- | :--- |
| **1** | **Active Logger** | Machine & barbell lifts (`Leg Press`, `RDL`, `Leg Extension`, `Shoulder Press`, `Lateral Raise`) default to `"BW"`. | Default `"BW"` **only** for bodyweight-flagged exercises. Weighted lifts prefill last load or honest empty `"—"`. |
| **2** | **Active Logger** | Coaching cue contradicts target (`aim for 9 reps` vs `Target: 2.5 kg x 8`) + orphan wrap `"8)."`. | Drive both lines from one shared progression target source and clean copy wrapping. |
| **3** | **Active Logger** | Starting rest timer expands capsule and crushes `Legs & Shoulders A` into `Legs & Sho...` with a layout jump. | Reserve stable left title space (`minWidth: '44%'`) and keep active rest capsule compact (`02:29 | +30s | ×`) with zero reflow jump. |
| **4** | **Active Logger** | Unpainted bottom safe-area strip below white dock; `Undo` enabled at 0 logged sets; `Finish` has no confirmation. | Paint dock through `insets.bottom`; disable `Undo` when `loggedSets === 0`; show clean confirmation sheet on `Finish` separating `Save & Finish` from crimson `Discard Workout`. |
| **5** | **Home / Train** | Active session shows BOTH big `Resume` CTA and floating `Resume` mini-bar underneath. | Hide floating mini-bar on **Train**; show elapsed timer + `x/y sets` directly inside the upgraded Tier-1 `Resume` CTA. Keep mini-bar on **Programs** & **History** only. |
| **6** | **Home / Train** | Telemetry strip truncates (`0w streak / 1 of 5 wk / 80 ...`); `180°` / `FRONT DRAG 3D` / callout break horizontal page margins; red/green figure colors unexplained. | Condense telemetry (`0w streak · 1/5 wk · 80 kg`), align all HUD controls strictly inside `20dp` page margins, merge `FRONT / DRAG 3D` into one quiet chip, add minimal 2-dot `Fresh / Worked` legend. |
| **7** | **History (Timeline)** | `kg` overlaps the `Share Week` button; `"1 sessions"` grammar error; ragged exercise columns. | Two-column flex header (`flex: 1` left, `flexShrink: 0` `Share Week` right, `gap: 12`); pluralize helper; clean left-name / right-tabular-summary grid. |
| **8** | **History (Calendar)** | Leading blank Monday cell renders a rogue black border outline. | Render blank offset cells as completely inert `<View />` with zero border or press handler. |
| **9** | **History (Stats)** | Heavy double-stacked segmented rails (`Timeline..PRs` + `7D/30D/90D`); oversized 650dp empty box for 1-dot 30-day chart; floating mini-bar clips `MUSCLE BALANCE HEAT MAP`; scrolled cards clash with status bar. | Demote `7D/30D/90D` to quiet inline chips (`height: 28dp`); cap sparse chart card height cleanly (`~180dp`); add dynamic bottom scroll padding + top safe-area scrim. |
| **10** | **History (Hub)** | `Weight Trend` and `Strength Record` wrap unevenly and lack tap affordance. | Lock matching `minHeight: 96`, top-aligned titles, and add subtle right chevrons (`›`). |
| **11** | **All Bottom Sheets** | Drag handle overlaps `Lats & Upper Back` title; handle missing on `Log body weight` and `Adjust missed workout`; body weight displays `72` instead of `72.0`. | Dedicated non-overlapping `SheetHeader` (`10dp` top → `38×4dp` visible handle → `14dp` gap → title) on every sheet; enforce `toFixed(1)` body weight formatting everywhere. |
| **12** | **Lift Menu & Split Balance** | `Top+Back...`, `Incline Barb...`, `Chest-Sup...`, `Full Body 3-Da...` truncate; tiny `↑ / ↓ / ×` buttons; cramped 4-line meta. | Shorten to `Top / Back`; allow 2-line lift wrapping + 1 clean sub-line (`sets × reps · rest`); enforce `44dp+` hit areas or drag-handle reorder; add soft right fade on horizontal preset chip strips. |
| **13** | **Poster Studio** | Header collides with Android status bar; 9:16 rows overlap icon tile & `5 LIFTS LOGGED`; `80 / kg` wraps onto 2 lines; clashing pixel padlock. | Add `insets.top + 8`; lock `80 kg` inline on one baseline; dynamically cap visible rows by aspect ratio with `>= 16dp` footer clearance; replace pixel padlock with hairline vector seal. |
| **14** | **Onboarding** | Step 2 of 3 CTA says `Finish`; 4th card (`Notes or CSV`) clips abruptly behind CTA dock; only card 1 has radio dot. | Label CTA `Prepare My Plan` / `Next: Build`; add bottom fade mask above CTA dock; show radio indicators on all plan cards. |
| **15** | **Programs & Settings** | `5-Day Prime Hypertrophy` says `7 planned workouts per cycle`; `Reset All Training Data` looks identical to `Export`. | Show accurate `5 training days · 2 recovery days`; isolate `Reset All Training Data` in a crimson Danger Zone with confirmation. |

---

## 6. 20-Point Real-Android Sign-Off Scorecard

Verify every item on a physical Android phone in **both** Daylight Paper and Dark Carbon at `1.0x` and `1.3x` system font scaling:

- [ ] **1.** Zero status-bar collisions on Poster Studio, Active Logger, and scrolled History/Programs.
- [ ] **2.** Zero floating mini-bar overlaps on any scrollable screen (`Train` uses one unified Resume CTA).
- [ ] **3.** Zero text/button collisions (`Share Week` + `kg`, active rest timer + workout title, Poster 9:16 rows).
- [ ] **4.** Zero awkward truncations (`Top / Back`, `80 kg`, Split Balance lifts, preset chips with scroll cue).
- [ ] **5.** Weighted/machine lifts never default to `"BW"`; coaching cue and target always match.
- [ ] **6.** Every bottom sheet has a visible grab handle with clean vertical clearance above its title.
- [ ] **7.** Empty leading/trailing calendar cells have zero border or selection styling.
- [ ] **8.** All segmented rails and thumbs obey concentric corner math with clean single borders.
- [ ] **9.** Every screen has at most ONE solid Tier-1 primary action (clear 3-tier visual calm).
- [ ] **10.** Dark Carbon exhibits unmistakable 4-level obsidian depth (never flat pitch-black, never washed grey) with clearly visible unworked anatomy contours.
- [ ] **11.** Destructive actions (`Discard Workout`, `Reset All Training Data`) are crimson, visually separated, and confirmed.
- [ ] **12.** `Undo` is disabled when 0 sets are logged; `Finish` opens a clean confirmation sheet.
- [ ] **13.** Theme naming (`Daylight Paper` / `Dark Carbon`) and order are identical everywhere.
- [ ] **14.** All timers, weights, reps, and stats use `tabular-nums` with zero horizontal jitter.
- [ ] **15.** Pluralization (`1 session` / `2 sessions`) and weight decimals (`72.0 kg`) are consistent everywhere.
- [ ] **16.** Muscle map displays a quiet 2-dot legend (`Fresh` / `Worked`) inside standard margins.
- [ ] **17.** Stats uses lightweight inline `7D / 30D / 90D` chips and compact low-data chart height.
- [ ] **18.** Poster Studio renders `80 kg` inline on one baseline with a hairline vector icon (no pixel art).
- [ ] **19.** All touch targets meet `$48 \times 48\text{ dp}$` effective hit area and pass TalkBack + `1.3x` font-scale checks.
- [ ] **20.** Zero AI slop added—every screen feels calm, machined, fast, and unmistakably HAKI.