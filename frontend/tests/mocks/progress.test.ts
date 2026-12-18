import { describe, expect, it } from 'vitest';
import cases from '../fixtures/progress-cases.json';
import { assess, baseline, bayesianAverage, combine, cusum, ewma, gapChance, sessionRate, trend, weeklyActivity, wilsonCentre, wilsonLowerBound, type Evidence, type Platform } from '@/mocks/progress';

// The same cases backend/tests/insights/test_progress.py checks, so the mock and the API agree.
describe('the Progress Index matches the backend', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const found = assess(c.evidence as Evidence, c.platform as Platform);
    expect({ index: found.index, band: found.band, trend: found.trend, flags: found.flags, reasons: found.reasons }).toEqual(c.expected);
  });
});

// The hand-worked numbers in PROGRESS-TRACKING.md.
describe('the Progress Index formulas', () => {
  it('trusts more sessions more (Wilson lower bound)', () => {
    const bounds = [[1, 2], [2, 2], [3, 4], [9, 10], [15, 20], [18, 20]].map(([k, n]) => Number(wilsonLowerBound(k!, n!)!.toFixed(2)));
    expect(bounds).toEqual([0.12, 0.42, 0.36, 0.65, 0.57, 0.74]);
    expect(wilsonLowerBound(0, 0)).toBeNull();
  });

  it('pulls short records towards a half (Wilson centre)', () => {
    expect([[1, 2], [2, 2], [3, 3], [9, 10], [18, 20]].map(([k, n]) => Number(wilsonCentre(k!, n!)!.toFixed(2)))).toEqual([0.5, 0.71, 0.76, 0.81, 0.85]);
    expect(wilsonCentre(0, 0)).toBeNull();
  });

  it('starts ratings from the platform mean (Bayesian average)', () => {
    expect([[5], Array(20).fill(4.6), [3, 3], Array(12).fill(3.2)].map((r) => Number(bayesianAverage(r, 4.2).toFixed(2)))).toEqual([4.4, 4.55, 3.72, 3.4]);
  });

  it('follows the EWMA and CUSUM worked example', () => {
    const weeks = [5, 4, 6, 5, 5, 4, 6, 5, 2, 5, 3, 2, 2, 1];
    expect(ewma(weeks).slice(7).map((v) => Number(v.toFixed(2)))).toEqual([5.08, 4.15, 4.41, 3.99, 3.39, 2.97, 2.38]);
    const { mean, sd } = baseline(weeks);
    const { sums, limit } = cusum(weeks.slice(8), mean, sd);
    expect(sums.map((v) => Number(v.toFixed(2)))).toEqual([2.62, 2.24, 3.87, 6.49, 9.11, 12.73]);
    expect(Number(limit.toFixed(2))).toBe(3.02);
  });

  it('caps messages in weekly activity and compares the trend with four weeks ago', () => {
    expect(weeklyActivity(1, 50, 1)).toBe(15);
    expect([trend([1, 1, 1, 1]), trend([4, 9, 9, 9, 4.7]), trend([4, 9, 9, 9, 3.3]), trend([0, 0, 0, 0, 1])]).toEqual([null, 'UP', 'DOWN', 'UP']);
  });

  it('flags a gap by the student’s own rhythm (Poisson)', () => {
    const rate = sessionRate(6, 84);
    expect(gapChance(rate, 42)).toBeLessThan(0.05);
    expect(gapChance(rate, 41)).toBeGreaterThanOrEqual(0.05);
  });

  it('combines the worked example, and rounds halves up', () => {
    // 100 × (0.36·0.65 + 0.27·0.86 + 0.27·0.59 + 0.10·0.50) = 67.55
    expect(combine({ attendance: 0.65, rating: 0.86, engagement: 0.59, initiative: 0.5 })).toBe(68);
    expect(combine({ attendance: 0.505, rating: null, engagement: null, initiative: null })).toBe(51);
    expect(combine({ attendance: null, rating: null, engagement: null, initiative: null })).toBeNull();
  });
});
