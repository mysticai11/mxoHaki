import React from 'react';

export interface WidgetErrorBoundaryProps {
  readonly label: string;
  readonly fallbackHint?: string;
  readonly compact?: boolean;
  readonly children: React.ReactNode;
}

interface WidgetErrorBoundaryState {
  readonly hasError: boolean;
}

/**
 * Granular Fault-Isolation Error Boundary for rich visual subsystems
 * (KineticEquipmentRig, AnatomyFigureMotion, PosterStudioSheet, Stats Charts).
 * Ensures a visual glitch can never interrupt an active workout or lose logged sets.
 */
export class WidgetErrorBoundary extends React.Component<
  WidgetErrorBoundaryProps,
  WidgetErrorBoundaryState
> {
  public state: WidgetErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): WidgetErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: unknown): void {
    console.warn(`[HAKI WidgetErrorBoundary:${this.props.label}]`, error);
  }

  private readonly handleRetry = () => {
    this.setState({ hasError: false });
  };

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="status"
          className={`rounded-[16px] border text-center ${
            this.props.compact ? 'px-3.5 py-3 space-y-1.5' : 'px-4 py-5 space-y-2.5'
          }`}
          style={{
            borderColor: 'rgba(128,128,128,0.22)',
            backgroundColor: 'rgba(128,128,128,0.06)',
          }}
        >
          <p className="text-[13px] font-medium leading-snug">
            {this.props.label} paused temporarily.
          </p>
          {this.props.fallbackHint && (
            <p className="text-[11.5px] opacity-75 leading-relaxed">
              {this.props.fallbackHint}
            </p>
          )}
          <button
            type="button"
            onClick={this.handleRetry}
            className="h-[34px] px-3.5 rounded-full border text-[12px] font-semibold cursor-pointer"
            style={{ borderColor: 'rgba(128,128,128,0.32)' }}
          >
            Reload View
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
