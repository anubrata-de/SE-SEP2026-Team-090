import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getDb } from '@/mocks/core';
import { heading, renderApp, seedUser } from '../../setup/render';

const OPEN = ['ACTIVE', 'PAUSED', 'SUSPENDED'];

async function open(as: Parameters<typeof renderApp>[1]) {
  const view = await renderApp('/mentorships', as);
  await heading('Mentorships');
  await screen.findByRole('tab', { name: /^Current/ });
  return view;
}

describe('the mentorships list', () => {
  it('splits a mentor’s mentorships into current and past', async () => {
    const meera = seedUser('Meera Iyer').id;
    const mine = getDb().mentorships.filter((m) => m.mentor_id === meera);
    const current = mine.filter((m) => OPEN.includes(m.status)).length;
    const { user } = await open('mentor');
    expect(screen.getByText('Active and paused mentorships count towards your capacity.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: `Current · ${current}` })).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: `Past · ${mine.length - current}` }));
    const rows = within(screen.getByRole('tabpanel')).getAllByRole('link');
    expect(rows).toHaveLength(mine.length - current);
    expect(rows[0]!.getAttribute('href')).toMatch(/^\/mentorships\/\d+$/);
  });

  it('reminds a student of the ongoing limit, and has no past mentorships yet', async () => {
    const { user } = await open('student');
    expect(screen.getByText(/up to 2 ongoing mentorships\. One-off calls don't count/)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Current · 2' })).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Past · 0' }));
    expect(screen.getByText('No past mentorships')).toBeTruthy();
    expect(within(screen.getByRole('tabpanel')).queryByRole('link')).toBeNull();
  });

  it('points a student with none to the mentor list', async () => {
    const aarav = seedUser('Aarav Sen').id;
    getDb().mentorships = getDb().mentorships.filter((m) => m.student_id !== aarav);
    await open('student');
    expect(screen.getByText('No current mentorships')).toBeTruthy();
    expect(screen.getByText('When a mentor accepts your request, the mentorship starts here.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Find a mentor' }).getAttribute('href')).toBe('/mentors');
  });
});
