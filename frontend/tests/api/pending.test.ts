import { describe, expect, it } from 'vitest';
import type { Api } from '@/api/contract';
import { withPendingEndpoints } from '@/api/pending';

const real = { getMe: async () => ({ id: 1 }), listMentorships: async () => [{ id: 9 }] } as unknown as Api;

describe('calls the backend has not built yet', () => {
  const api = withPendingEndpoints(real);

  it('keeps the built calls', async () => {
    expect(await api.getMe()).toEqual({ id: 1 });
  });

  it('answers dashboard reads with empty results', async () => {
    expect(await api.listMentorships()).toEqual([]);
    expect(await api.listMessages(1)).toEqual([]);
    expect(await api.listSessions(1)).toEqual([]);
    expect(await api.listReports()).toEqual([]);
    expect(await api.getFeedbackSummary()).toEqual({ count: 0, average: null, min_count: 3 });
  });

  it('refuses everything else with NOT_AVAILABLE', async () => {
    await expect(api.proposeSession(1, { scheduled_at: '', duration_min: 45, agenda: '' })).rejects.toMatchObject({
      status: 501,
      code: 'NOT_AVAILABLE',
    });
  });
});
