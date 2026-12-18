import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { mockApi } from '@/mocks';
import { router } from '@/routes';
import type { MentorSearchParams } from '@/types';
import { choose, heading, mentorProfileOf, renderApp, signIn } from '../../setup/render';

/** The filters chosen on the page, which stay out of the URL. */
const filters = () => {
  expect(router.state.location.search).toBe('');
  return (router.state.location.state as { filters?: MentorSearchParams } | null)?.filters ?? {};
};
/** Open the page with a search already made. */
const searchFor = (q: string) => router.navigate('/mentors', { state: { filters: { q } } });
const allMentors = () => screen.getByRole('region', { name: /All mentors|Results/ });

async function open() {
  const view = await renderApp('/mentors', 'student');
  await heading('Find a mentor');
  await screen.findByText(/24 matches/);
  return view;
}

describe('Find a mentor', () => {
  it('suggests mentors with the reasons, and lists every mentor twelve to a page', async () => {
    await open();
    const suggested = screen.getByRole('region', { name: 'Suggested for you' });
    expect(within(suggested).getAllByText(/Why we suggested/).length).toBeGreaterThan(0);
    expect(within(allMentors()).getAllByRole('link', { name: /^View profile of/ })).toHaveLength(12);
  });

  it('shows the suggestions as a carousel, strong matches first, with a colour key', async () => {
    const { user } = await open();
    const carousel = screen.getByRole('region', { name: 'Suggested mentors' });
    const slides = within(carousel).getAllByRole('listitem', { name: /^\d+ of \d+: / });
    expect(slides.length).toBeGreaterThan(3);
    expect(slides.length).toBeLessThanOrEqual(10);
    // Each card says its tier in words; strong matches come before related fields.
    const tiers = slides.map((slide) => within(slide).getByText(/^(Strong match|Related field)$/).textContent);
    expect(tiers).toEqual([...tiers].sort((a, b) => (a === b ? 0 : a === 'Strong match' ? -1 : 1)));
    expect(slides[0]!.getAttribute('aria-label')).toMatch(/strong match$/);
    // The key sits beside the panel's title, above the carousel and its buttons.
    const key = within(screen.getByRole('region', { name: 'Suggested for you' })).getByRole('list', { name: 'Suggestion tiers' });
    expect(carousel.contains(key)).toBe(false);
    expect(within(key).getByText('Strong match')).toBeTruthy();

    // jsdom doesn't lay anything out: give the row a width so the buttons have somewhere to go.
    const row = slides[0]!.parentElement!;
    const scrollBy = vi.fn();
    Object.assign(row, { scrollBy });
    Object.defineProperties(row, { clientWidth: { value: 300 }, scrollWidth: { value: 1200 }, scrollLeft: { value: 0, writable: true } });
    row.dispatchEvent(new Event('scroll'));
    const previous = within(carousel).getByRole('button', { name: 'Previous mentors' }) as HTMLButtonElement;
    const next = within(carousel).getByRole('button', { name: 'Next mentors' }) as HTMLButtonElement;
    await waitFor(() => expect(next.disabled).toBe(false));
    expect(previous.disabled).toBe(true);
    await user.click(next);
    expect(scrollBy).toHaveBeenCalledWith({ left: 270, behavior: 'smooth' });

    row.scrollLeft = 900; // The end of the row.
    row.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(next.disabled).toBe(true));
    expect(previous.disabled).toBe(false);
    await user.click(previous);
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -270, behavior: 'smooth' });
  });

  it('pages through the results', async () => {
    const { user } = await open();
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => expect(filters().page).toBe(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Page 2' }).getAttribute('aria-current')).toBe('page'));
    expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(filters().page).toBe(1));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(filters().page).toBe(2));
  });

  it('searches by text, hides suggestions while filtering, and clears', async () => {
    const { user } = await open();
    await user.type(screen.getByRole('searchbox'), '  Germany ');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(filters().q).toBe('Germany'));
    expect(await screen.findByRole('heading', { name: /^Results/ })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Suggested for you' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(filters()).toEqual({}));
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
  });

  it('turns a pathway filter on and off', async () => {
    const { user } = await open();
    const chip = screen.getByRole('button', { name: 'Research' });
    await user.click(chip);
    await waitFor(() => expect(chip.getAttribute('aria-pressed')).toBe('true'));
    expect(filters().pathway).toBeTruthy();
    await user.click(chip);
    await waitFor(() => expect(filters().pathway).toBeUndefined());
  });

  it('filters by domain, skill and mode, and sorts', async () => {
    const { user } = await open();
    await choose(user, 'Domain', 'Data science');
    await waitFor(() => expect(filters().domain).toBeTruthy());
    await choose(user, 'Skill', 'Statistics');
    await waitFor(() => expect(filters().skill).toBeTruthy());
    await choose(user, 'Mode', 'One-off call');
    await waitFor(() => expect(filters().mode).toBe('ONE_OFF'));
    await choose(user, 'Domain', 'Any domain');
    await waitFor(() => expect(filters().domain).toBeUndefined());

    await choose(user, 'Sort', 'Available first');
    await waitFor(() => expect(filters().sort).toBe('free'));
    await choose(user, 'Sort', 'Best match');
    await waitFor(() => expect(filters().sort).toBe('best'));
  });

  it('keeps the page still and the old cards up until the new ones arrive', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo');
    const { user } = await open();
    scrollTo.mockClear();
    const listMentors = api.listMentors;
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    vi.spyOn(api, 'listMentors').mockImplementation(async (params) => {
      await held;
      return listMentors(params);
    });

    await choose(user, 'Domain', 'Data science');
    await waitFor(() => expect(filters().domain).toBeTruthy());
    expect(within(allMentors()).getAllByRole('link', { name: /^View profile of/ })).toHaveLength(12);
    expect(within(allMentors()).queryByRole('status', { name: 'Loading' })).toBeNull();

    answer();
    await waitFor(() => expect(screen.queryByText(/24 matches/)).toBeNull());
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keeps the filters when coming back from a profile', async () => {
    const { user } = await open();
    await user.type(screen.getByRole('searchbox'), 'Germany{Enter}');
    await screen.findByRole('heading', { name: /^Results/ });
    await waitFor(() => expect(screen.queryByText(/24 matches/)).toBeNull());
    await user.click(within(allMentors()).getAllByRole('link', { name: /^View profile of/ })[0]!);
    await screen.findByRole('link', { name: 'Back to mentors' });

    await router.navigate(-1);
    await heading('Find a mentor');
    expect(filters().q).toBe('Germany');
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('Germany');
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
    await open();
    await searchFor('Vikram');
    expect(await screen.findByText('Not accepting requests right now')).toBeTruthy();
    await searchFor('Sana');
    expect(await screen.findByText('Full right now')).toBeTruthy();
    expect(screen.queryByText(/places/i)).toBeNull();
  });

  it('points to an existing request or mentorship with a mentor', async () => {
    await open();
    await searchFor('Kavya');
    expect(await screen.findByRole('link', { name: 'You already have a pending request' })).toBeTruthy();
    await searchFor('Meera');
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
