import { describe, expect, it } from 'vitest';
import { HEALTH, HEALTH_LABEL, higherIsBetter, lowerIsBetter, percent } from '@/utils/health';

describe('health bands on the admin insights page', () => {
  it('rates "higher is better" numbers, with the thresholds counting as the better band', () => {
    const { rating } = HEALTH;
    expect(higherIsBetter(4.8, rating)).toBe('success');
    expect(higherIsBetter(rating.good, rating)).toBe('success');
    expect(higherIsBetter(4.0, rating)).toBe('warning');
    expect(higherIsBetter(rating.low, rating)).toBe('warning');
    expect(higherIsBetter(3.0, rating)).toBe('destructive');
  });

  it('rates "lower is better" numbers, such as days to reply', () => {
    const { replyDays } = HEALTH;
    expect(lowerIsBetter(1, replyDays)).toBe('success');
    expect(lowerIsBetter(replyDays.good, replyDays)).toBe('success');
    expect(lowerIsBetter(3, replyDays)).toBe('warning');
    expect(lowerIsBetter(replyDays.low, replyDays)).toBe('warning');
    expect(lowerIsBetter(6, replyDays)).toBe('destructive');
  });

  it('puts a word next to each judged colour, so colour is never the only signal', () => {
    expect(HEALTH_LABEL.success).toBe('On track');
    expect(HEALTH_LABEL.warning).toBe('Watch');
    expect(HEALTH_LABEL.destructive).toBe('Needs attention');
  });

  it('shows shares as whole percentages', () => {
    expect(percent(0.49)).toBe('49%');
    expect(percent(0.875)).toBe('88%');
    expect(percent(1)).toBe('100%');
  });
});
