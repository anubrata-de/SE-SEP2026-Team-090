import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { heading, renderApp, seedUser } from '../../setup/render';

// The seed gives Aarav one request in every status (see src/mocks/seed.ts).

// Kept before any test replaces it.
const realListRequests = mockApi.listRequests;

async function open() {
  const view = await renderApp('/student/requests', 'student');
  await heading('My requests');
  await screen.findByRole('tab', { name: /^All/ });
  return view;
}

/** The card for the request to this mentor. */
const card = (mentor: string) => screen.getByRole('link', { name: mentor }).closest('li') as HTMLElement;

describe('My requests', () => {
  it('counts requests per status in the tabs', async () => {
    await open();
    expect(screen.getByText(/up to 3 pending requests at a time \(2 now\)/)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'All · 8' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Pending · 2' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Accepted · 2' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Declined · 1' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Closed · 3' })).toBeTruthy();
  });

  it('shows only the chosen status', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Pending · 2' }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getAllByRole('listitem')).toHaveLength(2);
    expect(within(panel).getByRole('link', { name: 'Kavya Nair' })).toBeTruthy();
  });

  it('says when a status has no requests', async () => {
    getDb().requests = getDb().requests.filter((r) => r.status !== 'DECLINED');
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Declined · 0' }));
    expect(screen.getByText('No declined requests')).toBeTruthy();
  });

  it('explains each outcome', async () => {
    await open();
    expect(within(card('Rohan Das')).getByText(/^Expires .*, in \d+ days$/)).toBeTruthy();
    expect(within(card('Meera Iyer')).getByRole('link', { name: 'Open mentorship' })).toBeTruthy();
    const declined = card('Arjun Menon');
    expect(within(declined).getByText(/Reason: outside my experience\./)).toBeTruthy();
    expect(within(declined).getByText(/Arjun suggested/)).toBeTruthy();
    expect(within(card('Priya Sharma')).getByText(/No reply within 7 days/)).toBeTruthy();
    expect(within(card('Priya Sharma')).getByRole('link', { name: 'Find another mentor' })).toBeTruthy();
    expect(within(card('Nikhil Joshi')).getByText(/You withdrew this on/)).toBeTruthy();
    expect(within(card('Farhan Ali')).getByText(/no longer active/)).toBeTruthy();
  });

  it('shows a decline note, a cooldown date, and a missing reason', async () => {
    const declined = getDb().requests.find((r) => r.status === 'DECLINED' && r.student_id === seedUser('Aarav Sen').id)!;
    declined.decline_note = 'Try someone in research.';
    declined.referred_mentor_id = null;
    await open();
    const declinedCard = card('Arjun Menon');
    expect(within(declinedCard).getByText(/“Try someone in research.”/)).toBeTruthy();
    expect(within(declinedCard).getByText(/You can ask Arjun again from/)).toBeTruthy();
    expect(within(declinedCard).queryByText(/suggested/)).toBeNull();
  });

  it('copes with outcomes that have no date or reason', async () => {
    const aarav = seedUser('Aarav Sen').id;
    for (const r of getDb().requests.filter((x) => x.student_id === aarav)) {
      if (r.status !== 'PENDING') r.decided_at = null;
      if (r.status === 'DECLINED') r.decline_reason = null;
    }
    // An accepted request whose mentorship isn't linked: no button to open it.
    vi.spyOn(mockApi, 'listRequests').mockImplementation(async (params) =>
      (await realListRequests(params)).map((r) => (r.status === 'ACCEPTED' ? { ...r, mentorship_id: null } : r)),
    );
    await open();
    expect(within(card('Arjun Menon')).getByText(/Reason: not given\./)).toBeTruthy();
    // The status badge and the outcome line both read just "Accepted": no date after it.
    expect(within(card('Meera Iyer')).getAllByText(/^Accepted\s*$/)).toHaveLength(2);
    expect(within(card('Meera Iyer')).queryByRole('link', { name: 'Open mentorship' })).toBeNull();
  });

  it('shows the question and what was tried', async () => {
    const { user } = await open();
    const rohan = card('Rohan Das');
    await user.click(within(rohan).getByText('Your request'));
    expect(within(rohan).getByText('Question:')).toBeTruthy();
    expect(within(rohan).getByText('Already tried:')).toBeTruthy();
  });

  it('withdraws a pending request after asking', async () => {
    const { user } = await open();
    await user.click(within(card('Rohan Das')).getByRole('button', { name: 'Withdraw' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Withdraw your request to Rohan?')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw request' }));
    expect(await screen.findByText('Request withdrawn')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Pending · 1' })).toBeTruthy());
  });

  it('keeps the request when the student changes their mind', async () => {
    const { user } = await open();
    await user.click(within(card('Rohan Das')).getByRole('button', { name: 'Withdraw' }));
    await user.click(await screen.findByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('tab', { name: 'Pending · 2' })).toBeTruthy();
  });
});
