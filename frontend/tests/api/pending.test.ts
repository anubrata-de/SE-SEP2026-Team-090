import { describe, expect, it } from 'vitest';
import type { Api } from '@/api/contract';
import { withPendingEndpoints } from '@/api/pending';

const real = {
  getMe: async () => ({ id: 1 }),
  listMentorships: async () => [{ id: 9 }],
  proposeSession: async () => ({ id: 4 }),
  listReports: async () => [{ id: 7 }],
} as unknown as Api;

describe('calls the backend has not built yet', () => {
  const api = withPendingEndpoints(real);

  it('keeps the built calls', async () => {
    expect(await api.getMe()).toEqual({ id: 1 });
    expect(await api.listMentorships()).toEqual([{ id: 9 }]);
    expect(await api.listReports()).toEqual([{ id: 7 }]);
    expect(await api.proposeSession(1, { scheduled_at: '', duration_min: 45, agenda: '' })).toEqual({ id: 4 });
  });

  it('refuses the others with NOT_AVAILABLE', async () => {
    await expect(api.getFunnel()).rejects.toMatchObject({ status: 501, code: 'NOT_AVAILABLE' });
  });
});
