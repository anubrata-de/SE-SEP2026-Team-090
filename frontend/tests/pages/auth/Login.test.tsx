import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/mocks';
import { currentPath, renderApp } from '../../setup/render';

// Kept before any test replaces it.
const realSignIn = mockApi.signInWithGoogle;

async function open(path = '/login') {
  const view = await renderApp(path);
  await screen.findByRole('heading', { name: 'Log in' });
  return view;
}

/** Opens the pretend Google account chooser (mock mode). */
async function chooser(user: Awaited<ReturnType<typeof open>>['user']) {
  await user.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  return screen.findByRole('dialog', { name: 'Choose an account' });
}

describe('logging in', () => {
  it('signs in with a demo account and welcomes them back by first name', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Student' }));
    expect(await screen.findByText('Welcome back, Aarav')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/student'));
  });

  it('uses the full name for an admin', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Admin' }));
    expect(await screen.findByText('Welcome back, Program Admin')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/admin'));
  });

  it('signs in as the other active mentor from the account chooser', async () => {
    const { user } = await open();
    const dialog = await chooser(user);
    await user.click(within(within(dialog).getByRole('list', { name: 'Demo accounts' })).getByText('Vikram Rao'));
    expect(await screen.findByText('Welcome back, Vikram')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/mentor'));
  });

  it('sends an unverified account to the waiting page', async () => {
    const { user } = await open();
    const dialog = await chooser(user);
    await user.click(within(within(dialog).getByRole('list', { name: 'Demo accounts' })).getByText('Neha Bose'));
    await waitFor(() => expect(currentPath()).toBe('/pending'));
  });

  it('labels the demo accounts by role, never by a status an admin can change', async () => {
    const { user } = await open();
    const shortcuts = screen.getByText('Demo: continue as').parentElement!;
    expect(within(shortcuts).getAllByRole('button').map((b) => b.textContent)).toEqual(['Student', 'Mentor', 'Admin']);
    const list = within(within(await chooser(user)).getByRole('list', { name: 'Demo accounts' }));
    // Each entry's first line: the name, then the role.
    expect(list.getAllByRole('button').map((b) => b.querySelector('.font-medium')!.textContent)).toEqual([
      'Aarav Sen · Student',
      'Meera Iyer · Mentor',
      'Vikram Rao · Mentor',
      'Program Admin · Admin',
      'Neha Bose · Student',
      'Tarun Bhat · Mentor',
    ]);
    expect(screen.queryByText(/Pending|Rejected/)).toBeNull();
  });

  it('returns to the page the visitor first asked for', async () => {
    const { user } = await open('/mentors');
    await user.click(screen.getByRole('button', { name: 'Student' }));
    await waitFor(() => expect(currentPath()).toBe('/mentors'));
  });

  it('disables the shortcuts while one is signing in', async () => {
    let release = () => {};
    vi.spyOn(mockApi, 'signInWithGoogle').mockImplementation(
      (input) => new Promise((done) => (release = () => done(realSignIn(input)))),
    );
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Student' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Mentor' }) as HTMLButtonElement).disabled).toBe(true));
    release();
    await waitFor(() => expect(currentPath()).toBe('/student'));
  });
});

describe('the sign-in help', () => {
  it('shows which email to use when the page loads, behind an i button', async () => {
    const { user } = await open();
    const help = screen.getByRole('button', { name: 'Which account to use' });
    expect(help.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Students use their roll-number email \(23f1000123@ds\.study\.iitm\.ac\.in\)/)).toBeTruthy();
    await user.click(help);
    expect(help.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('the account chooser', () => {
  it('signs in with a listed account', async () => {
    const { user } = await open();
    const dialog = await chooser(user);
    await user.click(within(within(dialog).getByRole('list', { name: 'Demo accounts' })).getByText('Meera Iyer'));
    await waitFor(() => expect(currentPath()).toBe('/mentor'));
  });

  it('asks for an email address, and forgets the error when closed', async () => {
    const { user } = await open();
    let dialog = await chooser(user);
    await user.type(within(dialog).getByLabelText('IITM email'), 'not-an-email');
    await user.click(within(dialog).getByRole('button', { name: /Continue/ }));
    expect(within(dialog).getByText('Enter an email address.')).toBeTruthy();
    await user.keyboard('{Escape}');
    dialog = await chooser(user);
    expect(within(dialog).queryByText('Enter an email address.')).toBeNull();
  });

  it('refuses an address outside IITM', async () => {
    const { user } = await open();
    const dialog = await chooser(user);
    await user.type(within(dialog).getByLabelText('IITM email'), 'someone@gmail.com');
    await user.click(within(dialog).getByRole('button', { name: /Continue/ }));
    expect(within(await screen.findByRole('alert')).getByText('Sign in with your IITM Google account.')).toBeTruthy();
    expect(currentPath()).toBe('/login');
  });

  it('starts sign-up for a new IITM student', async () => {
    const { user } = await open();
    const dialog = await chooser(user);
    await user.type(within(dialog).getByLabelText('IITM email'), '24f1000999@ds.study.iitm.ac.in');
    await user.type(within(dialog).getByLabelText(/Name on the Google account/), 'Riya Kumar');
    await user.click(within(dialog).getByRole('button', { name: /Continue/ }));
    expect(await screen.findByRole('heading', { name: 'Welcome, Riya' })).toBeTruthy();
    expect(currentPath()).toBe('/welcome/student');
  });
});
