import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/errors';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { router } from '@/routes';
import { choose, currentPath, renderApp } from '../../setup/render';

const NEW_STUDENT = '24f1000999@ds.study.iitm.ac.in';
const NEW_MENTOR = 'new.mentor@alumni.iitm.ac.in';
const THIS_YEAR = new Date().getFullYear();

/** Signs in with a new IITM account through the chooser, which leads to the sign-up form for its role. */
async function startSignup(email: string, name: string) {
  const view = await renderApp('/login');
  const { user } = view;
  await user.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
  const dialog = await screen.findByRole('dialog', { name: 'Choose an account' });
  await user.type(within(dialog).getByLabelText('IITM email'), email);
  await user.type(within(dialog).getByLabelText(/Name on the Google account/), name);
  await user.click(within(dialog).getByRole('button', { name: /Continue/ }));
  await screen.findByRole('heading', { name: `Welcome, ${name.split(' ')[0]}` });
  return view;
}

const save = () => screen.getByRole('button', { name: /Save and continue/ });
const account = (email: string) => getDb().users.find((u) => u.email === email);

describe('student sign-up', () => {
  it('shows who is signing up, and lets them start again', async () => {
    const { user } = await startSignup(NEW_STUDENT, 'Riya Kumar');
    expect(screen.getByText(NEW_STUDENT)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Not you?' }));
    await waitFor(() => expect(currentPath()).toBe('/login'));
  });

  it('asks for the level and graduation year', async () => {
    const { user } = await startSignup(NEW_STUDENT, 'Riya Kumar');
    await user.click(save());
    expect(screen.getByText('Choose your level.')).toBeTruthy();
    expect(screen.getByText('Choose your expected graduation year.')).toBeTruthy();
    expect(screen.getByLabelText('Expected graduation').getAttribute('aria-invalid')).toBe('true');
    expect(account(NEW_STUDENT)).toBeUndefined();
  });

  it('creates the account, then asks for the profile an admin checks (D-11)', async () => {
    const { user } = await startSignup(NEW_STUDENT, 'Riya Kumar');
    await user.click(screen.getByLabelText('Degree'));
    await choose(user, 'Expected graduation', String(THIS_YEAR + 1));
    await user.click(save());
    expect(await screen.findByText('Account created')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/student/profile'));
    expect(account(NEW_STUDENT)).toMatchObject({ role: 'STUDENT', verification_status: 'PENDING', name: 'Riya Kumar' });
  });

  it('starts again at sign-in when the sign-up has expired', async () => {
    vi.spyOn(mockApi, 'register').mockRejectedValue(new ApiError(410, 'SIGNUP_EXPIRED', 'Your sign-up timed out. Sign in again.'));
    const { user } = await startSignup(NEW_STUDENT, 'Riya Kumar');
    await user.click(screen.getByLabelText('Diploma'));
    await choose(user, 'Expected graduation', String(THIS_YEAR));
    await user.click(save());
    expect(await screen.findByText('Your sign-up timed out. Sign in again.')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/login'));
  });

  it('shows any other error above the form', async () => {
    vi.spyOn(mockApi, 'register').mockRejectedValue(new ApiError(409, 'EMAIL_TAKEN', 'This account already exists.'));
    const { user } = await startSignup(NEW_STUDENT, 'Riya Kumar');
    await user.click(screen.getByLabelText('Foundation'));
    await choose(user, 'Expected graduation', String(THIS_YEAR));
    await user.click(save());
    expect(within(await screen.findByRole('alert')).getByText('This account already exists.')).toBeTruthy();
    expect(currentPath()).toBe('/welcome/student');
  });

  it('needs a sign-up from Google for the right role', async () => {
    const logInPage = () => screen.findByRole('heading', { name: 'Log in' });
    await renderApp('/welcome/student');
    // Wait for the page itself, not just the router: React Router renders a route change later, as a
    // transition. Navigating again before that render would keep the old redirect mounted, and a
    // mounted <Navigate> doesn't fire twice.
    await logInPage();
    // A mentor's sign-up can't fill in the student form.
    const signup = { status: 'SIGNUP_REQUIRED', role: 'MENTOR', signup_token: 't', email: NEW_MENTOR, name: 'New Mentor', avatar_url: null };
    await act(() => router.navigate('/welcome/student', { state: { signup } }));
    await waitFor(() => expect(currentPath()).toBe('/login'));
    await logInPage();
  });
});

describe('mentor sign-up', () => {
  it('checks every field, including the graduate confirmation', async () => {
    const { user } = await startSignup(NEW_MENTOR, 'Kiran Rao');
    await user.click(save());
    for (const message of [
      'Choose your graduation year.',
      'Tell students what you do now.',
      'Add your organisation or university.',
      'Write at least 20 characters so students know how you can help.',
      'Only IITM BS graduates can mentor.',
    ]) {
      expect(screen.getByText(message)).toBeTruthy();
    }
    expect(account(NEW_MENTOR)).toBeUndefined();
  });

  async function fillApplication(user: Awaited<ReturnType<typeof startSignup>>['user']) {
    await choose(user, 'BS graduation year', String(THIS_YEAR - 2));
    await user.type(screen.getByLabelText('Current role'), ' Data analyst ');
    await user.type(screen.getByLabelText('Organisation or university'), 'Retail company');
    await user.type(screen.getByLabelText(/How you can help/), 'Moving from the BS into analytics jobs.');
    await user.click(screen.getByLabelText('One-off calls'));
    await user.click(screen.getByLabelText(/I have graduated from the IIT Madras BS programme/));
  }

  it('creates the application, then asks for the profile an admin checks', async () => {
    const { user } = await startSignup(NEW_MENTOR, 'Kiran Rao');
    await fillApplication(user);
    await user.click(save());
    expect(await screen.findByText('Application started')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/mentor/profile'));
    const created = account(NEW_MENTOR)!;
    expect(created).toMatchObject({ role: 'MENTOR', verification_status: 'PENDING' });
    expect(getDb().mentor_profiles.find((p) => p.user_id === created.id)).toMatchObject({
      graduation_year: THIS_YEAR - 2,
      current_role: 'Data analyst',
      modes_offered: 'ONE_OFF',
    });
  });

  it('starts again at sign-in when the sign-up has expired', async () => {
    vi.spyOn(mockApi, 'applyAsMentor').mockRejectedValue(new ApiError(410, 'SIGNUP_EXPIRED', 'Your sign-up timed out. Sign in again.'));
    const { user } = await startSignup(NEW_MENTOR, 'Kiran Rao');
    await fillApplication(user);
    await user.click(save());
    await waitFor(() => expect(currentPath()).toBe('/login'));
  });

  it('shows any other error above the form', async () => {
    vi.spyOn(mockApi, 'applyAsMentor').mockRejectedValue(new Error('Network down'));
    const { user } = await startSignup(NEW_MENTOR, 'Kiran Rao');
    await fillApplication(user);
    await user.click(save());
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(currentPath()).toBe('/welcome/mentor');
  });

  it('needs a sign-up from Google', async () => {
    await renderApp('/welcome/mentor');
    await waitFor(() => expect(currentPath()).toBe('/login'));
  });
});
