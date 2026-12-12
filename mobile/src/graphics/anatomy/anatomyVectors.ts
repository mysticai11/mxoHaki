/**
 * HAKI 2026 Studio-Grade 14-Group Medical-Atlas Anatomical Vector Dataset
 *
 * - Normalized `240 × 460` viewBox with mathematically exact bilateral symmetry around `x = 120`.
 * - 6 Front groups: Chest, Front Delts, Biceps, Forearms, Abs & Obliques, Quads.
 * - 8 Back groups: Traps, Rear Delts, Lats & Upper Back, Triceps, Lower Back, Glutes, Hamstrings, Calves.
 * - Pure TypeScript: 100% unit-testable in Vitest and shared by on-screen Skia/SVG heatmap +
 *   offscreen `1080×1350` & `1080×1920` Skia Share Posters.
 */

import { hasCompletedWorkingSets, rankWorkoutMuscles } from '../../domain/analytics';
import type {
  CanonicalMuscleId,
  ExerciseDefinition,
  MuscleTargetMap,
  WorkoutRecord,
} from '../../domain/types';
export interface AnatomyHeatPalette {
  readonly color: {
    readonly heat: {
      readonly level0: string;
      readonly level1: string;
      readonly level2: string;
      readonly level3: string;
      readonly level4: string;
    };
  };
}

export const ANATOMY_VIEWBOX_WIDTH = 240;
export const ANATOMY_VIEWBOX_HEIGHT = 460;
export const ANATOMY_AXIS_X = 120;

export type AnatomySide = 'front' | 'back';
export type AnatomyQuadrant = 'front' | 'right' | 'back' | 'left';

export type AnatomyRegionId =
  // Front (6)
  | 'chest'
  | 'front_delts'
  | 'biceps'
  | 'forearms'
  | 'abs'
  | 'quads'
  // Back (8)
  | 'traps'
  | 'rear_delts'
  | 'lats'
  | 'triceps'
  | 'lower_back'
  | 'glutes'
  | 'hamstrings'
  | 'calves';

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

export interface AnatomyRegionSpec {
  readonly id: AnatomyRegionId;
  readonly label: string;
  readonly shortLabel: string;
  readonly side: AnatomySide;
  readonly canonicalMuscle: CanonicalMuscleId;
  /** SVG path strings rendered for this group (bilaterally mirrored around x=120). */
  readonly paths: readonly string[];
  /** Subtle internal atlas striation/contour paths (`0.5 dp`, 12-14% opacity). */
  readonly detailPaths: readonly string[];
  /** Hit-test bounding boxes in `240×460` space for deterministic touch detection. */
  readonly hitBoxes: readonly {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  }[];
  /** Centroid for nearest-region tolerance fallback. */
  readonly centroid: { readonly x: number; readonly y: number };
}

export interface AnatomyRegionTelemetry {
  readonly id: AnatomyRegionId;
  readonly label: string;
  readonly side: AnatomySide;
  readonly canonicalMuscle: CanonicalMuscleId;
  readonly sets: number;
  readonly target: number;
  readonly heatLevel: HeatLevel;
  readonly lastTrainedDaysAgo: number | null;
}

/**
 * Mirrors an SVG path string containing absolute M, L, C, Q, Z commands horizontally around `axisX`.
 * Guarantees mathematically exact bilateral symmetry for every paired muscle contour.
 */
export function mirrorSvgPathX(path: string, axisX = ANATOMY_AXIS_X): string {
  const tokens = path.match(/[MLCQZmlcqz]|-?\d*\.?\d+/g);
  if (!tokens) return path;

  const out: string[] = [];
  let i = 0;
  let cmd = '';

  const mirrorVal = (xStr: string): string => {
    const num = parseFloat(xStr);
    const mirrored = Math.round((2 * axisX - num) * 10) / 10;
    return String(mirrored);
  };

  while (i < tokens.length) {
    const t = tokens[i]!;
    if (/^[MLCQZmlcqz]$/.test(t)) {
      cmd = t;
      out.push(cmd);
      i += 1;
      continue;
    }

    if (cmd === 'M' || cmd === 'L') {
      out.push(mirrorVal(tokens[i]!), tokens[i + 1]!);
      i += 2;
    } else if (cmd === 'Q') {
      out.push(mirrorVal(tokens[i]!), tokens[i + 1]!, mirrorVal(tokens[i + 2]!), tokens[i + 3]!);
      i += 4;
    } else if (cmd === 'C') {
      out.push(
        mirrorVal(tokens[i]!),
        tokens[i + 1]!,
        mirrorVal(tokens[i + 2]!),
        tokens[i + 3]!,
        mirrorVal(tokens[i + 4]!),
        tokens[i + 5]!
      );
      i += 6;
    } else {
      out.push(t);
      i += 1;
    }
  }

  return out.join(' ');
}

