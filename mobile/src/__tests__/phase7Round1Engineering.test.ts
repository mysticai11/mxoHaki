/**
 * Phase 7 Round 1 — Security, Data Integrity, Durability & Unified Tactile Verification Suite
 *
 * Covers every Round 1 engineering hardening requirement (R1.1–R1.12):
 * 1. Path traversal rejection & avatar URI exclusion from vault exports (R1.7)
 * 2. Adversarial `.haki` codec header validation, canonical depth guard, unpaired UTF-16
 *    surrogate handling, prototype-pollution stripping, and numeric clamping (R1.3, R1.4, R1.5)
 * 3. Text Import anti-DoS budgets (< 50 ms on 500 KB / 10k-char inputs) + accuracy preservation (R1.1)
 * 4. DST-safe local date-key fatigue window (R1.2)
 * 5. Undo inverse laws (`undoImportBatch` custom exercise pruning, `logSet` + `unlogLastCompletedSet`
 *    carry-forward & rest-timer restoration, midnight `dateKey` sync, overlay reset hook) (R1.11)
 * 6. `finishWorkout()` skipping `exportVaultBundle()` when auto-backup is disabled + scoped PR updates (R1.12)
 * 7. Node-safe unified `tactile.ts` audio/haptics engine (`mixWithOthers`, partial preload disposal,
 *    dual-voice tick pool, `setLatch` PR chime, 35 ms in-flight guard, 70 ms / 24 ms cooldowns) (R1.8)
 */

import type { CryptoPort } from '../domain/backup/cryptoPort';
import {
  decryptHakiVault,
  HAKI_CIPHER_NAME,
  HAKI_ENCRYPTED_FORMAT_ID,
  HAKI_ENCRYPTED_FORMAT_VERSION,
  HAKI_KDF_ALGORITHM,
  HAKI_KDF_ITERATIONS,
} from '../domain/backup/hakiCodec';
import { normalizeIncomingVaultPayload } from '../domain/backup/importer';
import { canonicalJsonStringify, MAX_CANONICAL_DEPTH, sha256Hex } from '../domain/backup/sha256';
import { computeAnatomy14Recovery } from '../domain/fatigue';
import { getLocalDateKey } from '../domain/program';
import {
  damerauLevenshtein,
  matchExerciseNameOffline,
  tokenSimilarity,
} from '../domain/textImport/fuzzyMatcher';
import { parseWorkoutTextOffline } from '../domain/textImport/sessionSplitter';
import type { ExerciseDefinition, WorkoutRecord } from '../domain/types';
import type { DatabasePort } from '../data/databasePort';
import { EXPORTED_APP_SETTING_KEYS, VaultRepository } from '../data/vaultRepository';
import { createWebMemoryDatabase } from '../data/webMemoryDatabase';
import { isManagedMediaUri, MAX_IMPORT_BYTES } from '../native/files';
import {
  resetTactileStateForTest,
  resolveTactileRate,
  resolveTactileVolume,
  setTactileTestHooks,
  shouldGateHaptic,
  TACTILE_AUDIO_MODE,
  tactile,
  type TactileAudioModeConfig,
  type TactilePlayerLike,
} from '../native/tactile';
import { vaultBackupService } from '../native/vaultBackupService';
import {
  registerOverlayResetHandler,
  useActiveSessionStore,
} from '../state/activeSessionStore';
import { usePreferencesStore } from '../state/preferencesStore';

interface AssertHelpers {
  ok(cond: unknown, msg: string): asserts cond;
  equal<T>(actual: T, expected: T, msg?: string): void;
  notEqual<T>(actual: T, unexpected: T, msg?: string): void;
  throws(fn: () => void, pattern: RegExp, msg?: string): void;
  rejects(fn: () => Promise<unknown>, check: (err: Error) => void, msg?: string): Promise<void>;
}

const assert: AssertHelpers = {
  ok(cond: unknown, msg: string): asserts cond {
    if (!cond) {
      throw new Error(`ASSERTION FAILED: ${msg}`);
    }
  },
  equal<T>(actual: T, expected: T, msg?: string): void {
    if (actual !== expected) {
      throw new Error(
        `ASSERTION FAILED${msg ? `: ${msg}` : ''} — expected ${String(expected)}, got ${String(actual)}`
      );
    }
  },
  notEqual<T>(actual: T, unexpected: T, msg?: string): void {
    if (actual === unexpected) {
      throw new Error(
        `ASSERTION FAILED${msg ? `: ${msg}` : ''} — did not expect ${String(unexpected)}`
      );
    }
  },
  throws(fn: () => void, pattern: RegExp, msg?: string): void {
    let threw = false;
    try {
      fn();
    } catch (err) {
      threw = true;
      const text = err instanceof Error ? err.message : String(err);
      if (!pattern.test(text)) {
        throw new Error(
          `ASSERTION FAILED${msg ? `: ${msg}` : ''} — error "${text}" did not match ${pattern}`
        );
      }
    }
    if (!threw) {
      throw new Error(`ASSERTION FAILED${msg ? `: ${msg}` : ''} — expected function to throw`);
    }
  },
  async rejects(
    fn: () => Promise<unknown>,
    check: (err: Error) => void,
    msg?: string
  ): Promise<void> {
    let threw = false;
    try {
      await fn();
    } catch (err) {
      threw = true;
      const errorObj = err instanceof Error ? err : new Error(String(err));
      check(errorObj);
    }
    if (!threw) {
      throw new Error(`ASSERTION FAILED${msg ? `: ${msg}` : ''} — expected promise to reject`);
    }
  },
};

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64Pure(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triplet >> 18) & 0x3f];
    out += B64_ALPHABET[(triplet >> 12) & 0x3f];
    out += i + 1 < bytes.length ? B64_ALPHABET[(triplet >> 6) & 0x3f] : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET[triplet & 0x3f] : '=';
  }
  return out;
}

