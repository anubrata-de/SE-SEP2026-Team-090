import { afterEach, describe, expect, it, vi } from 'vitest';

// src/api/index.ts picks the client once, when it loads, so each case loads it fresh.
async function load(env: Record<string, string | boolean>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) {
    // DEV and PROD are booleans; every VITE_ value is a string.
    if (typeof value === 'boolean') vi.stubEnv(key as 'DEV' | 'PROD', value);
    else vi.stubEnv(key, value);
  }
  const [index, mocks, http] = await Promise.all([import('@/api'), import('@/mocks'), import('@/api/http')]);
  return { ...index, mockApi: mocks.mockApi, httpApi: http.httpApi };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('choosing the data source', () => {
  it('uses the in-browser mock when VITE_USE_MOCKS is "true"', async () => {
    const { api, USE_MOCKS, DEV_SIGN_IN, mockApi, getMe } = await load({ VITE_USE_MOCKS: 'true' });
    expect(USE_MOCKS).toBe(true);
    expect(DEV_SIGN_IN).toBe(false);
    expect(api).toBe(mockApi);
    // The named exports are the same functions, so screens can import either.
    expect(getMe).toBe(mockApi.getMe);
  });

  it('uses the real backend otherwise, with the unbuilt calls answered locally', async () => {
    const { api, USE_MOCKS, httpApi } = await load({ VITE_USE_MOCKS: 'false' });
    expect(USE_MOCKS).toBe(false);
    expect(api.getMe).toBe(httpApi.getMe);
    expect(api.getMentorship).not.toBe(httpApi.getMentorship);
    await expect(api.getMentorship(1)).rejects.toMatchObject({ code: 'NOT_AVAILABLE' });
  });

  it('treats anything but exactly "true" as the real backend', async () => {
    expect((await load({ VITE_USE_MOCKS: 'TRUE' })).USE_MOCKS).toBe(false);
  });
});

describe('development sign-in (DEV_SIGN_IN)', () => {
  it('is on against the real backend in development when asked for', async () => {
    const { DEV_SIGN_IN } = await load({ VITE_USE_MOCKS: 'false', DEV: true, VITE_DEV_SIGN_IN: 'true' });
    expect(DEV_SIGN_IN).toBe(true);
  });

  it('is never on in a production build', async () => {
    const { DEV_SIGN_IN } = await load({ VITE_USE_MOCKS: 'false', DEV: false, VITE_DEV_SIGN_IN: 'true' });
    expect(DEV_SIGN_IN).toBe(false);
  });

  it('is off in mock mode, which has its own account chooser', async () => {
    const { DEV_SIGN_IN } = await load({ VITE_USE_MOCKS: 'true', DEV: true, VITE_DEV_SIGN_IN: 'true' });
    expect(DEV_SIGN_IN).toBe(false);
  });
});
