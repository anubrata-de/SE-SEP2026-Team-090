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
  /** Left marker bar on a card or row that represents one record (see toneEdge). */
  edge: string;
  /** Text and icons in the tone, on a white or soft background. */
  text: string;
  /** Tinted background for chips and icon wells. */
  soft: string;
}

export const TONE: Record<Tone, ToneClasses> = {
  success: { dot: 'bg-success-mark', edge: 'before:bg-success-mark', text: 'text-success', soft: 'bg-success-soft' },
  default: { dot: 'bg-primary', edge: 'before:bg-primary', text: 'text-primary-hover', soft: 'bg-primary-soft' },
  warning: { dot: 'bg-warning-mark', edge: 'before:bg-warning-mark', text: 'text-warning', soft: 'bg-warning-soft' },
  destructive: { dot: 'bg-destructive', edge: 'before:bg-destructive', text: 'text-destructive-text', soft: 'bg-destructive-soft' },
  neutral: { dot: 'bg-muted-foreground/60', edge: 'before:bg-muted-foreground/60', text: 'text-subtle', soft: 'bg-muted' },
};

/**
 * Classes for a card that stands for one record with this tone: a 4px coloured bar
 * on its left side. A bar rather than a border, so it stays straight on rounded soft-UI cards.
 */
export function toneEdge(tone: Tone): string {
  return `relative before:absolute before:inset-y-6 before:left-0 before:w-1 before:rounded-r-full ${TONE[tone].edge}`;
}

/**
 * The tone of a deadline that needs someone to act: blue while there's time, amber within 2 days,
 * red on the last day, so the most urgent item on a page is the one that stands out.
 */
export function deadlineTone(daysLeft: number): Tone {
  return daysLeft <= 1 ? 'destructive' : daysLeft <= 2 ? 'warning' : 'default';
}

/** Solid count bubbles in the navigation: red for open safety reports, amber for a queue waiting on you. */
export const COUNT_TONE = {
  alert: 'bg-destructive text-white',
  attention: 'bg-warning text-white',
} as const;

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
