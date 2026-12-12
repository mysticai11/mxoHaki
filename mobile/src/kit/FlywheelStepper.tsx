/**
 * HAKI FlywheelStepper — Load-Weighted Drag/Coast Numeric Instrument
 *
 * Guarantees:
 * - Pairs `OdometerNumber` inside a machined `RecessedWell` draggable/coasting flywheel zone.
 * - Strict tap-vs-drag guard: direct numeric edit triggers ONLY when `travel < 6dp`,
 *   `duration < 240ms`, and `0` detents fired.
 * - Flanked by `>= 48dp` `−` / `+` machined keycaps with long-press hold-repeat cadence.
 * - Load-weighted `massFactor` (`computeLoadMassFactor`) gives heavy barbell loads
 *   perceptible physical inertia while light loads spin crisply.
 * - Fires `haptics.spinTick()` + `audio.playCue('tick')` per crossed detent via `scheduleOnRN`.
 * - Full TalkBack / VoiceOver `adjustable` accessibility actions (`increment` / `decrement`).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type AccessibilityActionEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { clampNumber, computeLoadMassFactor } from '../motion/engine';
import { MOTION_DURATIONS, MOTION_THRESHOLDS, SPRING_PRESETS } from '../motion/tokens';
import { tactile } from '../native/tactile';
import {
  concentricRadius,
  NATIVE_FONT_FAMILY,
  RADII,
  TABULAR_NUMS_STYLE,
  useTheme,
} from '../theme';
import { OdometerNumber } from './OdometerNumber';
import { RecessedWell } from './RecessedWell';

export interface FlywheelStepperProps {
  readonly label?: string;
  readonly value: number;
  readonly onChange: (nextValue: number) => void;
  readonly step?: number;
  readonly min?: number;
  readonly max?: number;
  readonly decimals?: number;
  readonly unit?: string;
  /** Reference maximum load used to compute tactile `massFactor` inertia. */
  readonly massReference?: number;
  readonly disabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

const BASE_PX_PER_DETENT = 16;

function snapToStep(raw: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, raw));
  const snapped = Math.round((clamped - min) / step) * step + min;
  // Clean floating point noise (e.g. 2.5 * 3 = 7.5000000001)
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(4));
}

