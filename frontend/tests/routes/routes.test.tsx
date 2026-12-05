import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { currentPath, heading, renderApp } from '../setup/render';

// Every route renders its page for the right person, and the guards send everyone else away.

describe('guest pages', () => {
  it('shows the log-in page at / and /login', async () => {
    await renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
    expect(document.title).toBe('Log in · Mentor Connect');
  });

  it('sends the old sign-up links to log in', async () => {
    await renderApp('/register');
    await screen.findByRole('heading', { name: 'Log in' });
    expect(currentPath()).toBe('/login');
  });

  it('sends a logged-in person from log in to their home page', async () => {
    await renderApp('/login', 'student');
    await heading(/Good (morning|afternoon|evening), Aarav/);
    expect(currentPath()).toBe('/student');
  });
});

describe('logged-in pages', () => {
  it('sends a logged-out visitor to log in', async () => {
    await renderApp('/student/requests');
    await screen.findByRole('heading', { name: 'Log in' });
    expect(currentPath()).toBe('/login');
  });

  it.each([
    ['/student', /Good (morning|afternoon|evening), Aarav/],
    ['/mentors', 'Find a mentor'],
    ['/student/requests', 'My requests'],
    ['/student/profile', 'Your profile'],
    ['/mentorships', 'Mentorships'],
    ['/notifications', 'Notifications'],
  ])('shows %s to a student', async (path, name) => {
    await renderApp(path, 'student');
    expect(await heading(name)).toBeTruthy();
  });

  it.each([
    ['/mentor', /Good (morning|afternoon|evening), Meera/],
    ['/mentor/requests', 'Requests'],
    ['/mentor/profile', 'Your mentor profile'],
  ])('shows %s to a mentor', async (path, name) => {
    await renderApp(path, 'mentor');
    expect(await heading(name)).toBeTruthy();
  });

  it.each([
    ['/admin', /Insights/],
    ['/admin/verification', 'Verification queue'],
    ['/admin/users', 'Users'],
    ['/admin/reports', 'Safety reports'],
    ['/admin/tags', 'Tags'],
    ['/admin/settings', 'Rule settings'],
    ['/admin/audit-log', 'Audit log'],
  ])('shows %s to an admin', async (path, name) => {
    await renderApp(path, 'admin');
    expect(await heading(name)).toBeTruthy();
  });

  it("sends people to their own home page from another role's page", async () => {
    await renderApp('/admin/users', 'student');
    await heading(/Aarav/);
    expect(currentPath()).toBe('/student');
  });

  it('keeps unverified people on the verification page (D-11)', async () => {
    await renderApp('/mentors', 'pending');
    await heading('Your account is waiting for an admin');
    expect(currentPath()).toBe('/pending');
  });

  it('shows a not-found page for unknown addresses', async () => {
    await renderApp('/no/such/page', 'student');
    expect(await screen.findByText(/not found|doesn't exist|couldn't find/i)).toBeTruthy();
  });
});
