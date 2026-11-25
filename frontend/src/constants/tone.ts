import type { PerformanceBand } from '@/types';

/**
 * The app's colour key (DESIGN.md "Colour key"). Every status, stat and
 * calendar marker picks one of these, so a colour means the same thing on
 * every page. Colour is never the only signal: the text label always says it too.
 */
export type Tone = 'success' | 'default' | 'warning' | 'destructive' | 'neutral';

export const TONE_MEANING: Record<Tone, string> = {
  success: 'Working: agreed, active, verified, on track',
  default: 'Waiting for a reply: pending request, proposed session',
  warning: 'On hold or needs attention: paused, full, expiring, awaiting verification',
  destructive: 'Refused or failed: declined, rejected, missed, suspended',
  neutral: 'Finished or no longer relevant: completed, ended, withdrawn, cancelled',
};

interface ToneClasses {
  /** Small solid marker: status dots, calendar markers. */
  dot: string;
  /** Left edge on a card or row that represents one record. */
  edge: string;
  /** Text and icons in the tone, on a white or soft background. */
  text: string;
  /** Tinted background for chips and icon wells. */
  soft: string;
}

export const TONE: Record<Tone, ToneClasses> = {
  success: { dot: 'bg-success-mark', edge: 'border-l-success-mark', text: 'text-success', soft: 'bg-success-soft' },
  default: { dot: 'bg-primary', edge: 'border-l-primary', text: 'text-primary-hover', soft: 'bg-primary-soft' },
  warning: { dot: 'bg-warning-mark', edge: 'border-l-warning-mark', text: 'text-warning', soft: 'bg-warning-soft' },
  destructive: { dot: 'bg-destructive', edge: 'border-l-destructive', text: 'text-destructive-text', soft: 'bg-destructive-soft' },
  neutral: { dot: 'bg-muted-foreground/60', edge: 'border-l-input', text: 'text-subtle', soft: 'bg-muted' },
};

/** Classes for a card that stands for one record with this tone: a 4px coloured left edge. */
export function toneEdge(tone: Tone): string {
  return `border-l-4 ${TONE[tone].edge}`;
}

/** Bands on the admin performance table. */
export const BAND_TONE: Record<PerformanceBand, Tone> = {
  HIGH: 'success',
  STEADY: 'default',
  LOW: 'destructive',
  NEW: 'neutral',
};

export const BAND_LABEL: Record<PerformanceBand, string> = {
  HIGH: 'High',
  STEADY: 'Steady',
  LOW: 'Needs support',
  NEW: 'Not enough data',
};