function mirrorHitBox(box: {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } {
  return {
    x: ANATOMY_VIEWBOX_WIDTH - (box.x + box.w),
    y: box.y,
    w: box.w,
    h: box.h,
  };
}

function pairedPaths(leftPath: string): readonly [string, string] {
  return [leftPath, mirrorSvgPathX(leftPath, ANATOMY_AXIS_X)];
}

function pairedBoxes(leftBox: {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}): readonly [
  { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
] {
  return [leftBox, mirrorHitBox(leftBox)];
}

// ============================================================================
// OUTER ATHLETIC SILHOUETTE CONTOURS (`240 × 460`, SYMMETRIC AROUND X = 120)
// Simplified head, neck, torso, arms, simplified hands, legs, and feet.
// ============================================================================

const HEAD_AND_NECK_PATH =
  'M 120 14 ' +
  'C 107 14 99 24 99 39 ' +
  'C 99 53 106 64 111 67 ' +
  'L 111 78 ' +
  'L 129 78 ' +
  'L 129 67 ' +
  'C 134 64 141 53 141 39 ' +
  'C 141 24 133 14 120 14 Z';

const LEFT_SILHOUETTE_BODY =
  'M 120 78 ' +
  'L 106 78 ' +
  'C 96 81 84 85 73 89 ' +
  'C 62 93 55 103 52 116 ' +
  'C 48 134 45 152 43 171 ' +
  'C 39 189 35 207 32 224 ' +
  'C 29 235 26 244 27 254 ' +
  'C 28 262 34 265 39 261 ' +
  'C 43 257 44 247 46 235 ' +
  'C 50 218 56 200 61 182 ' +
  'C 64 168 68 152 72 138 ' +
  'C 74 156 77 175 81 193 ' +
  'C 83 206 81 219 77 234 ' +
  'C 72 256 71 284 74 312 ' +
  'C 77 327 78 338 78 352 ' +
  'C 76 372 78 394 84 416 ' +
  'C 85 426 83 434 78 441 ' +
  'C 76 445 81 449 91 449 ' +
  'C 101 449 106 445 106 436 ' +
  'C 106 426 104 416 105 404 ' +
  'C 108 386 111 368 111 350 ' +
  'C 111 335 112 320 114 303 ' +
  'C 116 282 117 264 119 246 ' +
  'L 120 246';

export const ANATOMY_SILHOUETTE_PATHS: Readonly<Record<AnatomySide, readonly string[]>> = {
  front: [
    HEAD_AND_NECK_PATH,
    LEFT_SILHOUETTE_BODY,
    mirrorSvgPathX(LEFT_SILHOUETTE_BODY, ANATOMY_AXIS_X),
  ],
  back: [
    HEAD_AND_NECK_PATH,
    LEFT_SILHOUETTE_BODY,
    mirrorSvgPathX(LEFT_SILHOUETTE_BODY, ANATOMY_AXIS_X),
  ],
};

// Subtle anatomical landmark guide lines (clavicle, sternum, spine, iliac)
export const ANATOMY_ATLAS_GUIDES: Readonly<Record<AnatomySide, readonly string[]>> = {
  front: [
    'M 120 82 L 120 144', // Sternum axis
    'M 80 93 Q 100 88 118 92', // Left clavicle
    mirrorSvgPathX('M 80 93 Q 100 88 118 92', ANATOMY_AXIS_X), // Right clavicle
    'M 120 148 L 120 228', // Linea alba
  ],
  back: [
    'M 120 78 L 120 226', // Vertebral column axis
    'M 84 108 Q 100 116 116 122', // Left scapular spine
    mirrorSvgPathX('M 84 108 Q 100 116 116 122', ANATOMY_AXIS_X), // Right scapular spine
  ],
};

// ============================================================================
// 14 INTERACTIVE MUSCLE REGIONS (6 FRONT + 8 BACK)
// Sculpted athletic proportions, zero blocky rectangles, strict mirror around x=120.
// ============================================================================

const FRONT_CHEST_LEFT =
  'M 117 98 ' +
  'C 107 96 95 96 84 102 ' +
  'C 79 107 76 116 77 127 ' +
  'C 79 135 88 140 102 140 ' +
  'C 111 140 117 136 117 129 Z';

const FRONT_CHEST_DETAIL_LEFT = 'M 83 116 C 93 121 105 122 115 119';

const FRONT_DELT_LEFT =
  'M 77 92 ' +
  'C 66 95 57 104 54 117 ' +
  'C 53 127 56 135 61 138 ' +
  'C 67 134 71 124 73 114 ' +
  'C 75 106 77 98 77 92 Z';

const FRONT_BICEP_LEFT =
  'M 55 141 ' +
  'C 50 152 48 164 51 176 ' +
  'C 54 181 58 180 61 175 ' +
  'C 66 165 68 153 68 142 ' +
  'C 63 144 59 143 55 141 Z';

const FRONT_FOREARM_LEFT =
  'M 48 185 ' +
  'C 42 199 39 214 37 229 ' +
  'C 39 233 42 233 44 229 ' +
  'C 49 215 53 200 57 187 ' +
  'C 54 187 51 186 48 185 Z';

const FRONT_ABS_LEFT =
  'M 118 148 ' +
  'L 103 149 ' +
  'C 100 167 100 190 104 212 ' +
  'C 107 222 112 229 118 230 Z';

const FRONT_OBLIQUE_LEFT =
  'M 82 146 ' +
  'C 81 164 84 185 88 205 ' +
  'C 91 214 95 219 99 219 ' +
  'C 96 196 96 171 99 150 ' +
  'C 92 149 87 148 82 146 Z';

const FRONT_QUAD_LEFT =
  'M 85 232 ' +
  'C 77 254 76 280 80 307 ' +
  'C 83 319 89 326 97 326 ' +
  'C 105 326 110 318 111 305 ' +
  'C 113 283 114 261 112 243 ' +
  'C 103 237 94 234 85 232 Z';

const FRONT_QUAD_DETAIL_LEFT = 'M 98 244 C 95 270 95 298 98 320';

// BACK (8 GROUPS)
const BACK_TRAP_LEFT =
  'M 119 79 ' +
  'L 107 80 ' +
  'C 96 84 87 88 80 93 ' +
  'C 87 108 98 124 109 140 ' +
  'C 114 146 117 149 119 150 Z';

const BACK_REAR_DELT_LEFT =
  'M 78 92 ' +
  'C 65 95 56 105 53 119 ' +
  'C 52 128 55 135 63 138 ' +
  'C 70 133 75 123 78 112 ' +
  'C 80 104 80 97 78 92 Z';

const BACK_LAT_LEFT =
  'M 81 105 ' +
  'C 76 122 76 141 80 160 ' +
  'C 83 173 88 183 95 188 ' +
  'C 103 181 110 170 114 155 ' +
  'C 105 140 93 122 81 105 Z';

const BACK_LAT_DETAIL_LEFT = 'M 84 134 C 93 139 102 146 110 154';

const BACK_TRICEP_LEFT =
  'M 54 137 ' +
  'C 48 150 47 166 50 180 ' +
  'C 54 184 60 183 64 177 ' +
  'C 68 165 70 152 70 140 ' +
  'C 64 142 58 140 54 137 Z';

const BACK_LOWER_BACK_LEFT =
  'M 118 160 ' +
  'C 111 173 102 185 93 193 ' +
  'C 91 205 94 216 101 221 ' +
  'C 108 223 114 223 118 222 Z';

const BACK_GLUTE_LEFT =
  'M 117 226 ' +
  'C 106 226 94 226 85 231 ' +
  'C 78 241 78 256 83 269 ' +
  'C 89 277 102 279 111 274 ' +
  'C 115 271 117 267 117 260 Z';

const BACK_HAMSTRING_LEFT =
  'M 82 278 ' +
  'C 78 296 80 315 85 331 ' +
  'C 90 338 98 339 105 333 ' +
  'C 110 319 112 300 111 282 ' +
  'C 101 285 90 284 82 278 Z';

const BACK_HAMSTRING_DETAIL_LEFT = 'M 96 287 C 95 303 95 319 96 332';

const BACK_CALF_LEFT =
  'M 82 350 ' +
  'C 77 368 79 388 85 406 ' +
  'C 89 412 96 413 101 407 ' +
  'C 106 390 108 370 105 352 ' +
  'C 98 347 89 346 82 350 Z';

export const ANATOMY_REGIONS: readonly AnatomyRegionSpec[] = [
  // ---- FRONT (6) ----
  {
    id: 'chest',
    label: 'Chest',
    shortLabel: 'CHEST',
    side: 'front',
    canonicalMuscle: 'chest',
    paths: pairedPaths(FRONT_CHEST_LEFT),
    detailPaths: pairedPaths(FRONT_CHEST_DETAIL_LEFT),
    hitBoxes: pairedBoxes({ x: 72, y: 94, w: 46, h: 52 }),
    centroid: { x: 120, y: 120 },
  },
  {
    id: 'front_delts',
    label: 'Front Delts',
    shortLabel: 'FRONT DELTS',
    side: 'front',
    canonicalMuscle: 'shoulders',
    paths: pairedPaths(FRONT_DELT_LEFT),
    detailPaths: [],
    hitBoxes: pairedBoxes({ x: 50, y: 90, w: 30, h: 52 }),
    centroid: { x: 64, y: 116 },
  },
  {
    id: 'biceps',
    label: 'Biceps',
    shortLabel: 'BICEPS',
    side: 'front',
    canonicalMuscle: 'biceps',
    paths: pairedPaths(FRONT_BICEP_LEFT),
    detailPaths: [],
    hitBoxes: pairedBoxes({ x: 46, y: 138, w: 25, h: 46 }),
    centroid: { x: 58, y: 162 },
  },
  {
    id: 'forearms',
    label: 'Forearms',
    shortLabel: 'FOREARMS',
    side: 'front',
    canonicalMuscle: 'biceps',
    paths: pairedPaths(FRONT_FOREARM_LEFT),
    detailPaths: [],
    hitBoxes: pairedBoxes({ x: 32, y: 183, w: 28, h: 54 }),
    centroid: { x: 45, y: 208 },
  },
  {
    id: 'abs',
    label: 'Abs & Obliques',
    shortLabel: 'CORE',
    side: 'front',
    canonicalMuscle: 'core',
    paths: [...pairedPaths(FRONT_ABS_LEFT), ...pairedPaths(FRONT_OBLIQUE_LEFT)],
    detailPaths: [
      'M 103 166 L 137 166',
      'M 102 184 L 138 184',
      'M 103 202 L 137 202',
    ],
    hitBoxes: [{ x: 80, y: 146, w: 80, h: 86 }],
    centroid: { x: 120, y: 188 },
  },
  {
    id: 'quads',
    label: 'Quads',
    shortLabel: 'QUADS',
    side: 'front',
    canonicalMuscle: 'quads',
    paths: pairedPaths(FRONT_QUAD_LEFT),
    detailPaths: pairedPaths(FRONT_QUAD_DETAIL_LEFT),
    hitBoxes: pairedBoxes({ x: 74, y: 230, w: 42, h: 106 }),
    centroid: { x: 94, y: 282 },
  },

  // ---- BACK (8) ----
  {
    id: 'traps',
    label: 'Traps',
    shortLabel: 'TRAPS',
    side: 'back',
    canonicalMuscle: 'back',
    paths: pairedPaths(BACK_TRAP_LEFT),
    detailPaths: [],
    hitBoxes: [{ x: 82, y: 80, w: 76, h: 66 }],
    centroid: { x: 120, y: 108 },
  },
  {
    id: 'rear_delts',
    label: 'Rear Delts',
    shortLabel: 'REAR DELTS',
    side: 'back',
    canonicalMuscle: 'shoulders',
    paths: pairedPaths(BACK_REAR_DELT_LEFT),
    detailPaths: [],
    hitBoxes: pairedBoxes({ x: 50, y: 90, w: 30, h: 48 }),
    centroid: { x: 64, y: 114 },
  },
  {
    id: 'lats',
    label: 'Lats & Upper Back',
    shortLabel: 'LATS / BACK',
    side: 'back',
    canonicalMuscle: 'back',
    paths: pairedPaths(BACK_LAT_LEFT),
    detailPaths: pairedPaths(BACK_LAT_DETAIL_LEFT),
    hitBoxes: pairedBoxes({ x: 74, y: 104, w: 42, h: 86 }),
    centroid: { x: 94, y: 148 },
  },
  {
    id: 'triceps',
    label: 'Triceps',
    shortLabel: 'TRICEPS',
    side: 'back',
    canonicalMuscle: 'triceps',
    paths: pairedPaths(BACK_TRICEP_LEFT),
    detailPaths: [],
    hitBoxes: pairedBoxes({ x: 46, y: 136, w: 26, h: 48 }),
    centroid: { x: 58, y: 160 },
  },
  {
    id: 'lower_back',
    label: 'Lower Back',
    shortLabel: 'LOWER BACK',
    side: 'back',
    canonicalMuscle: 'back',
    paths: pairedPaths(BACK_LOWER_BACK_LEFT),
    detailPaths: [],
    hitBoxes: [{ x: 90, y: 162, w: 60, h: 60 }],
    centroid: { x: 120, y: 194 },
  },
  {
    id: 'glutes',
    label: 'Glutes',
    shortLabel: 'GLUTES',
    side: 'back',
    canonicalMuscle: 'glutes',
    paths: pairedPaths(BACK_GLUTE_LEFT),
    detailPaths: [],
    hitBoxes: [{ x: 76, y: 224, w: 88, h: 56 }],
    centroid: { x: 120, y: 252 },
  },
  {
    id: 'hamstrings',
    label: 'Hamstrings',
    shortLabel: 'HAMSTRINGS',
    side: 'back',
    canonicalMuscle: 'hamstrings',
    paths: pairedPaths(BACK_HAMSTRING_LEFT),
    detailPaths: pairedPaths(BACK_HAMSTRING_DETAIL_LEFT),
    hitBoxes: pairedBoxes({ x: 76, y: 278, w: 38, h: 66 }),
    centroid: { x: 94, y: 310 },
  },
  {
    id: 'calves',
    label: 'Calves',
    shortLabel: 'CALVES',
    side: 'back',
    canonicalMuscle: 'calves',
    paths: pairedPaths(BACK_CALF_LEFT),
    detailPaths: [],
    hitBoxes: pairedBoxes({ x: 76, y: 348, w: 34, h: 66 }),
    centroid: { x: 92, y: 380 },
  },
];

export const FRONT_ANATOMY_REGIONS = ANATOMY_REGIONS.filter((r) => r.side === 'front');
export const BACK_ANATOMY_REGIONS = ANATOMY_REGIONS.filter((r) => r.side === 'back');

// ============================================================================
// 360° LATERAL PROFILE SILHOUETTE & MUSCLE REGIONS (90° RIGHT & 270° LEFT)
// Athletic side profile in the same 240 × 460 viewBox (facing right at 90°,
// mirrored cleanly around x = 120 for 270° left profile).
// ============================================================================

const LATERAL_RIGHT_SILHOUETTE =
  'M 124 14 ' +
  'C 138 14 146 24 146 37 ' +
  'C 146 44 144 49 147 54 ' +
  'C 148 58 143 62 138 64 ' +
  'C 136 69 135 74 136 80 ' +
  'C 145 86 156 97 158 112 ' +
  'C 160 125 154 138 148 148 ' +
  'C 149 165 147 184 144 202 ' +
  'C 143 214 146 225 148 238 ' +
  'C 151 258 150 284 144 310 ' +
  'C 141 324 141 336 142 350 ' +
  'C 144 372 142 396 138 418 ' +
  'C 144 426 154 434 156 442 ' +
  'C 157 447 150 449 134 449 ' +
  'C 118 449 109 446 108 438 ' +
  'C 107 430 112 421 112 409 ' +
  'C 105 391 101 372 104 352 ' +
  'C 107 336 108 322 104 304 ' +
  'C 97 282 95 256 97 234 ' +
  'C 98 220 103 206 105 190 ' +
  'C 103 171 97 152 94 133 ' +
  'C 92 117 95 101 103 88 ' +
  'C 108 81 110 73 108 66 ' +
  'C 102 58 99 48 100 37 ' +
  'C 101 23 111 14 124 14 Z';

const LATERAL_RIGHT_ARM_CONTOUR =
  'M 122 95 ' +
  'C 132 98 138 110 137 126 ' +
  'C 136 144 135 164 134 182 ' +
  'C 135 200 137 218 138 236 ' +
  'C 139 248 136 259 130 262 ' +
  'C 124 263 120 256 120 244 ' +
  'C 118 224 115 204 113 184 ' +
  'C 110 165 108 145 110 126 ' +
  'C 111 110 115 98 122 95 Z';

export const ANATOMY_LATERAL_SILHOUETTES: Readonly<
  Record<'right' | 'left', readonly string[]>
> = {
  right: [LATERAL_RIGHT_SILHOUETTE, LATERAL_RIGHT_ARM_CONTOUR],
  left: [
    mirrorSvgPathX(LATERAL_RIGHT_SILHOUETTE, ANATOMY_AXIS_X),
    mirrorSvgPathX(LATERAL_RIGHT_ARM_CONTOUR, ANATOMY_AXIS_X),
  ],
};

export const ANATOMY_LATERAL_GUIDES: Readonly<
  Record<'right' | 'left', readonly string[]>
> = {
  right: [
    'M 110 82 C 102 112 104 146 111 180 C 115 200 111 218 106 232', // Spinal curvature
    'M 122 94 L 123 182 L 128 242', // Arm lateral axis
    'M 124 236 L 125 326 L 124 416', // Femur/tibia plumb line
  ],
  left: [
    mirrorSvgPathX('M 110 82 C 102 112 104 146 111 180 C 115 200 111 218 106 232', ANATOMY_AXIS_X),
    mirrorSvgPathX('M 122 94 L 123 182 L 128 242', ANATOMY_AXIS_X),
    mirrorSvgPathX('M 124 236 L 125 326 L 124 416', ANATOMY_AXIS_X),
  ],
};

export interface LateralAnatomyRegionSpec extends Omit<AnatomyRegionSpec, 'side'> {
  readonly quadrant: 'right' | 'left';
}

const LATERAL_RIGHT_REGIONS_RAW: readonly Omit<LateralAnatomyRegionSpec, 'quadrant'>[] = [
  {
    id: 'traps',
    label: 'Traps',
    shortLabel: 'TRAPS',
    canonicalMuscle: 'back',
    paths: ['M 114 77 C 107 82 101 90 99 101 C 106 104 114 102 119 95 C 121 88 120 81 114 77 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 96, y: 76, w: 26, h: 28 }],
    centroid: { x: 110, y: 90 },
  },
  {
    id: 'chest',
    label: 'Chest',
    shortLabel: 'CHEST',
    canonicalMuscle: 'chest',
    paths: ['M 136 94 C 148 97 156 108 156 122 C 155 133 149 140 139 141 C 137 127 137 110 136 94 Z'],
    detailPaths: ['M 138 118 C 145 120 151 119 155 116'],
    hitBoxes: [{ x: 135, y: 92, w: 24, h: 52 }],
    centroid: { x: 147, y: 118 },
  },
  {
    id: 'front_delts',
    label: 'Front Delts',
    shortLabel: 'DELTS',
    canonicalMuscle: 'shoulders',
    paths: ['M 122 94 C 132 95 139 105 139 119 C 138 129 133 136 125 137 C 123 124 122 108 122 94 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 121, y: 93, w: 20, h: 46 }],
    centroid: { x: 131, y: 115 },
  },
  {
    id: 'rear_delts',
    label: 'Rear Delts',
    shortLabel: 'REAR DELTS',
    canonicalMuscle: 'shoulders',
    paths: ['M 121 95 C 113 98 108 107 107 119 C 107 128 111 135 118 137 C 121 124 122 109 121 95 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 105, y: 94, w: 18, h: 45 }],
    centroid: { x: 114, y: 116 },
  },
  {
    id: 'lats',
    label: 'Lats & Upper Back',
    shortLabel: 'LATS / BACK',
    canonicalMuscle: 'back',
    paths: ['M 105 107 C 96 118 95 136 98 156 C 101 169 106 179 112 183 C 115 167 114 148 111 130 C 109 121 107 113 105 107 Z'],
    detailPaths: ['M 99 138 C 104 144 108 150 112 156'],
    hitBoxes: [{ x: 93, y: 106, w: 22, h: 78 }],
    centroid: { x: 104, y: 146 },
  },
  {
    id: 'biceps',
    label: 'Biceps',
    shortLabel: 'BICEPS',
    canonicalMuscle: 'biceps',
    paths: ['M 125 138 C 133 141 137 154 136 168 C 135 177 131 182 125 182 C 123 168 123 152 125 138 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 123, y: 137, w: 16, h: 47 }],
    centroid: { x: 130, y: 160 },
  },
  {
    id: 'triceps',
    label: 'Triceps',
    shortLabel: 'TRICEPS',
    canonicalMuscle: 'triceps',
    paths: ['M 122 138 C 114 141 110 153 111 168 C 112 177 116 182 122 182 C 123 168 123 152 122 138 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 109, y: 137, w: 15, h: 47 }],
    centroid: { x: 117, y: 160 },
  },
  {
    id: 'forearms',
    label: 'Forearms',
    shortLabel: 'FOREARMS',
    canonicalMuscle: 'biceps',
    paths: ['M 116 186 C 124 185 132 186 135 190 C 137 205 138 222 136 237 C 132 241 125 241 121 236 C 118 220 116 203 116 186 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 114, y: 184, w: 26, h: 58 }],
    centroid: { x: 127, y: 212 },
  },
  {
    id: 'abs',
    label: 'Abs & Obliques',
    shortLabel: 'CORE',
    canonicalMuscle: 'core',
    paths: ['M 136 146 C 143 147 148 152 148 164 C 148 182 146 202 144 218 C 139 221 134 218 134 206 C 135 186 136 164 136 146 Z'],
    detailPaths: ['M 137 168 L 146 168', 'M 137 186 L 146 186'],
    hitBoxes: [{ x: 133, y: 145, w: 18, h: 76 }],
    centroid: { x: 142, y: 182 },
  },
  {
    id: 'lower_back',
    label: 'Lower Back',
    shortLabel: 'LOWER BACK',
    canonicalMuscle: 'back',
    paths: ['M 105 178 C 111 181 115 186 116 198 C 116 210 113 219 107 223 C 103 218 102 206 103 194 C 103 187 104 182 105 178 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 100, y: 176, w: 18, h: 49 }],
    centroid: { x: 109, y: 201 },
  },
  {
    id: 'glutes',
    label: 'Glutes',
    shortLabel: 'GLUTES',
    canonicalMuscle: 'glutes',
    paths: ['M 104 224 C 114 225 121 232 122 246 C 122 260 116 271 106 274 C 98 269 95 256 97 242 C 98 232 100 227 104 224 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 94, y: 223, w: 30, h: 54 }],
    centroid: { x: 109, y: 249 },
  },
  {
    id: 'quads',
    label: 'Quads',
    shortLabel: 'QUADS',
    canonicalMuscle: 'quads',
    paths: ['M 126 232 C 138 234 147 248 148 272 C 148 294 144 314 137 325 C 130 326 125 318 124 303 C 124 281 124 256 126 232 Z'],
    detailPaths: ['M 136 248 C 138 272 137 296 134 318'],
    hitBoxes: [{ x: 124, y: 230, w: 26, h: 98 }],
    centroid: { x: 137, y: 279 },
  },
  {
    id: 'hamstrings',
    label: 'Hamstrings',
    shortLabel: 'HAMSTRINGS',
    canonicalMuscle: 'hamstrings',
    paths: ['M 103 276 C 112 276 119 280 121 294 C 122 310 120 326 114 334 C 107 332 103 318 101 302 C 100 291 101 282 103 276 Z'],
    detailPaths: ['M 111 286 C 111 302 110 318 109 330'],
    hitBoxes: [{ x: 99, y: 275, w: 24, h: 62 }],
    centroid: { x: 111, y: 305 },
  },
  {
    id: 'calves',
    label: 'Calves',
    shortLabel: 'CALVES',
    canonicalMuscle: 'calves',
    paths: ['M 107 346 C 116 346 124 352 126 368 C 127 386 123 403 116 411 C 108 405 104 388 104 370 C 104 358 105 351 107 346 Z'],
    detailPaths: [],
    hitBoxes: [{ x: 102, y: 344, w: 27, h: 70 }],
    centroid: { x: 115, y: 378 },
  },
];

export const LATERAL_RIGHT_ANATOMY_REGIONS: readonly LateralAnatomyRegionSpec[] =
  LATERAL_RIGHT_REGIONS_RAW.map((r) => ({ ...r, quadrant: 'right' as const }));

export const LATERAL_LEFT_ANATOMY_REGIONS: readonly LateralAnatomyRegionSpec[] =
  LATERAL_RIGHT_REGIONS_RAW.map((r) => ({
    ...r,
    quadrant: 'left' as const,
    paths: r.paths.map((p) => mirrorSvgPathX(p, ANATOMY_AXIS_X)),
    detailPaths: r.detailPaths.map((p) => mirrorSvgPathX(p, ANATOMY_AXIS_X)),
    hitBoxes: r.hitBoxes.map(mirrorHitBox),
    centroid: {
      x: Math.round((2 * ANATOMY_AXIS_X - r.centroid.x) * 10) / 10,
      y: r.centroid.y,
    },
  }));

const PRIMARY_REGION_BY_CANONICAL: Readonly<
  Record<CanonicalMuscleId, { readonly regionId: AnatomyRegionId; readonly side: AnatomySide }>
> = {
  chest: { regionId: 'chest', side: 'front' },
  shoulders: { regionId: 'front_delts', side: 'front' },
  biceps: { regionId: 'biceps', side: 'front' },
  core: { regionId: 'abs', side: 'front' },
  quads: { regionId: 'quads', side: 'front' },
  back: { regionId: 'lats', side: 'back' },
  triceps: { regionId: 'triceps', side: 'back' },
  glutes: { regionId: 'glutes', side: 'back' },
  hamstrings: { regionId: 'hamstrings', side: 'back' },
  calves: { regionId: 'calves', side: 'back' },
};

/**
 * Maps a canonical muscle group to its primary 14-region anatomy entry and side.
 */
export function getPrimaryAnatomyRegionForMuscle(
  muscle: CanonicalMuscleId
): { readonly regionId: AnatomyRegionId; readonly side: AnatomySide } {
  return PRIMARY_REGION_BY_CANONICAL[muscle];
}

/**
 * Pure 5-step OKLCH Ember heat level calculation (`0` -> `1..4`):
 * - `0%` -> level 0
 * - `1–25%` -> level 1
 * - `26–50%` -> level 2
 * - `51–75%` -> level 3
 * - `76–100%+` -> level 4
 */
export function computeAnatomyHeatLevel(sets: number, target?: number | null): HeatLevel {
  if (!Number.isFinite(sets) || sets <= 0) return 0;
  const denom = target && target > 0 ? target : 12;
  const pct = (sets / denom) * 100;
  if (pct <= 25) return 1;
  if (pct <= 50) return 2;
  if (pct <= 75) return 3;
  return 4;
}

export function getAnatomyHeatColor(
  level: HeatLevel,
  tokens: AnatomyHeatPalette
): string {
  switch (level) {
    case 0:
      return tokens.color.heat.level0;
    case 1:
      return tokens.color.heat.level1;
    case 2:
      return tokens.color.heat.level2;
    case 3:
      return tokens.color.heat.level3;
    case 4:
      return tokens.color.heat.level4;
  }
}

function daysBetweenDateKeys(olderKey: string, newerKey: string): number {
  const a = Date.parse(`${olderKey}T12:00:00Z`);
  const b = Date.parse(`${newerKey}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/**
 * Maps canonical muscle counts (plus optional workout history for recency & sub-region attribution)
 * into telemetry for all 14 interactive anatomical groups.
 */
export function buildAnatomy14Telemetry(params: {
  readonly muscleSets: Readonly<Partial<Record<CanonicalMuscleId, number>>>;
  readonly targets?: MuscleTargetMap | null;
  readonly workouts?: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly anchorDateKey?: string;
}): Readonly<Record<AnatomyRegionId, AnatomyRegionTelemetry>> {
  const { muscleSets, targets, workouts = [], customExercises = [], anchorDateKey } = params;

  // Compute last-trained dateKey per canonical muscle from workouts
  const lastDateByCanonical = new Map<CanonicalMuscleId, string>();
  const sorted = [...workouts]
    .filter(hasCompletedWorkingSets)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  for (const w of sorted) {
    const ranked = rankWorkoutMuscles(w.exercises, customExercises);
    for (const item of ranked) {
      if (item.workingSets > 0 && !lastDateByCanonical.has(item.id)) {
        lastDateByCanonical.set(item.id, w.dateKey);
      }
    }
  }

  // Optional subtle weighting for secondary sub-regions from canonical muscle totals
  const getRegionSets = (region: AnatomyRegionSpec): number => {
    const base = muscleSets[region.canonicalMuscle] ?? 0;
    if (base <= 0) return 0;
    switch (region.id) {
      case 'forearms':
        // Forearms accumulate carry-over stimulus from heavy pulls & curls
        return Math.round(((muscleSets.biceps ?? 0) * 0.5 + (muscleSets.back ?? 0) * 0.25) * 10) / 10;
      case 'traps':
        return Math.round(((muscleSets.back ?? 0) * 0.65 + (muscleSets.shoulders ?? 0) * 0.35) * 10) / 10;
      case 'lower_back':
        return Math.round(((muscleSets.back ?? 0) * 0.55 + (muscleSets.hamstrings ?? 0) * 0.45) * 10) / 10;
      case 'rear_delts':
        return Math.round(((muscleSets.shoulders ?? 0) * 0.75 + (muscleSets.back ?? 0) * 0.25) * 10) / 10;
      default:
        return base;
    }
  };

  const out = {} as Record<AnatomyRegionId, AnatomyRegionTelemetry>;
  for (const region of ANATOMY_REGIONS) {
    const sets = Math.round(getRegionSets(region));
    const target = targets?.[region.canonicalMuscle] ?? 0;
    const lastKey = lastDateByCanonical.get(region.canonicalMuscle);
    const lastTrainedDaysAgo =
      lastKey && anchorDateKey ? daysBetweenDateKeys(lastKey, anchorDateKey) : null;

    out[region.id] = {
      id: region.id,
      label: region.label,
      side: region.side,
      canonicalMuscle: region.canonicalMuscle,
      sets,
      target,
      heatLevel: computeAnatomyHeatLevel(sets, target > 0 ? target : null),
      lastTrainedDaysAgo,
    };
  }

  return out;
}

/**
 * Deterministic touch hit-test in `240×460` viewBox coordinates with configurable `tolerance`
 * (`12 dp` default) so small muscle regions (forearms, rear delts, calves) are effortless to tap.
 */
export function hitTestAnatomyRegion(
  side: AnatomySide,
  x: number,
  y: number,
  tolerance = 12
): AnatomyRegionId | null {
  const candidates = side === 'front' ? FRONT_ANATOMY_REGIONS : BACK_ANATOMY_REGIONS;

  // Pass 1: Direct hit inside exact bounding box
  for (const region of candidates) {
    for (const box of region.hitBoxes) {
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) {
        return region.id;
      }
    }
  }

  // Pass 2: Expanded tolerance hit (picks closest box center)
  let bestId: AnatomyRegionId | null = null;
  let bestDistSq = Infinity;
  for (const region of candidates) {
    for (const box of region.hitBoxes) {
      if (
        x >= box.x - tolerance &&
        x <= box.x + box.w + tolerance &&
        y >= box.y - tolerance &&
        y <= box.y + box.h + tolerance
      ) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        const dSq = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestId = region.id;
        }
      }
    }
  }

  return bestId;
}

/**
 * Deterministic 4-quadrant touch hit-test (`front | right | back | left`) in `240×460` viewBox coordinates.
 */
export function hitTestAnatomyQuadrant(
  quadrant: AnatomyQuadrant,
  x: number,
  y: number,
  tolerance = 12
): AnatomyRegionId | null {
  if (quadrant === 'front' || quadrant === 'back') {
    return hitTestAnatomyRegion(quadrant, x, y, tolerance);
  }
  const candidates =
    quadrant === 'right' ? LATERAL_RIGHT_ANATOMY_REGIONS : LATERAL_LEFT_ANATOMY_REGIONS;

  for (const region of candidates) {
    for (const box of region.hitBoxes) {
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) {
        return region.id;
      }
    }
  }

  let bestId: AnatomyRegionId | null = null;
  let bestDistSq = Infinity;
  for (const region of candidates) {
    for (const box of region.hitBoxes) {
      if (
        x >= box.x - tolerance &&
        x <= box.x + box.w + tolerance &&
        y >= box.y - tolerance &&
        y <= box.y + box.h + tolerance
      ) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        const dSq = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestId = region.id;
        }
      }
    }
  }

  return bestId;
}