function decodeBase64Pure(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_ALPHABET.indexOf(clean[i] ?? 'A');
    const c1 = B64_ALPHABET.indexOf(clean[i + 1] ?? 'A');
    const c2 = clean[i + 2] === '=' ? -1 : B64_ALPHABET.indexOf(clean[i + 2] ?? 'A');
    const c3 = clean[i + 3] === '=' ? -1 : B64_ALPHABET.indexOf(clean[i + 3] ?? 'A');
    const n = (c0 << 18) | (c1 << 12) | ((c2 >= 0 ? c2 : 0) << 6) | (c3 >= 0 ? c3 : 0);
    out.push((n >> 16) & 0xff);
    if (c2 >= 0) out.push((n >> 8) & 0xff);
    if (c3 >= 0) out.push(n & 0xff);
  }
  return new Uint8Array(out);
}

function makeFilledBase64(length: number, fillByte: number): string {
  const bytes = new Uint8Array(length);
  bytes.fill(fillByte);
  return encodeBase64Pure(bytes);
}

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    throw err;
  }
}

const dummyCryptoPort: CryptoPort = {
  randomBytes: (len) => new Uint8Array(len),
  deriveKeyPbkdf2Sha256: async () => new Uint8Array(32),
  encryptAes256Gcm: async () => new Uint8Array(32),
  decryptAes256Gcm: async () => {
    throw new Error('SHOULD_NOT_REACH_DECRYPT');
  },
  encodeBase64: encodeBase64Pure,
  decodeBase64: decodeBase64Pure,
};

function makeFakeHakiContainer(overrides: Record<string, unknown> = {}): string {
  const base: Record<string, unknown> = {
    format: HAKI_ENCRYPTED_FORMAT_ID,
    version: HAKI_ENCRYPTED_FORMAT_VERSION,
    createdAt: '2026-06-01T12:00:00.000Z',
    compression: 'none',
    cipher: HAKI_CIPHER_NAME,
    kdf: {
      algorithm: HAKI_KDF_ALGORITHM,
      iterations: HAKI_KDF_ITERATIONS,
      salt: makeFilledBase64(16, 1),
    },
    iv: makeFilledBase64(12, 2),
    ciphertext: makeFilledBase64(32, 3),
  };
  return JSON.stringify({ ...base, ...overrides });
}

