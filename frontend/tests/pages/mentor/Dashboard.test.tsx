import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { heading, mentorProfileOf, renderApp, seedUser } from '../../setup/render';

const meera = () => seedUser('Meera Iyer').id;

async function open() {
  const view = await renderApp('/mentor', 'mentor');
  await heading(/^Good (morning|afternoon|evening), Meera$/);
  await screen.findByText('Machine learning engineer, Health-tech company');
  return view;
}

/** A stat tile, found by its label. The label sits in the tile's top row; the tone label is in the row below. */
const stat = (label: string) => screen.getByText(label).parentElement!.parentElement!;

describe('mentor dashboard', () => {
  it('links to the inbox with the number waiting', async () => {
    await open();
    expect(screen.getByRole('link', { name: /Review requests \(2\)/ }).getAttribute('href')).toBe('/mentor/requests');
  });

  it('summarises places, replies, sessions and rating', async () => {
    await open();
    await waitFor(() => expect(within(stat('Places used')).getByText('Room for more')).toBeTruthy());
    expect(screen.getByRole('progressbar', { name: 'Places used' })).toBeTruthy();
    // Ishaan's request expires within two days.
    expect(within(stat('Waiting for your reply')).getByText('Expiring soon')).toBeTruthy();
    expect(within(stat('Waiting for your reply')).getByText(/^next in \dd$/)).toBeTruthy();
    await waitFor(() => expect(within(stat('Sessions to confirm')).getByText('Needs you')).toBeTruthy());
    await waitFor(() => expect(within(stat('Average rating')).getByText('Top rated')).toBeTruthy());
    expect(screen.getByText('from 7')).toBeTruthy();
  });

  it('marks a full mentor, and one who is not accepting', async () => {
    mentorProfileOf('Meera Iyer').capacity = 1;
    const { unmount } = await open();
    await waitFor(() => expect(within(stat('Places used')).getByText('Full')).toBeTruthy());
    unmount();
    mentorProfileOf('Meera Iyer').accepting_requests = false;
    await open();
    expect(await screen.findByText('Not accepting')).toBeTruthy();
    expect(within(stat('Places used')).queryByText('Full')).toBeNull();
  });

  it('is calm when no request is close to expiring', async () => {
    for (const r of getDb().requests.filter((x) => x.status === 'PENDING' && x.mentor_id === meera())) {
      r.expires_at = new Date(Date.now() + 5 * 86_400_000).toISOString();
    }
    await open();
    await waitFor(() => expect(within(stat('Waiting for your reply')).getByText('Waiting')).toBeTruthy());
    expect(screen.getAllByText('5 days left to reply')).toHaveLength(2);
  });

  it('says when the mentor is all caught up', async () => {
    getDb().requests = getDb().requests.filter((r) => !(r.status === 'PENDING' && r.mentor_id === meera()));
    await open();
    await waitFor(() => expect(within(stat('Waiting for your reply')).getByText('All caught up')).toBeTruthy());
    expect(screen.getByText(/^You're all caught up\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Review requests$/ })).toBeTruthy();
  });

  it.each([
    [4.0, 'Good'],
    [3.0, 'Below 3.5'],
  ])('rates an average of %s as "%s"', async (average, label) => {
    vi.spyOn(mockApi, 'getFeedbackSummary').mockResolvedValue({ average, count: 5, min_count: 3 });
    await open();
    await waitFor(() => expect(within(stat('Average rating')).getByText(label)).toBeTruthy());
  });

  it('holds the average back until there are enough ratings (D-07)', async () => {
    vi.spyOn(mockApi, 'getFeedbackSummary').mockResolvedValue({ average: null, count: 1, min_count: 3 });
    await open();
    await waitFor(() => expect(within(stat('Average rating')).getByText('After 3 ratings')).toBeTruthy());
    expect(within(stat('Average rating')).getByText('1 so far')).toBeTruthy();
    expect(within(stat('Average rating')).getByText('–')).toBeTruthy();
  });

  it('asks a mentor with no pathways to update their profile', async () => {
    mentorProfileOf('Meera Iyer').tag_ids = [];
    await open();
    expect(screen.getByText(/Add your pathways and expertise so students can find you\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Update your profile' }).getAttribute('href')).toBe('/mentor/profile');
  });

  it('shows empty states with no mentorships or sessions', async () => {
    getDb().mentorships = getDb().mentorships.filter((m) => m.mentor_id !== meera());
    await open();
    expect(await screen.findByText('When you accept a request, the mentorship starts here.')).toBeTruthy();
    expect(await screen.findByText(/^Nothing booked\./)).toBeTruthy();
  });
});
