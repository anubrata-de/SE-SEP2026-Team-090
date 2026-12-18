import { describe, expect, it } from 'vitest';
import {
  ADMIN_EMAIL,
  ADMIN_EMAIL_EXAMPLE,
  MENTOR_EMAIL,
  MENTOR_EMAIL_EXAMPLE,
  STUDENT_EMAIL,
  STUDENT_EMAIL_EXAMPLE,
  isIitmDomain,
} from '@/constants/iitmEmail';
import * as labels from '@/constants/labels';
import { RULES } from '@/constants/rules';
import { BAND_LABEL, BAND_TONE, COUNT_TONE, TONE, TONE_MEANING, deadlineTone, toneEdge, type Tone } from '@/constants/tone';
import { MENTORSHIP_STATUSES, REQUEST_STATUSES, SESSION_STATUSES } from '@/types';

const TONES = Object.keys(TONE_MEANING) as Tone[];

describe('the colour key (DESIGN.md)', () => {
  it('has classes for every tone', () => {
    for (const tone of TONES) {
      expect(TONE[tone]).toEqual({
        dot: expect.stringMatching(/^bg-/),
        edge: expect.stringMatching(/^before:bg-/),
        text: expect.stringMatching(/^text-/),
        soft: expect.stringMatching(/^bg-/),
      });
    }
  });

  it("draws a record card's tone as a bar on its left side", () => {
    const edge = toneEdge('warning');
    expect(edge).toContain('before:w-1');
    expect(edge).toContain('before:left-0');
    expect(edge).toContain('before:bg-warning-mark');
  });

  it('turns a deadline amber within 2 days and red on its last day', () => {
    expect([7, 3, 2, 1, 0, -1].map(deadlineTone)).toEqual(['default', 'default', 'warning', 'destructive', 'destructive', 'destructive']);
  });

  it('makes alert counts red and attention counts amber, both with white text', () => {
    expect(COUNT_TONE.alert).toBe('bg-destructive text-white');
    expect(COUNT_TONE.attention).toBe('bg-warning text-white');
  });

  it('gives every performance band a tone and a word', () => {
    for (const band of ['HIGH', 'STEADY', 'LOW', 'NEW'] as const) {
      expect(TONES).toContain(BAND_TONE[band]);
      expect(BAND_LABEL[band]).not.toBe('');
    }
  });
});

describe('status labels', () => {
  // Status lists come from PRODUCT.md §3 via src/types; every status must be displayable.
  it.each([
    ['request', REQUEST_STATUSES, labels.REQUEST_STATUS],
    ['mentorship', MENTORSHIP_STATUSES, labels.MENTORSHIP_STATUS],
    ['session', SESSION_STATUSES, labels.SESSION_STATUS],
  ] as const)('labels every %s status with a tone from the key', (_, statuses, display) => {
    for (const status of statuses) {
      const entry = (display as Record<string, { label: string; tone: Tone }>)[status];
      expect(entry?.label).toBeTruthy();
      expect(TONES).toContain(entry?.tone);
    }
  });

  it('uses the tones DESIGN.md gives as examples', () => {
    expect(labels.MENTORSHIP_STATUS.ACTIVE.tone).toBe('success');
    expect(labels.REQUEST_STATUS.PENDING.tone).toBe('default');
    expect(labels.MENTORSHIP_STATUS.PAUSED.tone).toBe('warning');
    expect(labels.REQUEST_STATUS.DECLINED.tone).toBe('destructive');
    expect(labels.MENTORSHIP_STATUS.COMPLETED.tone).toBe('neutral');
  });

  it('has display text for every other enum', () => {
    const maps = [
      labels.VERIFICATION_STATUS,
      labels.ACCOUNT_STATUS,
      labels.REPORT_STATUS,
      labels.AVAILABILITY,
      labels.MODE_LABEL,
      labels.MODE_SHORT,
      labels.MODES_OFFERED_LABEL,
      labels.LEVEL_LABEL,
      labels.DECLINE_REASON_LABEL,
      labels.ADMIN_ACTION_LABEL,
      labels.ROLE_LABEL,
      labels.TAG_TYPE_LABEL,
      labels.PROGRESS_FLAG_LABEL,
      labels.TREND_LABEL,
    ];
    for (const map of maps) {
      for (const value of Object.values(map)) {
        expect(typeof value === 'string' ? value : value.label).toBeTruthy();
      }
    }
  });
});

describe('rule values shown in copy (PRODUCT.md D-01 to D-08)', () => {
  it('match the product decisions', () => {
    expect(RULES).toMatchObject({ pendingLimit: 3, expiryDays: 7, defaultCapacity: 2, maxCapacity: 5, questionMin: 50, questionMax: 600 });
  });
});

describe('IITM sign-in rules', () => {
  it('accepts the IITM Google domains and their subdomains', () => {
    expect(isIitmDomain('study.iitm.ac.in')).toBe(true);
    expect(isIitmDomain('ds.study.iitm.ac.in')).toBe(true);
    expect(isIitmDomain('alumni.iitm.ac.in')).toBe(true);
  });

  it('refuses other and lookalike domains', () => {
    expect(isIitmDomain('gmail.com')).toBe(false);
    expect(isIitmDomain('fakestudy.iitm.ac.in')).toBe(false);
    expect(isIitmDomain('study.iitm.ac.in.evil.com')).toBe(false);
    expect(isIitmDomain('')).toBe(false);
    expect(isIitmDomain(null)).toBe(false);
    expect(isIitmDomain(undefined)).toBe(false);
  });

  it('tells the role from the shape of the email', () => {
    expect(STUDENT_EMAIL.test(STUDENT_EMAIL_EXAMPLE)).toBe(true);
    expect(STUDENT_EMAIL.test('22ds1234567@es.study.iitm.ac.in')).toBe(true);
    expect(STUDENT_EMAIL.test('jane@ds.study.iitm.ac.in')).toBe(false);
    expect(MENTOR_EMAIL.test(MENTOR_EMAIL_EXAMPLE)).toBe(true);
    expect(MENTOR_EMAIL.test(STUDENT_EMAIL_EXAMPLE)).toBe(false);
    expect(ADMIN_EMAIL.test(ADMIN_EMAIL_EXAMPLE)).toBe(true);
    expect(ADMIN_EMAIL.test(MENTOR_EMAIL_EXAMPLE)).toBe(false);
  });
});