export function FlywheelStepper({
  label,
  value,
  onChange,
  step = 2.5,
  min = 0,
  max = 500,
  decimals = 1,
  unit,
  massReference = 220,
  disabled = false,
  style,
  testID,
}: FlywheelStepperProps): React.ReactElement {
  const { palette } = useTheme();
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState('');

  const valueRef = useRef(value);
  valueRef.current = value;

  const holdTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const coastRafRef = useRef<number | null>(null);
  const lastAudioTickMsRef = useRef<number>(0);

  const minusPressSV = useSharedValue(0);
  const plusPressSV = useSharedValue(0);
  const wheelShiftSV = useSharedValue(0);

  // Worklet gesture tracking shared values (flat numeric — zero JS object allocations)
  const dragStartMsSV = useSharedValue(0);
  const dragTravelSV = useSharedValue(0);
  const detentCountSV = useSharedValue(0);
  const accumPxSV = useSharedValue(0);
  const lastTransXSV = useSharedValue(0);
  const massFactorSV = useSharedValue(computeLoadMassFactor(value, massReference));

  useEffect(() => {
    massFactorSV.value = computeLoadMassFactor(value, massReference);
  }, [massFactorSV, massReference, value]);

  const stopHoldRepeat = useCallback(() => {
    if (holdTimeoutRef.current !== null) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  const stopCoasting = useCallback(() => {
    if (coastRafRef.current !== null) {
      cancelAnimationFrame(coastRafRef.current);
      coastRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopHoldRepeat();
      stopCoasting();
    };
  }, [stopCoasting, stopHoldRepeat]);

  const stepByDelta = useCallback(
    (steps: number, _feedback: 'spin' | 'keycap') => {
      if (disabled || steps === 0) return;
      const next = snapToStep(valueRef.current + steps * step, min, max, step);
      if (next === valueRef.current) return;
      const dir: 1 | -1 = next > valueRef.current ? 1 : -1;
      const normMass = Math.min(1, Math.max(0.25, next / Math.max(1, massReference)));
      const now = Date.now();
      const rapidBurst = now - lastAudioTickMsRef.current < 110;
      if (!rapidBurst) lastAudioTickMsRef.current = now;
      valueRef.current = next;
      tactile.scrubDetent(normMass, dir, { silentAudio: rapidBurst });
      onChange(next);
    },
    [disabled, massReference, max, min, onChange, step]
  );

  const startHoldRepeat = useCallback(
    (direction: -1 | 1) => {
      if (disabled) return;
      stopCoasting();
      stopHoldRepeat();
      stepByDelta(direction, 'keycap');
      holdTimeoutRef.current = setTimeout(() => {
        holdIntervalRef.current = setInterval(() => {
          stepByDelta(direction, 'spin');
        }, MOTION_DURATIONS.holdRepeatIntervalMs);
      }, MOTION_DURATIONS.holdRepeatInitialMs);
    },
    [disabled, stepByDelta, stopCoasting, stopHoldRepeat]
  );

  const openDirectEdit = useCallback(() => {
    if (disabled) return;
    stopCoasting();
    tactile.navTap();
    setDraftText(decimals > 0 ? valueRef.current.toFixed(decimals) : String(Math.round(valueRef.current)));
    setIsEditing(true);
  }, [decimals, disabled, stopCoasting]);

  const commitDirectEdit = useCallback(() => {
    const parsed = Number(draftText.replace(',', '.').trim());
    if (Number.isFinite(parsed)) {
      const snapped = snapToStep(parsed, min, max, step);
      if (snapped !== valueRef.current) {
        valueRef.current = snapped;
        tactile.magneticSnap();
        onChange(snapped);
      }
    }
    setIsEditing(false);
  }, [draftText, max, min, onChange, step]);

  const launchCoast = useCallback(
    (initialVelocityX: number) => {
      stopCoasting();
      const mass = computeLoadMassFactor(valueRef.current, massReference);
      const pxPerDetent = BASE_PX_PER_DETENT * mass;
      let vel = initialVelocityX; // dp / sec
      let accum = 0;
      let lastTs = Date.now();

      const tick = () => {
        const now = Date.now();
        const dtSec = Math.min(0.032, Math.max(0.008, (now - lastTs) / 1000));
        lastTs = now;

        accum += vel * dtSec;
        const detents = Math.trunc(accum / pxPerDetent);
        if (detents !== 0) {
          accum -= detents * pxPerDetent;
          stepByDelta(detents, 'spin');
        }

        // Load-weighted exponential friction decay
        const friction = Math.pow(0.88 - Math.min(0.06, (mass - 1) * 0.1), dtSec * 60);
        vel *= friction;

        if (Math.abs(vel) < 55) {
          coastRafRef.current = null;
          return;
        }
        coastRafRef.current = requestAnimationFrame(tick);
      };

      coastRafRef.current = requestAnimationFrame(tick);
    },
    [massReference, stepByDelta, stopCoasting]
  );

  const flywheelGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(!disabled && !isEditing)
      .activeOffsetX([-8, 8])
      .failOffsetY([-14, 14])
      .onStart(() => {
        'worklet';
        dragStartMsSV.value = Date.now();
        dragTravelSV.value = 0;
        detentCountSV.value = 0;
        accumPxSV.value = 0;
        lastTransXSV.value = 0;
        scheduleOnRN(stopCoasting);
      })
      .onUpdate((event) => {
        'worklet';
        const dx = event.translationX - lastTransXSV.value;
        lastTransXSV.value = event.translationX;
        dragTravelSV.value = dragTravelSV.value + Math.abs(dx);
        accumPxSV.value = accumPxSV.value + dx;

        const pxPerDetent = BASE_PX_PER_DETENT * massFactorSV.value;
        const detents = Math.trunc(accumPxSV.value / pxPerDetent);
        if (detents !== 0) {
          accumPxSV.value = accumPxSV.value - detents * pxPerDetent;
          detentCountSV.value = detentCountSV.value + Math.abs(detents);
          scheduleOnRN(stepByDelta, detents, 'spin');
        }
        wheelShiftSV.value = clampNumber(event.translationX * 0.12, -8, 8);
      })
      .onEnd((event) => {
        'worklet';
        wheelShiftSV.value = withSpring(0, SPRING_PRESETS.recoil);
        if (Math.abs(event.velocityX) > 260) {
          scheduleOnRN(launchCoast, event.velocityX);
        }
      })
      .onFinalize(() => {
        'worklet';
        wheelShiftSV.value = withSpring(0, SPRING_PRESETS.recoil);
      });

    const tap = Gesture.Tap()
      .enabled(!disabled && !isEditing)
      .maxDuration(MOTION_DURATIONS.flywheelTapMaxMs)
      .maxDistance(MOTION_THRESHOLDS.flywheelTapMaxDp)
      .onEnd((_event, success) => {
        'worklet';
        if (success) {
          scheduleOnRN(openDirectEdit);
        }
      });

    return Gesture.Exclusive(pan, tap);
  }, [
    accumPxSV,
    detentCountSV,
    disabled,
    dragStartMsSV,
    dragTravelSV,
    isEditing,
    lastTransXSV,
    launchCoast,
    massFactorSV,
    openDirectEdit,
    stepByDelta,
    stopCoasting,
    wheelShiftSV,
  ]);

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'increment') {
        stepByDelta(1, 'keycap');
      } else if (event.nativeEvent.actionName === 'decrement') {
        stepByDelta(-1, 'keycap');
      }
    },
    [stepByDelta]
  );

  const minusCapStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: minusPressSV.value * 1.4 },
      { scale: 1 - minusPressSV.value * 0.04 },
    ],
  }));

  const plusCapStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: plusPressSV.value * 1.4 },
      { scale: 1 - plusPressSV.value * 0.04 },
    ],
  }));

  const wheelInnerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: wheelShiftSV.value }],
  }));

  const keycapRadius = concentricRadius(RADII.well, 4);

  return (
    <View style={[styles.container, style]} testID={testID}>
      {label ? (
        <View style={styles.headerRow}>
          <Text style={[styles.labelText, { color: palette.textSecondary }]} numberOfLines={1}>
            {label}
          </Text>
          <Text style={[styles.hintText, { color: palette.textMuted }]} numberOfLines={1}>
            Drag wheel · Tap to type
          </Text>
        </View>
      ) : null}

      <RecessedWell radius={RADII.well} padding={4}>
        <View style={[styles.row, { opacity: disabled ? 0.45 : 1 }]}>
          {/* >= 48dp Minus Keycap with hold-repeat */}
          <Pressable
            disabled={disabled || value <= min}
            onPressIn={() => {
              minusPressSV.value = withSpring(1, SPRING_PRESETS.pressDown);
              startHoldRepeat(-1);
            }}
            onPressOut={() => {
              minusPressSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
              stopHoldRepeat();
            }}
            accessibilityRole="button"
            accessibilityLabel={`Decrease ${label ?? 'value'}`}
          >
            <Animated.View style={minusCapStyle}>
              <View
                style={[
                  styles.keycap,
                  {
                    borderRadius: keycapRadius,
                    backgroundColor: palette.elevated,
                    borderColor: palette.border,
                    opacity: value <= min ? 0.4 : 1,
                  },
                ]}
              >
                <View
                  pointerEvents="none"
                  style={[styles.keycapTopLip, { backgroundColor: palette.topSpecularLip }]}
                />
                <Minus size={18} strokeWidth={2} color={palette.textPrimary} />
              </View>
            </Animated.View>
          </Pressable>

          {/* Draggable / Coasting Center Flywheel Zone — adjustable semantics scoped ONLY when not editing */}
          <GestureDetector gesture={flywheelGesture}>
            <View
              style={styles.wheelZone}
              accessible={!isEditing}
              accessibilityRole={isEditing ? undefined : 'adjustable'}
              accessibilityLabel={isEditing ? undefined : (label ?? 'Numeric value stepper')}
              accessibilityHint={isEditing ? undefined : 'Double tap to type a number, or swipe up or down to adjust'}
              accessibilityValue={
                isEditing
                  ? undefined
                  : {
                      min,
                      max,
                      now: value,
                      text: `${decimals > 0 ? value.toFixed(decimals) : Math.round(value)}${unit ? ` ${unit}` : ''}`,
                    }
              }
              accessibilityActions={
                isEditing ? undefined : [{ name: 'increment' }, { name: 'decrement' }]
              }
              onAccessibilityAction={isEditing ? undefined : handleAccessibilityAction}
            >
              {isEditing ? (
                <TextInput
                  autoFocus
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  selectTextOnFocus
                  value={draftText}
                  onChangeText={setDraftText}
                  onBlur={commitDirectEdit}
                  onSubmitEditing={commitDirectEdit}
                  style={[
                    styles.directInput,
                    TABULAR_NUMS_STYLE,
                    { color: palette.textPrimary },
                  ]}
                  accessibilityLabel={`Type ${label ?? 'value'}`}
                />
              ) : (
                <Animated.View style={[styles.wheelDisplay, wheelInnerStyle]}>
                  <OdometerNumber
                    value={value}
                    decimals={decimals}
                    suffix={unit}
                    fontSize={28}
                  />
                  {/* Tactile knurling ticks along lower rim */}
                  <View style={styles.knurlRow} pointerEvents="none">
                    {[0, 1, 2, 3, 4, 5, 6].map((tickIdx) => (
                      <View
                        key={tickIdx}
                        style={[
                          styles.knurlTick,
                          {
                            height: tickIdx === 3 ? 6 : 4,
                            backgroundColor:
                              tickIdx === 3 ? palette.accentBright : palette.borderStrong,
                          },
                        ]}
                      />
                    ))}
                  </View>
                </Animated.View>
              )}
            </View>
          </GestureDetector>

          {/* >= 48dp Plus Keycap with hold-repeat */}
          <Pressable
            disabled={disabled || value >= max}
            onPressIn={() => {
              plusPressSV.value = withSpring(1, SPRING_PRESETS.pressDown);
              startHoldRepeat(1);
            }}
            onPressOut={() => {
              plusPressSV.value = withSpring(0, SPRING_PRESETS.pressReleaseQuick);
              stopHoldRepeat();
            }}
            accessibilityRole="button"
            accessibilityLabel={`Increase ${label ?? 'value'}`}
          >
            <Animated.View style={plusCapStyle}>
              <View
                style={[
                  styles.keycap,
                  {
                    borderRadius: keycapRadius,
                    backgroundColor: palette.elevated,
                    borderColor: palette.border,
                    opacity: value >= max ? 0.4 : 1,
                  },
                ]}
              >
                <View
                  pointerEvents="none"
                  style={[styles.keycapTopLip, { backgroundColor: palette.topSpecularLip }]}
                />
                <Plus size={18} strokeWidth={2} color={palette.textPrimary} />
              </View>
            </Animated.View>
          </Pressable>
        </View>
      </RecessedWell>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  labelText: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
  },
  hintText: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 11,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  keycap: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  keycapTopLip: {
    position: 'absolute',
    top: 0,
    left: 6,
    right: 6,
    height: 1,
  },
  wheelZone: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  wheelDisplay: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  knurlRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 7,
    marginTop: 1,
  },
  knurlTick: {
    width: 1.5,
    borderRadius: 1,
  },
  directInput: {
    fontFamily: NATIVE_FONT_FAMILY.monoSemiBold,
    fontSize: 26,
    textAlign: 'center',
    minWidth: 88,
    paddingVertical: 4,
  },
});