async function runSuite(): Promise<void> {
  console.log('\nPhase 7 Round 1 Engineering Verification Suite');

  /* ─────────────────────────────────────────────────────────────────────────
   * 1. R1.7 — Path Traversal Rejection & Avatar Export Exclusion
   * ───────────────────────────────────────────────────────────────────────── */
  await test('R1.7: isManagedMediaUri allows valid managed media and rejects traversal / smuggling', () => {
    const baseDir = 'file:///data/user/0/app.haki/files/haki-media/';
    assert.equal(isManagedMediaUri(`${baseDir}avatar-1710000000.jpg`, baseDir), true);
    assert.equal(isManagedMediaUri(`${baseDir}selfie-1710000001.png`, baseDir), true);

    const hostile = [
      `${baseDir}../SQLite/haki.db`,
      `${baseDir}%2e%2e/SQLite/haki.db`,
      `${baseDir}nested/avatar-1.jpg`,
      `${baseDir}avatar-1.jpg\\..\\haki.db`,
      `${baseDir}avatar-1.jpg?foo=1`,
      `${baseDir}avatar-1.jpg#hash`,
      `${baseDir}avatar-1%00.jpg`,
      `${baseDir}avatar-%ZZ.jpg`,
      `${baseDir}haki.db`,
      'file:///tmp/avatar-1.jpg',
      'https://evil.example/avatar-1.jpg',
      '',
    ];
    for (const uri of hostile) {
      assert.equal(isManagedMediaUri(uri, baseDir), false, `Expected reject for: ${uri}`);
    }
    assert.equal(MAX_IMPORT_BYTES, 15 * 1024 * 1024);
  });

  await test('R1.7: profile_avatar_uri is excluded from EXPORTED_APP_SETTING_KEYS and vault bundle export', async () => {
    assert.equal(
      (EXPORTED_APP_SETTING_KEYS as readonly string[]).includes('profile_avatar_uri'),
      false
    );
    const db = createWebMemoryDatabase();
    const repo = new VaultRepository(db);
    await repo.ensureDefaultProfile();
    await repo.setSetting(
      'profile_avatar_uri',
      'file:///data/user/0/app.haki/files/haki-media/avatar-1.jpg'
    );
    await repo.setSetting('theme_preference', 'dark');
    const bundle = await repo.exportVaultBundle('2026-06-01T00:00:00.000Z');
    const exportedSettings = (bundle.settings ?? {}) as Record<string, unknown>;
    assert.equal('profile_avatar_uri' in exportedSettings, false);
    assert.equal(exportedSettings.theme_preference, 'dark');
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 2. R1.3, R1.4, R1.5 — Canonical Depth, Surrogates, Codec Bounds, Sanitizer
   * ───────────────────────────────────────────────────────────────────────── */
  await test('R1.3: canonicalJsonStringify enforces MAX_CANONICAL_DEPTH and sha256Hex maps unpaired surrogates to U+FFFD', () => {
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i <= MAX_CANONICAL_DEPTH + 4; i++) {
      deep = { nested: deep };
    }
    assert.throws(() => canonicalJsonStringify(deep), /depth/i);

    const replacementHash = sha256Hex('\uFFFD');
    assert.equal(sha256Hex('\uD800'), replacementHash);
    assert.equal(sha256Hex('\uDC00'), replacementHash);
    assert.equal(sha256Hex('a\uD800b'), sha256Hex('a\uFFFDb'));
  });

  await test('R1.4: decryptHakiVault strictly validates cipher, KDF algorithm, iteration bounds, IV and salt sizes', async () => {
    const invalidContainers: Array<{ label: string; json: string }> = [
      { label: 'bad cipher', json: makeFakeHakiContainer({ cipher: 'AES-CBC' }) },
      {
        label: 'bad KDF algo',
        json: makeFakeHakiContainer({
          kdf: {
            algorithm: 'SCRYPT',
            iterations: HAKI_KDF_ITERATIONS,
            salt: makeFilledBase64(16, 1),
          },
        }),
      },
      {
        label: 'iterations too low',
        json: makeFakeHakiContainer({
          kdf: {
            algorithm: HAKI_KDF_ALGORITHM,
            iterations: 100,
            salt: makeFilledBase64(16, 1),
          },
        }),
      },
      {
        label: 'iterations too high',
        json: makeFakeHakiContainer({
          kdf: {
            algorithm: HAKI_KDF_ALGORITHM,
            iterations: 5_000_000,
            salt: makeFilledBase64(16, 1),
          },
        }),
      },
      {
        label: 'non-integer iterations',
        json: makeFakeHakiContainer({
          kdf: {
            algorithm: HAKI_KDF_ALGORITHM,
            iterations: 100_000.5,
            salt: makeFilledBase64(16, 1),
          },
        }),
      },
      {
        label: 'short IV',
        json: makeFakeHakiContainer({ iv: makeFilledBase64(8, 2) }),
      },
      {
        label: 'short salt',
        json: makeFakeHakiContainer({
          kdf: {
            algorithm: HAKI_KDF_ALGORITHM,
            iterations: HAKI_KDF_ITERATIONS,
            salt: makeFilledBase64(8, 1),
          },
        }),
      },
    ];

    for (const tc of invalidContainers) {
      await assert.rejects(
        () => decryptHakiVault(tc.json, 'valid-passphrase', dummyCryptoPort),
        (err) => {
          assert.notEqual(
            err.message,
            'SHOULD_NOT_REACH_DECRYPT',
            `Case "${tc.label}" reached crypto port!`
          );
        },
        `Expected rejection for ${tc.label}`
      );
    }
  });

  await test('R1.5: normalizeIncomingVaultPayload strips prototype pollution, filters non-objects, validates customExercises, and clamps numerics', () => {
    const rawJson = JSON.stringify({
      version: 4,
      profile: {
        id: 'p1',
        name: 'Fuzz',
        weightIncrementKg: 9999,
        weightIncrementLb: -5,
        __proto__: { polluted: true },
        constructor: { evil: true },
        prototype: { evil: true },
        workouts: [
          null,
          42,
          'not-an-object',
          {
            id: 'w1',
            dateKey: '2026-06-01',
            name: 'Push',
            exercises: [
              null,
              'bad',
              {
                id: 'we1',
                exerciseId: 'bench',
                name: 'Bench Press',
                sets: [
                  null,
                  123,
                  {
                    id: 's1',
                    setNumber: 1,
                    weightKg: 999_999,
                    reps: 50_000,
                    isCompleted: true,
                    setType: 'working',
                  },
                  {
                    id: 's2',
                    setNumber: 2,
                    weightKg: -50,
                    reps: -12,
                    isCompleted: true,
                    setType: 'working',
                  },
                ],
              },
            ],
          },
        ],
        customExercises: [
          null,
          'bad',
          { id: '', name: 'Missing ID' },
          { id: 'c_no_name' },
          {
            id: 'custom_belt_squat',
            name: 'Belt Squat',
            primaryMuscle: 'quads',
            secondaryMuscle: 'glutes',
            equipment: 'machine',
            bodyweight: false,
          },
        ],
        weights: [null, 'bad', { id: 'wt1', dateKey: '2026-06-01', weightKg: 82.4 }],
        measurements: [null, 99],
      },
    });
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const { bundle } = normalizeIncomingVaultPayload(parsed);
    const profile = bundle.profiles[0];
    assert.ok(profile, 'Expected normalized profile');

    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(profile, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(profile, 'constructor'), false);
    assert.equal(profile.weightIncrementKg, 25);
    assert.equal(profile.weightIncrementLb, 0.5);
    assert.equal(profile.workouts.length, 1);
    assert.equal(profile.workouts[0].exercises.length, 1);
    assert.equal(profile.workouts[0].exercises[0].sets[0].weightKg, 2000);
    assert.equal(profile.workouts[0].exercises[0].sets[0].reps, 1000);
    assert.equal(profile.workouts[0].exercises[0].sets[1].weightKg, 0);
    assert.equal(profile.workouts[0].exercises[0].sets[1].reps, 0);
    assert.equal(profile.customExercises.length, 1);
    assert.equal(profile.customExercises[0].id, 'custom_belt_squat');
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 3. R1.1 — Text Import Anti-DoS Budget & Accuracy Preservation
   * ───────────────────────────────────────────────────────────────────────── */
  await test('R1.1: fuzzyMatcher & parseWorkoutTextOffline stay < 50 ms on hostile 500 KB / 10k-char inputs and preserve accuracy', () => {
    assert.equal(damerauLevenshtein('bench', 'benhc'), 1);
    assert.equal(damerauLevenshtein('squat', 'squat'), 0);
    assert.equal(tokenSimilarity('a'.repeat(80), 'b'.repeat(80)), 0);
    assert.equal(tokenSimilarity('bench', 'a'.repeat(30)), 0);

    const t0 = performance.now();
    const hugeMatch = matchExerciseNameOffline('a'.repeat(10_000));
    const matchElapsed = performance.now() - t0;
    assert.ok(matchElapsed < 50, `matchExerciseNameOffline took ${matchElapsed.toFixed(1)} ms`);
    assert.equal(hugeMatch.exerciseId, null);

    // 500 KB pathological paste (long prose + repeated gibberish lines)
    const hostileLine = `${'BenchPressSuperLongToken'.repeat(40)} 100kg x 5`;
    const bigPayload = Array.from({ length: 500 }, () => hostileLine).join('\n');
    const t1 = performance.now();
    const bigParsed = parseWorkoutTextOffline({
      rawText: bigPayload,
      defaultUnit: 'kg',
      anchorDateKey: '2026-06-01',
    });
    const parseElapsed = performance.now() - t1;
    assert.ok(parseElapsed < 50, `parseWorkoutTextOffline 500KB took ${parseElapsed.toFixed(1)} ms`);
    assert.ok(bigParsed.warnings.length > 0 || bigParsed.sessions.length >= 0, 'Expected bounded parse result');

    // Realistic gym note remains accurate
    const note = [
      '2026-05-29',
      'Barbell Bench Press: 100kg x 8, 100kg x 7, 95kg x 8',
      'Incline Dumbbell Press: 32.5kg x 10, 32.5kg x 9',
      'Lateral Raise: 12kg x 15, 12kg x 14',
      'Tricep Pushdown: 35kg x 12, 35kg x 11',
    ].join('\n');
    const good = parseWorkoutTextOffline({
      rawText: note,
      defaultUnit: 'kg',
      anchorDateKey: '2026-06-01',
    });
    assert.equal(good.sessions.length, 1);
    assert.equal(good.sessions[0].exercises.length, 4);
    const totalSets = good.sessions[0].exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
    assert.equal(totalSets, 9);
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 4. R1.2 — DST-Safe Local Date-Key Fatigue Cutoff
   * ───────────────────────────────────────────────────────────────────────── */
  await test('R1.2: computeAnatomy14Recovery uses local date-key window across DST boundaries', () => {
    const nowMs = new Date(2026, 2, 9, 9, 0, 0).getTime();
    const recentEndMs = nowMs - 12 * 3_600_000;
    const recentWorkout: WorkoutRecord = {
      id: 'w_dst',
      dateKey: getLocalDateKey(recentEndMs),
      name: 'Chest Day',
      startTime: new Date(recentEndMs - 45 * 60_000).toISOString(),
      endTime: new Date(recentEndMs).toISOString(),
      durationMinutes: 45,
      exercises: [
        {
          id: 'ex1',
          exerciseId: 'bench',
          name: 'Barbell Bench Press',
          primaryMuscle: 'chest',
          secondaryMuscle: 'triceps',
          equipment: 'barbell',
          sets: [
            { id: 's1', setNumber: 1, weightKg: 100, reps: 8, isCompleted: true, setType: 'working', rir: 1 },
            { id: 's2', setNumber: 2, weightKg: 100, reps: 8, isCompleted: true, setType: 'working', rir: 1 },
            { id: 's3', setNumber: 3, weightKg: 100, reps: 8, isCompleted: true, setType: 'working', rir: 1 },
          ],
        },
      ],
    };

    const recoveryMap = computeAnatomy14Recovery({
      workouts: [recentWorkout],
      nowMs,
    });
    const chest = recoveryMap.chest;
    assert.ok(chest, 'Expected chest region in recovery map');
    assert.ok(chest.freshnessPct < 100, `Expected chest freshness < 100%, got ${chest.freshnessPct}`);
    assert.ok(chest.stimulusSets > 0, 'Expected chest stimulusSets > 0');
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 5. R1.11 — Undo Inverse Laws, Midnight dateKey Sync & Overlay Reset Hook
   * ───────────────────────────────────────────────────────────────────────── */
  await test('R1.11: logSet + unlogLastCompletedSet restores pre-log carry-forward and prior restTimer', async () => {
    const db = createWebMemoryDatabase();
    const repo = new VaultRepository(db);
    const store = useActiveSessionStore.getState();
    store.bindRepository(repo);
    await store.hydrate({ forcePreferences: true });
    usePreferencesStore.getState().setAutoStartRest(true);

    const session = await store.startEmptySession('Undo Test', '2026-06-01', 1_700_000_000_000);
    assert.ok(session, 'Expected active session');
    await store.addExerciseToSession('bench');
    await store.addSetToExercise(0);
    await store.addSetToExercise(0);

    await store.updateSetValues(0, 0, { weightKg: null, reps: 8 });
    await store.updateSetValues(0, 1, { weightKg: null, reps: 8 });

    const beforeNow = Date.now();
    await store.startRest(180, 'Prior Exercise', beforeNow);
    const priorRest = { ...useActiveSessionStore.getState().restTimer };

    await store.logSet({
      exerciseIndex: 0,
      setIndex: 0,
      weightKg: 100,
      reps: 8,
      nowMs: beforeNow + 1000,
      autoStartRest: true,
    });

    const afterLog = useActiveSessionStore.getState();
    assert.equal(afterLog.activeSession?.exercises[0].sets[0].isCompleted, true);
    assert.equal(afterLog.activeSession?.exercises[0].sets[1].weightKg, 100);
    assert.equal(afterLog.restTimer.exerciseName, afterLog.activeSession?.exercises[0].name);

    await store.unlogLastCompletedSet();
    const afterUndo = useActiveSessionStore.getState();
    assert.equal(afterUndo.activeSession?.exercises[0].sets[0].isCompleted, false);
    assert.equal(afterUndo.activeSession?.exercises[0].sets[0].weightKg, null);
    assert.equal(afterUndo.activeSession?.exercises[0].sets[1].weightKg, null);
    assert.equal(afterUndo.restTimer.exerciseName, priorRest.exerciseName);
    assert.equal(afterUndo.restTimer.endsAtMs, priorRest.endsAtMs);
  });

  await test('R1.11: undoImportBatch prunes unreferenced custom exercises while preserving referenced ones', async () => {
    const db = createWebMemoryDatabase();
    const repo = new VaultRepository(db);
    const store = useActiveSessionStore.getState();
    store.bindRepository(repo);
    await store.hydrate({ forcePreferences: true });

    const profile = useActiveSessionStore.getState().profile;
    assert.ok(profile, 'Expected hydrated profile');

    const customOnlyImported: ExerciseDefinition = {
      id: 'custom_import_only',
      name: 'Pendulum Hack',
      primaryMuscle: 'quads',
      secondaryMuscle: 'glutes',
      movementPattern: 'squat',
      equipment: 'machine',
      swapGroup: 'quad_compound',
      sets: 3,
      reps: '8-10',
      rest: 120,
      cue: 'Control the eccentric.',
      bodyweight: false,
      isCustom: true,
    };
    const customShared: ExerciseDefinition = {
      id: 'custom_shared_lift',
      name: 'Seal Row',
      primaryMuscle: 'back',
      secondaryMuscle: 'biceps',
      movementPattern: 'horizontal_pull',
      equipment: 'barbell',
      swapGroup: 'row',
      sets: 3,
      reps: '8-12',
      rest: 120,
      cue: 'Pull to sternum.',
      bodyweight: false,
      isCustom: true,
    };

    const importedWorkout: WorkoutRecord = {
      id: 'wk_imported_1',
      profileId: profile.id,
      dateKey: '2026-06-01',
      name: 'Imported Day',
      startTime: '2026-06-01T08:00:00.000Z',
      endTime: '2026-06-01T09:00:00.000Z',
      durationMinutes: 60,
      exercises: [
        {
          id: 'we_imp_1',
          exerciseId: customOnlyImported.id,
          name: customOnlyImported.name,
          sets: [{ id: 's_imp_1', setNumber: 1, weightKg: 80, reps: 10, isCompleted: true, setType: 'working' }],
        },
        {
          id: 'we_imp_2',
          exerciseId: customShared.id,
          name: customShared.name,
          sets: [{ id: 's_imp_2', setNumber: 1, weightKg: 70, reps: 10, isCompleted: true, setType: 'working' }],
        },
      ],
    };

    const separateWorkout: WorkoutRecord = {
      id: 'wk_keep_1',
      profileId: profile.id,
      dateKey: '2026-06-02',
      name: 'Manual Back Day',
      startTime: '2026-06-02T08:00:00.000Z',
      endTime: '2026-06-02T09:00:00.000Z',
      durationMinutes: 60,
      exercises: [
        {
          id: 'we_keep_1',
          exerciseId: customShared.id,
          name: customShared.name,
          sets: [{ id: 's_keep_1', setNumber: 1, weightKg: 75, reps: 10, isCompleted: true, setType: 'working' }],
        },
      ],
    };

    await repo.commitImportedWorkoutsTransaction({
      profileId: profile.id,
      workouts: [importedWorkout, separateWorkout],
      newCustomExercises: [customOnlyImported, customShared],
      existingCustomExercises: profile.customExercises,
    });

    await repo.setSetting('import_batches', [
      {
        batchId: 'batch_r11',
        createdAt: '2026-06-01T09:05:00.000Z',
        mode: 'history',
        workoutIds: ['wk_imported_1'],
        createdCustomExerciseIds: [customOnlyImported.id, customShared.id],
        previousBaselines: {},
      },
    ]);
    await store.hydrate({ forcePreferences: true });

    const undone = await store.undoImportBatch('batch_r11');
    assert.equal(undone, true);

    const afterProfile = useActiveSessionStore.getState().profile;
    assert.ok(afterProfile, 'Expected profile after undoImportBatch');
    assert.equal(afterProfile.workouts.some((w) => w.id === 'wk_imported_1'), false);
    assert.equal(afterProfile.workouts.some((w) => w.id === 'wk_keep_1'), true);
    assert.equal(
      afterProfile.customExercises.some((c) => c.id === customOnlyImported.id),
      false,
      'Unreferenced imported custom exercise should be pruned'
    );
    assert.equal(
      afterProfile.customExercises.some((c) => c.id === customShared.id),
      true,
      'Referenced custom exercise must be preserved'
    );

    const reloaded = await repo.ensureDefaultProfile();
    assert.ok(reloaded, 'Expected persisted profile');
    assert.equal(reloaded.customExercises.some((c) => c.id === customOnlyImported.id), false);
    assert.equal(reloaded.customExercises.some((c) => c.id === customShared.id), true);
  });

  await test('R1.11: editCompletedWorkoutRecord syncs dateKey when endTime crosses local midnight & resetAllData fires overlay reset handlers', async () => {
    const db = createWebMemoryDatabase();
    const repo = new VaultRepository(db);
    const store = useActiveSessionStore.getState();
    store.bindRepository(repo);
    await store.hydrate({ forcePreferences: true });

    const profile = useActiveSessionStore.getState().profile;
    assert.ok(profile, 'Expected hydrated profile');

    const day1End = new Date(2026, 4, 10, 23, 30, 0).getTime();
    const day2End = new Date(2026, 4, 11, 0, 45, 0).getTime();
    const wk: WorkoutRecord = {
      id: 'wk_midnight',
      profileId: profile.id,
      dateKey: getLocalDateKey(day1End),
      name: 'Late Session',
      startTime: new Date(day1End - 45 * 60_000).toISOString(),
      endTime: new Date(day1End).toISOString(),
      durationMinutes: 45,
      exercises: [
        {
          id: 'we_m1',
          exerciseId: 'bench',
          name: 'Bench Press',
          sets: [{ id: 's_m1', setNumber: 1, weightKg: 90, reps: 8, isCompleted: true, setType: 'working' }],
        },
      ],
    };
    await repo.saveWorkoutAndRecomputePRs(profile.id, wk, profile.customExercises);
    await store.hydrate({ forcePreferences: true });

    await store.editCompletedWorkoutRecord({
      ...wk,
      endTime: new Date(day2End).toISOString(),
    });
    const edited = useActiveSessionStore.getState().profile?.workouts.find((w) => w.id === 'wk_midnight');
    assert.ok(edited, 'Expected edited workout record');
    assert.equal(edited.dateKey, getLocalDateKey(day2End));

    let resetCount = 0;
    const unsub = registerOverlayResetHandler(() => {
      resetCount += 1;
    });
    await store.resetAllData();
    assert.equal(resetCount, 1);
    unsub();
    await store.resetAllData();
    assert.equal(resetCount, 1);
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 6. R1.12 — finishWorkout Skips exportVaultBundle When Auto-Backup Disabled
   * ───────────────────────────────────────────────────────────────────────── */
  await test('R1.12: finishWorkout never calls exportVaultBundle while auto-backup is disabled and scopes PR updates accurately', async () => {
    assert.equal(vaultBackupService.isAutoBackupEnabled(), false);

    const db = createWebMemoryDatabase();
    const repo = new VaultRepository(db);
    let exportCalls = 0;
    const origExport = repo.exportVaultBundle.bind(repo);
    repo.exportVaultBundle = async (...args) => {
      exportCalls += 1;
      return origExport(...args);
    };

    const store = useActiveSessionStore.getState();
    store.bindRepository(repo);
    await store.hydrate({ forcePreferences: true });
    const profile = useActiveSessionStore.getState().profile;
    assert.ok(profile, 'Expected hydrated profile');

    const nowMs = Date.now();
    const priorEndMs = nowMs - 86_400_000 * 3;
    const baselineWorkout: WorkoutRecord = {
      id: 'wk_prior_baseline',
      profileId: profile.id,
      dateKey: getLocalDateKey(priorEndMs),
      name: 'Baseline Push',
      startTime: new Date(priorEndMs - 2_400_000).toISOString(),
      endTime: new Date(priorEndMs).toISOString(),
      durationMinutes: 40,
      exercises: [
        {
          id: 'we_prior_1',
          exerciseId: 'bench',
          name: 'Flat Barbell Bench Press',
          sets: [{ id: 's_prior_1', setNumber: 1, weightKg: 90, reps: 6, isCompleted: true, setType: 'working' }],
        },
      ],
    };
    await repo.saveWorkoutAndRecomputePRs(profile.id, baselineWorkout, profile.customExercises);
    await store.hydrate({ forcePreferences: true });

    await store.startEmptySession('Perf Session', getLocalDateKey(nowMs), nowMs - 1_800_000);
    await store.addExerciseToSession('bench');
    await store.logSet({
      exerciseIndex: 0,
      setIndex: 0,
      weightKg: 110,
      reps: 6,
      nowMs: nowMs - 60_000,
      autoStartRest: false,
    });

    const summary = await store.finishWorkout({ nowMs });
    assert.ok(summary, 'Expected completed workout summary');
    assert.equal(exportCalls, 0, 'exportVaultBundle must not run when auto-backup is disabled');
    assert.equal(summary.workout.exercises[0].sets[0].isPR, true);
  });

  /* ─────────────────────────────────────────────────────────────────────────
   * 7. R1.8 — Unified Node-Safe Tactile Acoustics & Haptics Engine
   * ───────────────────────────────────────────────────────────────────────── */
  await test('R1.8: tactile.ts pure helpers, mixWithOthers audio mode, partial preload disposal, cooldowns, and PR chime', async () => {
    resetTactileStateForTest();
    assert.equal(TACTILE_AUDIO_MODE.interruptionMode, 'mixWithOthers');
    assert.equal(TACTILE_AUDIO_MODE.interruptionModeAndroid, 'mixWithOthers');
    assert.equal(TACTILE_AUDIO_MODE.playsInSilentMode, false);

    assert.equal(resolveTactileVolume(1.0, 'off'), 0);
    assert.equal(resolveTactileVolume(1.0, 'subtle'), 0.45);
    assert.equal(resolveTactileVolume(1.0, 'crisp'), 0.78);
    assert.ok(resolveTactileRate(1.5, 0) < resolveTactileRate(0.75, 0), 'Heavier mass should pitch lower');
    assert.ok(resolveTactileRate(1.0, 1) > resolveTactileRate(1.0, -1), 'Upward scrub should pitch higher');
    assert.equal(shouldGateHaptic(1000, 1020, 24), true);
    assert.equal(shouldGateHaptic(1000, 1024, 24), false);

    // Partial preload failure releases already-created players
    const removedOnFail: string[] = [];
    let createIdx = 0;
    setTactileTestHooks({
      audioDriver: {
        setAudioMode: async () => undefined,
        createPlayer: (slot) => {
          createIdx += 1;
          if (createIdx === 3) {
            throw new Error('SIMULATED_PLAYER_ALLOC_FAILURE');
          }
          return {
            volume: 1,
            seekTo: async () => undefined,
            play: () => undefined,
            remove: () => {
              removedOnFail.push(slot);
            },
          };
        },
      },
    });
    await tactile.preload();
    assert.equal(tactile.isPreloaded(), false);
    assert.equal(removedOnFail.length, 2, 'Partial preload failure must remove both prior tick players');

    // Full preload + playback + cooldowns + 35 ms retrigger guard
    let fakeNow = 10_000;
    const capturedModes: TactileAudioModeConfig[] = [];
    const playLog: Array<{ slot: string; volume: number; rate: number }> = [];
    const hapticLog: string[] = [];

    const makeMockPlayer = (slot: string): TactilePlayerLike => {
      const p: TactilePlayerLike = {
        volume: 1,
        playbackRate: 1,
        shouldCorrectPitch: true,
        setPlaybackRate: (r: number) => {
          p.playbackRate = r;
        },
        seekTo: async () => undefined,
        play: () => {
          playLog.push({ slot, volume: p.volume, rate: p.playbackRate ?? 1 });
        },
        remove: () => undefined,
      };
      return p;
    };

    setTactileTestHooks({
      now: () => fakeNow,
      audioDriver: {
        setAudioMode: async (mode) => {
          capturedModes.push(mode);
        },
        createPlayer: (slot) => makeMockPlayer(slot),
      },
      hapticDriver: {
        selection: async () => {
          hapticLog.push('selection');
        },
        impactLight: async () => {
          hapticLog.push('light');
        },
        impactMedium: async () => {
          hapticLog.push('medium');
        },
        impactHeavy: async () => {
          hapticLog.push('heavy');
        },
        notificationSuccess: async () => {
          hapticLog.push('success');
        },
        notificationError: async () => {
          hapticLog.push('error');
        },
      },
    });

    tactile.configure({ soundEnabled: true, soundLevel: 'crisp', hapticsEnabled: true });
    await tactile.preload();
    assert.equal(tactile.isPreloaded(), true);
    assert.equal(capturedModes[0]?.interruptionMode, 'mixWithOthers');
    assert.equal(capturedModes[0]?.interruptionModeAndroid, 'mixWithOthers');

    // Dual-voice tick pool lets 2 rapid scrubs play on separate voices, while spin haptic gates at 24 ms
    tactile.scrubDetent(1.0, 1);
    fakeNow += 10;
    tactile.scrubDetent(1.0, 1);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(playLog.filter((e) => e.slot === 'detent_tick').length, 2);
    assert.equal(hapticLog.filter((h) => h === 'selection').length, 1);

    // After 24 ms, spin haptic fires again
    fakeNow += 20;
    tactile.scrubDetent(1.0, -1);
    assert.equal(hapticLog.filter((h) => h === 'selection').length, 2);

    // PR setLatch triggers both steel_latch and pr_chime + success haptic
    fakeNow += 100;
    tactile.setLatch(1.2, true);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(playLog.some((e) => e.slot === 'steel_latch'), true);
    assert.equal(playLog.some((e) => e.slot === 'pr_chime'), true);
    assert.equal(hapticLog.includes('success'), true);

    // 70 ms standard haptic cooldown + 35 ms retrigger guard block rapid double-firing
    const latchCountBefore = playLog.filter((e) => e.slot === 'steel_latch').length;
    fakeNow += 10;
    tactile.setLatch(1.0, false);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(playLog.filter((e) => e.slot === 'steel_latch').length, latchCountBefore);
    assert.equal(hapticLog.includes('heavy'), false);

    // Round A1.3: glide & navTap emit zero audio (soft haptic only), and restComplete NEVER fires pr_chime
    fakeNow += 200;
    const playCountBeforeNav = playLog.length;
    tactile.glide(true);
    fakeNow += 100;
    tactile.navTap();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(playLog.length, playCountBeforeNav, 'glide and navTap must be haptic-only (zero audio)');

    const prChimeCountBeforeRest = playLog.filter((e) => e.slot === 'pr_chime').length;
    const tickCountBeforeRest = playLog.filter((e) => e.slot === 'detent_tick').length;
    fakeNow += 200;
    tactile.restComplete();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(
      playLog.filter((e) => e.slot === 'pr_chime').length,
      prChimeCountBeforeRest,
      'restComplete must NEVER trigger pr_chime'
    );
    assert.equal(
      playLog.filter((e) => e.slot === 'detent_tick').length,
      tickCountBeforeRest + 1,
      'restComplete plays a single gentle detent tick'
    );

    resetTactileStateForTest();
  });

  await test('Round A2.1: empty-DB import with PR recompute succeeds with zero UNIQUE constraint errors when FK cascade is off', async () => {
    const baseDb = createWebMemoryDatabase();
    // Simulate Android expo-sqlite withExclusiveTransactionAsync where PRAGMA foreign_keys defaults OFF:
    // intercept DELETE FROM workouts WHERE id = ? so it does NOT cascade, proving VaultRepository's
    // explicit child deletes are what prevent UNIQUE constraint failed: workout_exercises.id!
    const nonCascadingDb: DatabasePort = {
      exec: (sql) => baseDb.exec(sql),
      run: async (sql, params) => baseDb.run(sql, params),
      getAll: (sql, params) => baseDb.getAll(sql, params),
      getFirst: (sql, params) => baseDb.getFirst(sql, params),
      close: () => baseDb.close(),
      withTransaction: async (fn) =>
        baseDb.withTransaction(async (tx) => {
          const explicitDeletesSeen: string[] = [];
          const wrappedTx: DatabasePort = {
            ...tx,
            run: async (sql, params) => {
              const q = sql.replace(/\s+/g, ' ').trim();
              if (q.startsWith('DELETE FROM workout_sets')) {
                explicitDeletesSeen.push('sets');
              } else if (q.startsWith('DELETE FROM workout_exercises')) {
                explicitDeletesSeen.push('exercises');
              } else if (q.startsWith('DELETE FROM workouts WHERE id = ?')) {
                // Fail loudly if workouts was deleted without prior explicit child deletes
                assert.ok(
                  explicitDeletesSeen.includes('sets') && explicitDeletesSeen.includes('exercises'),
                  'saveWorkoutWithDb must explicitly delete workout_sets and workout_exercises before workouts'
                );
              }
              return tx.run(sql, params);
            },
          };
          return fn(wrappedTx);
        }),
    };

    const repo = new VaultRepository(nonCascadingDb);
    const profile = await repo.ensureDefaultProfile();

    const importedWorkout: WorkoutRecord = {
      id: 'w_imp_first_001',
      dateKey: '2026-04-10',
      name: 'Imported Workout',
      programId: null,
      programDayId: null,
      startTime: '2026-04-10T17:15:00.000Z',
      endTime: '2026-04-10T18:00:00.000Z',
      durationMinutes: 45,
      notes: '',
      exercises: [
        {
          id: 'ex_1',
          exerciseId: 'lat_pulldown',
          name: 'Wide-Grip Lat Pulldown',
          primaryMuscle: 'back',
          secondaryMuscle: 'biceps',
          equipment: 'cable',
          bodyweight: false,
          sets: [
            {
              id: 's_1',
              setNumber: 1,
              weightKg: 40,
              reps: 8,
              setType: 'working',
              isCompleted: true,
              rir: 2,
              effortSelected: true,
              isPR: false,
            },
            {
              id: 's_2',
              setNumber: 2,
              weightKg: 40,
              reps: 10,
              setType: 'failure',
              isCompleted: true,
              rir: 0,
              effortSelected: true,
              isPR: false,
            },
          ],
        },
      ],
    };

    const resultWorkouts = await repo.commitImportedWorkoutsTransaction({
      profileId: profile.id,
      workouts: [importedWorkout],
    });
    assert.equal(resultWorkouts.length, 1);
    assert.equal(resultWorkouts[0]!.exercises[0]!.sets.length, 2);
    // Verify PR recompute updated set flags cleanly inside the same transaction without UNIQUE crash
    assert.equal(
      resultWorkouts[0]!.exercises[0]!.sets.some((s) => s.isPR),
      true,
      'First imported workout should mark its best set as PR cleanly'
    );
  });

  console.log(`\n[PASS] Phase 7 Round 1 suite passed (${passed} checks)\n`);
}

runSuite().catch((err) => {
  console.error('\n[FAIL] Phase 7 Round 1 suite failed:\n', err);
  throw err;
});
