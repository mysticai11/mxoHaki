/**
 * HAKI Error Boundaries — Widget Isolation & Crash-Safe Emergency Vault Export
 *
 * - `WidgetErrorBoundary`: Isolates individual cards/charts/analytics panels with a
 *   machined inline retry card so one faulty widget never crashes an active workout.
 * - `RootErrorBoundary`: Zero-context-dependency root shield wired directly to
 *   `exportEmergencyRawBackup()` (SQLite `.db` share with automatic JSON fallback)
 *   so users can always rescue their training history even on a fatal startup crash.
 */

import React from 'react';
import {
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react-native';
import { exportEmergencyRawBackup } from '../data/sqliteDatabase';
import { DARK_CARBON_PALETTE, NATIVE_FONT_FAMILY, RADII, useTheme } from '../theme';
import { MachinedCard } from './MachinedCard';
import { TactileButton } from './TactileButton';

/* ───────────────────────────────────────────────────────────────────────────
 * WidgetErrorBoundary — Inline Machined Retry Surface
 * ─────────────────────────────────────────────────────────────────────────── */

export interface WidgetErrorBoundaryProps {
  readonly title?: string;
  readonly children: React.ReactNode;
  readonly onReset?: () => void;
}

interface WidgetErrorState {
  readonly hasError: boolean;
  readonly message: string;
}

function WidgetFallbackCard({
  title,
  message,
  onRetry,
}: {
  readonly title: string;
  readonly message: string;
  readonly onRetry: () => void;
}): React.ReactElement {
  const { palette } = useTheme();
  return (
    <MachinedCard variant="static" elevation="L1" padding={16}>
      <View style={styles.widgetHeader}>
        <View style={[styles.iconBadge, { backgroundColor: palette.dangerSoft, borderColor: palette.dangerBorder }]}>
          <AlertTriangle size={16} strokeWidth={2} color={palette.danger} />
        </View>
        <View style={styles.widgetTitleCol}>
          <Text style={[styles.widgetTitle, { color: palette.textPrimary }]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={[styles.widgetSub, { color: palette.textMuted }]} numberOfLines={2}>
            {message || 'This panel ran into an unexpected error.'}
          </Text>
        </View>
      </View>
      <View style={styles.widgetFooter}>
        <TactileButton
          label="Retry Panel"
          variant="secondary"
          size="sm"
          leftIcon={<RotateCcw size={14} strokeWidth={2} color={palette.textPrimary} />}
          onPress={onRetry}
        />
      </View>
    </MachinedCard>
  );
}

export class WidgetErrorBoundary extends React.Component<
  WidgetErrorBoundaryProps,
  WidgetErrorState
> {
  public override state: WidgetErrorState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: unknown): WidgetErrorState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected widget error.',
    };
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  public override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <WidgetFallbackCard
          title={this.props.title ?? 'Widget Unavailable'}
          message={this.state.message}
          onRetry={this.handleRetry}
        />
      );
    }
    return this.props.children;
  }
}

/* ───────────────────────────────────────────────────────────────────────────
 * RootErrorBoundary — Standalone Crash Shield + Emergency Backup Export
 * ─────────────────────────────────────────────────────────────────────────── */

export interface RootErrorBoundaryProps {
  readonly children: React.ReactNode;
}

interface RootErrorState {
  readonly hasError: boolean;
  readonly message: string;
  readonly exporting: boolean;
  readonly exportStatus: string | null;
}

export class RootErrorBoundary extends React.Component<
  RootErrorBoundaryProps,
  RootErrorState
