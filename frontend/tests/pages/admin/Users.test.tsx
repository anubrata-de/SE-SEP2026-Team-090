import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getDb } from '@/mocks/core';
import { choose, heading, renderApp, seedUser } from '../../setup/render';

async function open() {
  const view = await renderApp('/admin/users', 'admin');
  await heading('Users');
  await screen.findByText(/users? · page/);
  return view;
}

const row = (name: string) => screen.getByRole('cell', { name: new RegExp(`^${name}`) }).closest('tr') as HTMLElement;

async function search(user: Awaited<ReturnType<typeof open>>['user'], text: string) {
  await user.type(screen.getByRole('searchbox', { name: 'Search by name' }), text);
  await user.click(screen.getByRole('button', { name: 'Search' }));
}

describe('users (R10)', () => {
  it('pages through everyone, 15 at a time', async () => {
    const total = getDb().users.length;
    const pages = Math.ceil(total / 15);
    const { user } = await open();
    expect(screen.getByText(`${total} users · page 1 of ${pages}`)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText(`${total} users · page 2 of ${pages}`)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(await screen.findByText(`${total} users · page 1 of ${pages}`)).toBeTruthy();
  });

  it('searches by name', async () => {
    const { user } = await open();
    await search(user, 'Meera');
    expect(await screen.findByText('1 user · page 1 of 1')).toBeTruthy();
    expect(row('Meera Iyer')).toBeTruthy();
  });

  it('filters by role and account status', async () => {
    const { user } = await open();
    await choose(user, 'Account', 'Suspended');
    expect(await screen.findByText('1 user · page 1 of 1')).toBeTruthy();
    expect(row('Yash Mishra')).toBeTruthy();
    await choose(user, 'Role', 'Mentors');
    expect(await screen.findByText('No users match')).toBeTruthy();
  });

  it('shows open reports and offers no actions for admins or deactivated accounts', async () => {
    const { user } = await open();
    await search(user, 'Kunal');
    expect(await within(row('Kunal Chopra')).findByText('1')).toBeTruthy();
    await user.clear(screen.getByRole('searchbox'));
    await search(user, 'Farhan');
    await screen.findByText('1 user · page 1 of 1');
    expect(screen.queryByRole('button', { name: 'Actions for Farhan Ali' })).toBeNull();
    await user.clear(screen.getByRole('searchbox'));
    await choose(user, 'Role', 'Admins');
    await waitFor(() => expect(screen.queryAllByRole('button', { name: /^Actions for/ })).toHaveLength(0));
  });

  it('suspends an account after asking', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Actions for Aarav Sen' }));
    await user.click(await screen.findByRole('menuitem', { name: /Suspend account/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Suspend Aarav Sen?' });
    expect(within(dialog).getByText(/pending requests are cancelled/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(await screen.findByText('Account suspended')).toBeTruthy();
    expect(seedUser('Aarav Sen').account_status).toBe('SUSPENDED');
  });

  it('reinstates a suspended account', async () => {
    const { user } = await open();
    await choose(user, 'Account', 'Suspended');
    await user.click(await screen.findByRole('button', { name: 'Actions for Yash Mishra' }));
    await user.click(await screen.findByRole('menuitem', { name: /Reinstate account/ }));
    expect(await screen.findByText('Account reinstated')).toBeTruthy();
    expect(seedUser('Yash Mishra').account_status).toBe('ACTIVE');
  });

  it('hides a mentor from search and shows them again', async () => {
    const { user } = await open();
    await search(user, 'Sana');
    await user.click(await screen.findByRole('button', { name: 'Actions for Sana Kapoor' }));
    await user.click(await screen.findByRole('menuitem', { name: /Hide from search/ }));
    expect(await screen.findByText('Hidden from search')).toBeTruthy();
    expect(await within(row('Sana Kapoor')).findByText('Hidden')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Actions for Sana Kapoor' }));
    await user.click(await screen.findByRole('menuitem', { name: /Show in search/ }));
    expect(await screen.findByText('Visible in search again')).toBeTruthy();
  });
});
