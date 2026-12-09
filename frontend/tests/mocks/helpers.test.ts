import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS, addDays, clock, daysBetween } from '@/mocks/clock';
import { DB_VERSION, clearPersisted, loadPersisted, nextId, persist, type Db } from '@/mocks/db';
import {
  makeMockSignupToken,
  mockGoogleCredential,
  mockGoogleSub,
  readMockGoogleCredential,
  readMockSignupToken,
} from '@/mocks/google';

afterEach(() => {
  clock.reset();
  vi.unstubAllGlobals();
});

describe('the mock clock', () => {
  it('runs at real time until a test moves it', () => {
    const before = Date.now();
    expect(clock.now().getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(clock.nowIso()).getTime()).toBeLessThan(before + 1000);
  });

  it('moves forward by days and hours, and resets', () => {
    const start = clock.now().getTime();
    clock.advanceDays(2);
    clock.advanceHours(3);
    expect(clock.now().getTime() - start).toBeGreaterThanOrEqual(2 * DAY_MS + 3 * 3_600_000);
    clock.reset();
    expect(clock.now().getTime() - start).toBeLessThan(1000);
  });

  it('adds and measures days between timestamps', () => {
    expect(addDays('2026-11-25T00:00:00.000Z', 7)).toBe('2026-12-02T00:00:00.000Z');
    expect(daysBetween('2026-11-25T00:00:00.000Z', '2026-11-26T12:00:00.000Z')).toBe(1.5);
  });
});

describe('mock Google credentials', () => {
  it('round-trips an account, with a lower-cased email and the domain as the Workspace domain', () => {
    const identity = readMockGoogleCredential(mockGoogleCredential({ email: ' Meera.Iyer@Alumni.IITM.ac.in ', name: ' Meera ' }));
    expect(identity).toEqual({
      sub: mockGoogleSub('meera.iyer@alumni.iitm.ac.in'),
      email: 'meera.iyer@alumni.iitm.ac.in',
      hosted_domain: 'alumni.iitm.ac.in',
      name: 'Meera',
      picture: null,
    });
  });

  it('uses the part before @ when there is no name, and keeps a picture', () => {
    const identity = readMockGoogleCredential(mockGoogleCredential({ email: 'aarav@ds.study.iitm.ac.in', picture: 'https://x/p.png' }));
    expect(identity?.name).toBe('aarav');
    expect(identity?.picture).toBe('https://x/p.png');
  });

  it('caps long names at 80 characters', () => {
    const identity = readMockGoogleCredential(mockGoogleCredential({ email: 'a@b.c', name: 'x'.repeat(200) }));
    expect(identity?.name).toHaveLength(80);
  });

  it('rejects anything that is not a mock credential', () => {
    expect(readMockGoogleCredential('eyJhbGciOi.real.google.jwt')).toBeNull();
    expect(readMockGoogleCredential(42)).toBeNull();
    expect(readMockGoogleCredential('mock-google:%7Bnot-json')).toBeNull();
    expect(readMockGoogleCredential('mock-google:null')).toBeNull();
    expect(readMockGoogleCredential(mockGoogleCredential({ email: 'no-at-sign' }))).toBeNull();
    expect(readMockGoogleCredential(mockGoogleCredential({ email: '@domain.only' }))).toBeNull();
  });
});

describe('mock sign-up tokens', () => {
  const identity = readMockGoogleCredential(mockGoogleCredential({ email: 'new@ds.study.iitm.ac.in', name: 'New' }))!;

  it('carry the identity and role for ten minutes', () => {
    const token = makeMockSignupToken(identity, 'STUDENT');
    expect(readMockSignupToken(token)).toMatchObject({ email: 'new@ds.study.iitm.ac.in', name: 'New', role: 'STUDENT', picture: null });
    clock.advanceHours(1 / 6 + 0.01);
    expect(readMockSignupToken(token)).toBeNull();
  });

  it('keep a picture when the Google account has one', () => {
    const token = makeMockSignupToken({ ...identity, picture: 'https://x/p.png' }, 'MENTOR');
    expect(readMockSignupToken(token)?.picture).toBe('https://x/p.png');
  });

  it('are refused when malformed', () => {
    const encode = (claims: object) => `mock-signup:${encodeURIComponent(JSON.stringify(claims))}`;
    const valid = { sub: 's', email: 'e', name: 'n', role: 'STUDENT', expires_at: Date.now() + 60_000 };
    expect(readMockSignupToken(encode(valid))).not.toBeNull();
    expect(readMockSignupToken(encode({ ...valid, role: 'ADMIN' }))).toBeNull();
    expect(readMockSignupToken(encode({ ...valid, expires_at: 'soon' }))).toBeNull();
    expect(readMockSignupToken(encode({ ...valid, sub: 1 }))).toBeNull();
    expect(readMockSignupToken(encode({ ...valid, email: null }))).toBeNull();
    expect(readMockSignupToken(encode({ ...valid, name: undefined }))).toBeNull();
    expect(readMockSignupToken(mockGoogleCredential({ email: 'a@b.c' }))).toBeNull();
    expect(readMockSignupToken(undefined)).toBeNull();
  });
});

describe('saving the demo database in the browser', () => {
  const db = { version: DB_VERSION, seq: {}, users: [] } as unknown as Db;

  function fakeStorage() {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  }

  it('does nothing without a browser', () => {
    expect(loadPersisted()).toBeNull();
    expect(() => persist(db)).not.toThrow();
    expect(() => clearPersisted()).not.toThrow();
  });

  it('saves, loads and clears a copy', () => {
    vi.stubGlobal('window', { localStorage: fakeStorage() });
    expect(loadPersisted()).toBeNull();
    persist(db);
    expect(loadPersisted()).toEqual(db);
    clearPersisted();
    expect(loadPersisted()).toBeNull();
  });

  it('discards a copy saved by an older build or one that is corrupt', () => {
    const storage = fakeStorage();
    vi.stubGlobal('window', { localStorage: storage });
    persist({ ...db, version: DB_VERSION - 1 });
    expect(loadPersisted()).toBeNull();
    storage.data.set([...storage.data.keys()][0]!, '{corrupt');
    expect(loadPersisted()).toBeNull();
  });

  it('keeps working in memory when storage is full or blocked', () => {
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    vi.stubGlobal('window', { localStorage: blocked });
    expect(() => persist(db)).not.toThrow();
    expect(() => clearPersisted()).not.toThrow();
  });

  it('copes with a browser that refuses access to localStorage', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('SecurityError');
      },
    });
    expect(loadPersisted()).toBeNull();
  });
});

describe('id sequences', () => {
  it('count up per table, like a database sequence', () => {
    const db = { seq: { users: 4 } } as unknown as Db;
    expect(nextId(db, 'users')).toBe(5);
    expect(nextId(db, 'users')).toBe(6);
    expect(nextId(db, 'tags')).toBe(1);
  });
});