> {
  public override state: RootErrorState = {
    hasError: false,
    message: '',
    exporting: false,
    exportStatus: null,
  };

  public static getDerivedStateFromError(error: unknown): Partial<RootErrorState> {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected application error.',
    };
  }

  private handleExportBackup = async (): Promise<void> => {
    if (this.state.exporting) return;
    this.setState({ exporting: true, exportStatus: null });
    try {
      const result = await exportEmergencyRawBackup();
      const formatLabel = result.format ? ` (${result.format})` : '';
      this.setState({
        exporting: false,
        exportStatus:
          result.status === 'shared'
            ? `Emergency backup exported${formatLabel}: ${result.message}`
            : result.message,
      });
    } catch (err) {
      this.setState({
        exporting: false,
        exportStatus:
          err instanceof Error
            ? `Backup failed: ${err.message}`
            : 'Emergency backup failed.',
      });
    }
  };

  private handleRetryApp = (): void => {
    this.setState({
      hasError: false,
      message: '',
      exporting: false,
      exportStatus: null,
    });
  };

  public override render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    // Standalone Dark Carbon fallback tokens (zero context dependency if ThemeProvider crashed)
    const p = DARK_CARBON_PALETTE;
    const androidTopInset = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0;

    return (
      <SafeAreaView
        style={[
          styles.rootFallback,
          { backgroundColor: p.bg, paddingTop: androidTopInset },
        ]}
      >
        <View style={styles.rootCenter}>
          <View
            style={[
              styles.rootCard,
              {
                backgroundColor: p.surface,
                borderColor: p.borderStrong,
              },
            ]}
          >
            <View
              style={[
                styles.rootBadge,
                { backgroundColor: p.dangerSoft, borderColor: p.dangerBorder },
              ]}
            >
              <AlertTriangle size={22} strokeWidth={2} color={p.danger} />
            </View>

            <Text style={[styles.rootTitle, { color: p.textPrimary }]}>
              HAKI paused to protect your vault
            </Text>
            <Text style={[styles.rootBody, { color: p.textSecondary }]}>
              Your local SQLite workout database is intact. You can export an emergency backup
              before restarting the interface.
            </Text>

            {this.state.message ? (
              <View
                style={[
                  styles.errorBox,
                  { backgroundColor: p.well, borderColor: p.hairline },
                ]}
              >
                <Text style={[styles.errorText, { color: p.textMuted }]} numberOfLines={4}>
                  {this.state.message}
                </Text>
              </View>
            ) : null}

            {this.state.exportStatus ? (
              <Text style={[styles.exportStatus, { color: p.accentBright }]}>
                {this.state.exportStatus}
              </Text>
            ) : null}

            <View style={styles.rootActions}>
              <Pressable
                disabled={this.state.exporting}
                onPress={() => {
                  void this.handleExportBackup();
                }}
                accessibilityRole="button"
                accessibilityLabel="Export Emergency Backup"
                style={[
                  styles.rootPrimaryBtn,
                  {
                    backgroundColor: p.ctaBg,
                    opacity: this.state.exporting ? 0.6 : 1,
                  },
                ]}
              >
                <Download size={16} strokeWidth={2} color={p.ctaText} />
                <Text style={[styles.rootPrimaryLabel, { color: p.ctaText }]}>
                  {this.state.exporting ? 'Exporting Backup...' : 'Export Emergency Backup'}
                </Text>
              </Pressable>

              <Pressable
                onPress={this.handleRetryApp}
                accessibilityRole="button"
                accessibilityLabel="Reload Interface"
                style={[
                  styles.rootSecondaryBtn,
                  { backgroundColor: p.elevated, borderColor: p.borderStrong },
                ]}
              >
                <RotateCcw size={16} strokeWidth={2} color={p.textPrimary} />
                <Text style={[styles.rootSecondaryLabel, { color: p.textPrimary }]}>
                  Reload Interface
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </SafeAreaView>
    );
  }
}

const styles = StyleSheet.create({
  widgetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  widgetTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  widgetTitle: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  widgetSub: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 12,
    lineHeight: 16,
  },
  widgetFooter: {
    marginTop: 12,
    alignItems: 'flex-start',
  },
  rootFallback: {
    flex: 1,
  },
  rootCenter: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  rootCard: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 22,
    gap: 14,
  },
  rootBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rootTitle: {
    fontFamily: NATIVE_FONT_FAMILY.displaySemiBold,
    fontSize: 22,
    lineHeight: 28,
  },
  rootBody: {
    fontFamily: NATIVE_FONT_FAMILY.sansRegular,
    fontSize: 14,
    lineHeight: 20,
  },
  errorBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  errorText: {
    fontFamily: NATIVE_FONT_FAMILY.monoRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  exportStatus: {
    fontFamily: NATIVE_FONT_FAMILY.sansMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  rootActions: {
    gap: 10,
    marginTop: 4,
  },
  rootPrimaryBtn: {
    height: 50,
    borderRadius: RADII.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  rootPrimaryLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
  rootSecondaryBtn: {
    height: 48,
    borderRadius: RADII.button,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  rootSecondaryLabel: {
    fontFamily: NATIVE_FONT_FAMILY.sansSemiBold,
    fontSize: 14,
  },
});
