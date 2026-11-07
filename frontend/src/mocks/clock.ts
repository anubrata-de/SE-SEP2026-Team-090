const DAY_MS = 24 * 60 * 60 * 1000;

let offsetMs = 0;

/**
 * The mock layer's notion of "now". Tests move it forward to make scheduled
 * times pass; the app always runs at real time.
 */
export const clock = {
  now(): Date {
    return new Date(Date.now() + offsetMs);
  },
  nowIso(): string {
    return clock.now().toISOString();
  },
  advanceDays(days: number): void {
    offsetMs += days * DAY_MS;
  },
  advanceHours(hours: number): void {
    offsetMs += hours * 60 * 60 * 1000;
  },
  reset(): void {
    offsetMs = 0;
  },
};

export function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * DAY_MS).toISOString();
}

export function daysBetween(fromIso: string, toIso: string): number {
  return (new Date(toIso).getTime() - new Date(fromIso).getTime()) / DAY_MS;
}

export { DAY_MS };
