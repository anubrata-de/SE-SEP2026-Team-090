import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { choose, heading, mentorProfileOf, renderApp, seedUser } from '../../setup/render';

async function open(as: Parameters<typeof renderApp>[1] = 'mentor') {
  const view = await renderApp('/mentor/profile', as);
  await heading('Your mentor profile');
  await screen.findByRole('button', { name: /Save profile/ });
  return view;
}

const tagId = (name: string) => getDb().tags.find((t) => t.name === name)!.id;

describe("the mentor's profile", () => {
  it('says what tags are for, with the matching weights (D-21)', async () => {
    await open();
    expect(screen.getByText(/Tags decide which students find you and how high you're suggested/)).toBeTruthy();
  });

  it('saves what students see', async () => {
    const { user } = await open();
    await choose(user, 'BS graduation year', '2022');
    const role = screen.getByLabelText('Current role');
    await user.clear(role);
    await user.type(role, '  Senior ML engineer ');
    await user.click(screen.getByLabelText('One-off calls'));
    await user.click(screen.getByRole('button', { name: 'Research' }));
    await user.click(screen.getByRole('button', { name: /Save profile/ }));

    expect(await screen.findByText('Profile saved')).toBeTruthy();
    const saved = mentorProfileOf('Meera Iyer');
    expect(saved).toMatchObject({ graduation_year: 2022, current_role: 'Senior ML engineer', modes_offered: 'ONE_OFF' });
    expect(saved.tag_ids).toContain(tagId('Research'));
  });

  it('checks the role, organisation and description before saving', async () => {
    const { user } = await open();
    await user.clear(screen.getByLabelText('Current role'));
    await user.clear(screen.getByLabelText('Organisation or university'));
    const help = screen.getByLabelText(/How you can help/);
    await user.clear(help);
    await user.type(help, 'Too short');
    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    expect(screen.getByText('Tell students what you do now.')).toBeTruthy();
    expect(screen.getByText('Add your organisation or university.')).toBeTruthy();
    expect(screen.getByText('Write at least 20 characters.')).toBeTruthy();
    expect(mentorProfileOf('Meera Iyer').current_role).toBe('Machine learning engineer');
  });

  it('shows an error from the API under the form', async () => {
    const { user } = await open();
    const github = screen.getByRole('textbox', { name: /GitHub/ });
    await user.clear(github);
    await user.type(github, 'https://gitlab.com/meera');
    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    expect(await screen.findByText("That isn't a GitHub profile link.")).toBeTruthy();
  });

  it('falls back to a general message for an unexpected error', async () => {
    vi.spyOn(mockApi, 'updateMentorProfile').mockRejectedValue(new Error('boom'));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    expect(await screen.findByText('Could not save.')).toBeTruthy();
  });

  it('adds a career step through the editor', async () => {
    const { user } = await open();
    const before = mentorProfileOf('Meera Iyer').career.length;
    await user.click(screen.getByRole('button', { name: /Add a step/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a step' });
    await user.type(within(dialog).getByLabelText('Role'), 'Mentor');
    await user.type(within(dialog).getByLabelText('Organisation'), 'Community');
    await user.click(within(dialog).getByRole('button', { name: 'Add step' }));
    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    await screen.findByText('Profile saved');
    expect(mentorProfileOf('Meera Iyer').career).toHaveLength(before + 1);
  });

  it('tells an unverified mentor when students can find them', async () => {
    await open({ email: seedUser('Kabir Shah').email });
    expect(screen.getByText('Students can find you once an admin verifies your account.')).toBeTruthy();
    expect(screen.getByText(/waiting for admin verification/)).toBeTruthy();
  });
});
