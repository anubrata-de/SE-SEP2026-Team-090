import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { heading, renderApp, seedUser, signIn } from '../../setup/render';

/**
 * A stat tile, found by its label. The tiles come before the panel of the same name, and the label
 * sits in the tile's top row, with the tone label in the row below.
 */
const statLabel = (label: string) => screen.getAllByText(label)[0]!.parentElement!.parentElement!;
const aarav = () => seedUser('Aarav Sen').id;

async function open() {
  const view = await renderApp('/student', 'student');
  await heading(/^Good (morning|afternoon|evening), Aarav$/);
  await screen.findAllByText(/Expires in/);
  return view;
}

describe('student dashboard', () => {
  it('greets the student with what they are looking at', async () => {
    await open();
    expect(screen.getByText(/^Looking at: /)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Find a mentor/ }).getAttribute('href')).toBe('/mentors');
  });

  it('suggests as many mentors as the student can still ask, coloured by tier and named in words', async () => {
    await open();
    const panel = await screen.findByRole('region', { name: 'Suggested mentors' });
    // Aarav has 2 of 3 pending requests: room for one more, so one suggestion.
    const rows = await within(panel).findAllByRole('link', { name: /, (strong match|related field)$/ });
    expect(rows).toHaveLength(1);
    expect(within(rows[0]!).getByText(/^(Strong match|Related field)$/)).toBeTruthy();
  });

  it('shows no suggestions once every request place is taken', async () => {
    const db = getDb();
    const student = aarav();
    const free = db.users.find((u) => u.name === 'Sana Kapoor')!;
    const pending = db.requests.find((r) => r.student_id === student && r.status === 'PENDING')!;
    db.requests.push({ ...pending, id: 9_999, mentor_id: free.id });
    await open();
    const panel = await screen.findByRole('region', { name: 'Suggested mentors' });
    expect(await within(panel).findByText(/You have 3 pending requests, the most at a time/)).toBeTruthy();
    expect(within(panel).queryAllByRole('link', { name: /, (strong match|related field)$/ })).toHaveLength(0);
  });

  it('counts pending requests and mentorships against the limits', async () => {
    await open();
    await waitFor(() => expect(within(statLabel('Pending requests')).getByText('Waiting for replies')).toBeTruthy());
    expect(within(statLabel('Ongoing mentorships')).getByText(/^\d+ open in total$/)).toBeTruthy();
  });

  it('marks the limits once they are reached', async () => {
    await signIn('student');
    await mockApi.createRequest({
      mentor_id: seedUser('Sana Kapoor').id,
      decision_tag_id: getDb().tags.find((t) => t.name === 'Job')!.id,
      already_tried: 'Read about both options online.',
      question: 'Should I take a data analyst job now, or apply for a master’s in data science straight away?',
      mode: 'ONE_OFF',
    });
    getDb().mentorships.find((m) => m.student_id === aarav() && m.mode === 'ONE_OFF')!.mode = 'ONGOING';
    await open();
    await waitFor(() => expect(within(statLabel('Pending requests')).getByText('Limit reached')).toBeTruthy());
    expect(within(statLabel('Ongoing mentorships')).getByText('At the limit')).toBeTruthy();
  });

  it('flags a session proposal waiting for the student', async () => {
    const proposal = getDb().sessions.find((s) => s.status === 'PROPOSED')!;
    proposal.proposed_by = seedUser('Meera Iyer').id;
    await open();
    expect(await screen.findByText('1 for you to confirm')).toBeTruthy();
    expect(screen.getByRole('link', { name: /waiting for you to confirm$/ })).toBeTruthy();
  });

  it('marks booked sessions in the week ahead', async () => {
    getDb().sessions = getDb().sessions.filter((s) => s.status !== 'PROPOSED');
    const next = getDb().sessions.find((s) => s.status === 'SCHEDULED')!;
    next.scheduled_at = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await open();
    expect(await screen.findByText('Booked')).toBeTruthy();
  });

  it('withdraws a pending request from its card', async () => {
    const { user } = await open();
    // The expiry line and the Withdraw button share a row in the list.
    const row = screen.getByText(/if Rohan doesn't reply/).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText('Withdraw your request to Rohan?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    expect(await screen.findByText('Request to Rohan Das withdrawn')).toBeTruthy();
  });

  it('says a request expires within a day near the end', async () => {
    getDb().requests.find((r) => r.status === 'PENDING' && r.student_id === aarav())!.expires_at = new Date(
      Date.now() + 6 * 3_600_000,
    ).toISOString();
    await renderApp('/student', 'student');
    expect(await screen.findByText(/Expires within a day/)).toBeTruthy();
  });

  it('shows empty states for a new student', async () => {
    const id = aarav();
    const db = getDb();
    db.requests = db.requests.filter((r) => r.student_id !== id);
    db.mentorships = db.mentorships.filter((m) => m.student_id !== id);
    db.student_profiles.find((p) => p.user_id === id)!.tag_ids = [];
    await renderApp('/student', 'student');
    expect(await screen.findByText(/^No pending requests\./)).toBeTruthy();
    expect(await screen.findByText(/^Nothing booked\. Propose a time/)).toBeTruthy();
    expect(screen.getByText('When a mentor accepts a request, the mentorship shows up here.')).toBeTruthy();
    expect(screen.getByText('Tell us what you are deciding to get mentor suggestions.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Complete your profile' }).getAttribute('href')).toBe('/student/profile');
  });
});
