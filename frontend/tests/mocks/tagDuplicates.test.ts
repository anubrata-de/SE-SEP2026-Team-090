import { describe, expect, it } from 'vitest';
import { likeness } from '@/mocks/tagDuplicates';
import type { DuplicateSignal } from '@/types';

// The same cases as the backend's tests/tags/test_duplicates.py, so the demo lists the pairs the server would
// list without the text model.
describe('possible duplicate tags', () => {
  it.each<[string, string, DuplicateSignal]>([
    ['APIs', 'API', 'SAME_TERM'],
    ['ML', 'Machine learning', 'SAME_TERM'],
    ['RL', 'Reinforcement learning', 'INITIALS'],
    ['DSA', 'Data structures and algorithms', 'INITIALS'],
    ['Sys design', 'System design', 'SHORTENED'],
    ['Go', 'Golang', 'SHORTENED'],
    ['Front-end', 'Frontend', 'SPELLING'],
    ['Optimisation', 'Optimization', 'SPELLING'],
  ])('lists %s and %s (%s)', (a, b, signal) => {
    const found = likeness(a, b);
    expect(found?.signal).toBe(signal);
    expect(found!.score).toBeGreaterThan(0);
    expect(found!.score).toBeLessThanOrEqual(1);
  });

  it.each([
    ['Python', 'Java'],
    ['C', 'C++'],
    ['C++', 'C#'],
    ['SQL', 'NoSQL'],
    ['Finance', 'Fintech'],
    ['AI', 'AR'],
    ['', 'Go'],
  ])('keeps %s and %s apart', (a, b) => {
    expect(likeness(a, b)).toBeNull();
  });
});
