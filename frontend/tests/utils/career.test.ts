import { describe, expect, it } from 'vitest';
import type { CareerEntry } from '@/types';
import { sortCareer } from '@/utils/career';
import { cn } from '@/utils/cn';

const step = (title: string, start_year: number, end_year: number | null): CareerEntry =>
  ({ kind: 'WORK', title, organisation: 'Org', start_year, end_year, summary: '' }) as CareerEntry;

describe('career paths read newest first', () => {
  it('puts current steps first, then by end year, then by start year', () => {
    const sorted = sortCareer([
      step('BS degree', 2020, 2024),
      step('Internship', 2023, 2023),
      step('MS', 2025, null),
      step('Analyst', 2024, 2025),
      step('Part-time job', 2022, 2023),
    ]);
    expect(sorted.map((e) => e.title)).toEqual(['MS', 'Analyst', 'BS degree', 'Internship', 'Part-time job']);
  });

  it('leaves the input untouched', () => {
    const entries = [step('Old', 2018, 2019), step('New', 2024, null)];
    sortCareer(entries);
    expect(entries.map((e) => e.title)).toEqual(['Old', 'New']);
  });
});

describe('cn() merges Tailwind classes', () => {
  it('drops falsy values and lets the later utility win', () => {
    expect(cn('px-4 py-2', false && 'hidden', undefined, 'px-6')).toBe('py-2 px-6');
  });

  it('treats the soft-UI shadows as shadows, so a later shadow replaces them', () => {
    expect(cn('shadow-neu-xs', 'shadow-none')).toBe('shadow-none');
    expect(cn('shadow-neu-sm', 'shadow-neu-inset-xs')).toBe('shadow-neu-inset-xs');
    expect(cn('shadow-md', 'shadow-neu-lg')).toBe('shadow-neu-lg');
  });

  it('keeps shadows and focus rings, which are separate utilities', () => {
    expect(cn('shadow-neu-sm', 'ring-2')).toBe('shadow-neu-sm ring-2');
  });
});
