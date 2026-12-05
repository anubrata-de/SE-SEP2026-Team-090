import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi } from '@/mocks';
import { router } from '@/routes';
import { choose, heading, mentorProfileOf, renderApp, signIn } from '../../setup/render';

const search = () => new URLSearchParams(router.state.location.search);
const allMentors = () => screen.getByRole('region', { name: /All mentors|Results/ });

async function open() {
  const view = await renderApp('/mentors', 'student');
  await heading('Find a mentor');
  await screen.findByText(/24 matches/);
  return view;
}

describe('Find a mentor', () => {
  it('suggests mentors with the reasons, and lists every mentor nine to a page', async () => {
    await open();
    const suggested = screen.getByRole('region', { name: 'Suggested for you' });
    expect(within(suggested).getAllByText(/Why we suggested/).length).toBeGreaterThan(0);
    expect(within(allMentors()).getAllByRole('link', { name: /^View profile of/ })).toHaveLength(9);
  });

  it('pages through the results', async () => {
    const { user } = await open();
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Page 3' }));
    await waitFor(() => expect(search().get('page')).toBe('3'));
    expect(screen.getByRole('button', { name: 'Page 3' }).getAttribute('aria-current')).toBe('page');
    expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(search().get('page')).toBe('2'));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(search().get('page')).toBe('3'));
  });

  it('searches by text, hides suggestions while filtering, and clears', async () => {
    const { user } = await open();
    await user.type(screen.getByRole('searchbox'), '  Germany ');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(search().get('q')).toBe('Germany'));
    expect(await screen.findByRole('heading', { name: /^Results/ })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Suggested for you' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(search().toString()).toBe(''));
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
  });

  it('turns a pathway filter on and off', async () => {
    const { user } = await open();
    const chip = screen.getByRole('button', { name: 'Research' });
    await user.click(chip);
    await waitFor(() => expect(chip.getAttribute('aria-pressed')).toBe('true'));
    expect(search().get('pathway')).toBeTruthy();
    await user.click(chip);
    await waitFor(() => expect(search().get('pathway')).toBeNull());
  });

  it('filters by domain, skill and mode, and sorts', async () => {
    const { user } = await open();
    await choose(user, 'Domain', 'Data science');
    await waitFor(() => expect(search().get('domain')).toBeTruthy());
    await choose(user, 'Skill', 'Statistics');
    await waitFor(() => expect(search().get('skill')).toBeTruthy());
    await choose(user, 'Mode', 'One-off call');
    await waitFor(() => expect(search().get('mode')).toBe('ONE_OFF'));
    await choose(user, 'Domain', 'Any domain');
    await waitFor(() => expect(search().get('domain')).toBeNull());

    await choose(user, 'Sort', 'Available first');
    await waitFor(() => expect(search().get('sort')).toBe('free'));
    await choose(user, 'Sort', 'Best match');
    await waitFor(() => expect(search().get('sort')).toBeNull());
  });

  it('says when nothing matches, with a way back', async () => {
    const { user } = await open();
    await user.type(screen.getByRole('searchbox'), 'zzzz no such mentor{Enter}');
    expect(await screen.findByText('No mentors match')).toBeTruthy();
    expect(screen.getByText(/0 matches/)).toBeTruthy();
    const clearButtons = screen.getAllByRole('button', { name: /Clear filters/ });
    await user.click(clearButtons[clearButtons.length - 1]!);
    await screen.findByText(/24 matches/);
  });

  it('shows why a mentor cannot take a request, but never their numbers (R5)', async () => {
    mentorProfileOf('Vikram Rao').accepting_requests = false;
    mentorProfileOf('Sana Kapoor').capacity = 0;
    await renderApp('/mentors?q=Vikram', 'student');
    expect(await screen.findByText('Not accepting requests right now')).toBeTruthy();
    await router.navigate('/mentors?q=Sana');
    expect(await screen.findByText('Full right now')).toBeTruthy();
    expect(screen.queryByText(/places/i)).toBeNull();
  });

  it('points to an existing request or mentorship with a mentor', async () => {
    await open();
    await router.navigate('/mentors?q=Kavya');
    expect(await screen.findByRole('link', { name: 'You already have a pending request' })).toBeTruthy();
    await router.navigate('/mentors?q=Meera');
    expect(await screen.findByRole('link', { name: 'You have a mentorship together' })).toBeTruthy();
  });

  it('suggests updating the profile when nothing matches it', async () => {
    await signIn('student');
    const profile = await mockApi.getStudentProfile();
    await mockApi.updateStudentProfile({ ...profile, tag_ids: [] } as never);
    await renderApp('/mentors', 'student');
    expect(await screen.findByText('No suggestions yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Update your profile' }).getAttribute('href')).toBe('/student/profile');
  });
});
