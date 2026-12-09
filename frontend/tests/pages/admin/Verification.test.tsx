import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getDb } from '@/mocks/core';
import { choose, heading, renderApp, seedUser } from '../../setup/render';

// Seed: 11 students and 2 mentors (Kabir Shah, Riya Thomas) are in the queue. Other pending accounts
// have no pathway or domain on their profile yet, so they wait outside it.

const waiting = () => getDb().users.filter((u) => u.role !== 'ADMIN' && u.verification_status === 'PENDING');

async function open() {
  const view = await renderApp('/admin/verification', 'admin');
  await heading('Verification queue');
  await screen.findByRole('tab', { name: /^All/ });
  return view;
}

const row = (name: string) => screen.getByRole('cell', { name: new RegExp(`^${name}`) }).closest('tr') as HTMLElement;

describe('verification queue (D-11)', () => {
  it('counts who is waiting, oldest first, without full email addresses', async () => {
    await open();
    expect(within(screen.getByText('Students waiting').parentElement!).getByText('11')).toBeTruthy();
    expect(within(screen.getByText('Mentors waiting').parentElement!).getByText('2')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'All · 13' })).toBeTruthy();
    expect(screen.getByText(/Showing 13 of 13 · oldest first\. Admins never see full email addresses here\./)).toBeTruthy();
    expect(within(row('Neha Bose')).getByText('IITM email')).toBeTruthy();
    expect(within(row('Kabir Shah')).getByText('Check against alumni records.')).toBeTruthy();
    expect(screen.queryByText(/@/)).toBeNull();
  });

  it('filters by account type', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Mentors · 2' }));
    expect(screen.getByText(/Showing 2 of 13/)).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Students · 11' }));
    expect(screen.getByText(/Showing 11 of 13/)).toBeTruthy();
  });

  it('flags a resubmission and an address that is not an IITM one', async () => {
    const neha = getDb().users.find((u) => u.id === seedUser('Neha Bose').id)!;
    neha.resubmitted = true;
    neha.email = 'neha.bose@example.com';
    await open();
    expect(within(row('Neha Bose')).getByText('Resubmitted')).toBeTruthy();
    expect(within(row('Neha Bose')).getByText('Not an IITM email')).toBeTruthy();
  });

  it('verifies one account', async () => {
    const { user } = await open();
    await user.click(within(row('Neha Bose')).getByRole('button', { name: /Verify/ }));
    expect(await screen.findByText('Verified')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'All · 12' })).toBeTruthy());
    expect(seedUser('Neha Bose').verification_status).toBe('VERIFIED');
  });

  it('verifies the selected accounts together', async () => {
    const { user } = await open();
    const verifySelected = () => screen.getByRole('button', { name: /selected$/ }) as HTMLButtonElement;
    expect(verifySelected().disabled).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: 'Select Neha Bose' }));
    expect(verifySelected().textContent).toContain('Verify 1 selected');
    await user.click(screen.getByRole('checkbox', { name: 'Select Rishi Bhatt' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Rishi Bhatt' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Manav Ghosh' }));
    await user.click(verifySelected());
    expect(await screen.findByText('Verified 2 accounts')).toBeTruthy();
    expect(seedUser('Manav Ghosh').verification_status).toBe('VERIFIED');
    expect(seedUser('Rishi Bhatt').verification_status).toBe('PENDING');
  });

  it('selects a whole tab at once, and clears it again', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Mentors · 2' }));
    const all = screen.getByRole('checkbox', { name: 'Select all' });
    await user.click(all);
    expect(screen.getByRole('button', { name: /Verify 2 selected/ })).toBeTruthy();
    await user.click(all);
    expect(screen.getByRole('button', { name: /^Verify\s+selected$/ })).toBeTruthy();
    await user.click(all);
    await user.click(screen.getByRole('button', { name: /Verify 2 selected/ }));
    expect(await screen.findByText('Verified 2 accounts')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Mentors · 0' })).toBeTruthy());
  });

  it('verifies a single selected account with the singular message', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('checkbox', { name: 'Select Neha Bose' }));
    await user.click(screen.getByRole('button', { name: /Verify 1 selected/ }));
    expect(await screen.findByText('Verified 1 account')).toBeTruthy();
  });

  it('says when the queue is empty', async () => {
    for (const u of waiting()) u.verification_status = 'VERIFIED';
    await renderApp('/admin/verification', 'admin');
    expect(await screen.findByText('The queue is empty')).toBeTruthy();
    expect(within(screen.getByText('Oldest waiting').parentElement!).getByText('–')).toBeTruthy();
  });
});

describe('rejecting', () => {
  it('rejects a mentor with a reason they will see', async () => {
    const { user } = await open();
    await user.click(within(row('Kabir Shah')).getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject Kabir Shah?' });
    expect(within(dialog).getByLabelText(/^Reason/).textContent).toBe("Couldn't confirm graduation");
    await user.click(within(dialog).getByRole('button', { name: /Reject/ }));
    expect(await screen.findByText('Kabir Shah rejected')).toBeTruthy();
    expect(seedUser('Kabir Shah')).toMatchObject({ verification_status: 'REJECTED', rejection_reason: "Couldn't confirm graduation" });
  });

  it('asks for the reason when it is "Other"', async () => {
    const { user } = await open();
    await user.click(within(row('Neha Bose')).getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject Neha Bose?' });
    expect(within(dialog).getByLabelText(/^Reason/).textContent).toBe("The email isn't an IITM BS student address");
    await choose(user, /^Reason/, 'Other');
    await user.click(within(dialog).getByRole('button', { name: /Reject/ }));
    expect(within(dialog).getByText('Give a reason of at least 5 characters.')).toBeTruthy();
    await user.type(within(dialog).getByLabelText('Describe the reason'), 'Roll number not found');
    await user.click(within(dialog).getByRole('button', { name: /Reject/ }));
    expect(await screen.findByText('Neha Bose rejected')).toBeTruthy();
    expect(seedUser('Neha Bose').rejection_reason).toBe('Roll number not found');
  });

  it('closes without rejecting on Cancel', async () => {
    const { user } = await open();
    await user.click(within(row('Neha Bose')).getByRole('button', { name: 'Reject' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(seedUser('Neha Bose').verification_status).toBe('PENDING');
  });
});
