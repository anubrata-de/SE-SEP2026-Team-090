import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getDb } from '@/mocks/core';
import { currentPath, renderApp, seedUser } from '../../setup/render';

const row = (name: string) => getDb().users.find((u) => u.id === seedUser(name).id)!;

async function open(as: Parameters<typeof renderApp>[1]) {
  const view = await renderApp('/pending', as);
  await screen.findByRole('heading', { level: 1 });
  return view;
}

describe('waiting for verification (D-11)', () => {
  it('tells a student what to do while they wait', async () => {
    await open('pending');
    expect(screen.getByRole('heading', { name: 'Your account is waiting for an admin' })).toBeTruthy();
    expect(screen.getByText(/before it can send mentoring requests/)).toBeTruthy();
    expect(screen.getByText('Student')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'While you wait' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Complete your profile' }).getAttribute('href')).toBe('/student/profile');
  });

  it('tells a mentor the same, for receiving requests', async () => {
    await open({ email: seedUser('Kabir Shah').email });
    expect(screen.getByText(/before it can receive mentoring requests/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Complete your profile' }).getAttribute('href')).toBe('/mentor/profile');
  });

  it('sends a verified user or an admin to their dashboard', async () => {
    await renderApp('/pending', 'student');
    await waitFor(() => expect(currentPath()).toBe('/student'));
  });
});

describe('after a rejection', () => {
  it('shows the reason and how to fix it', async () => {
    await open('rejected');
    expect(screen.getByRole('heading', { name: "Your account wasn't verified" })).toBeTruthy();
    expect(screen.getByText('Reason given')).toBeTruthy();
    expect(screen.getByText(row('Tarun Bhat').rejection_reason!)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Edit profile/ }).getAttribute('href')).toBe('/mentor/profile');
    expect(screen.getByRole('heading', { name: 'How to fix it' })).toBeTruthy();
  });

  it('only allows resubmitting after a saved change', async () => {
    await open('rejected');
    expect((screen.getByRole('button', { name: /Resubmit for verification/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Save a change to your profile first/)).toBeTruthy();
  });

  it('resubmits, and the account waits again', async () => {
    const tarun = row('Tarun Bhat');
    tarun.profile_edited_at = new Date().toISOString();
    const { user } = await open('rejected');
    await user.click(screen.getByRole('button', { name: /Resubmit for verification/ }));
    expect(await screen.findByText('Resubmitted for verification')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Your account is waiting for an admin' })).toBeTruthy();
    expect(row('Tarun Bhat').verification_status).toBe('PENDING');
  });

  it('leaves out the reason box when no reason was recorded', async () => {
    row('Tarun Bhat').rejection_reason = null;
    await open('rejected');
    expect(screen.queryByText('Reason given')).toBeNull();
  });
});
