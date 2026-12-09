import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getDb } from '@/mocks/core';
import { heading, renderApp, seedUser } from '../../setup/render';

// Seed: two open reports, Vikram about Om (no mentorship) and Isha about Kunal (mentorship #15,
// already suspended), and two resolved ones (Yash suspended; Juhi, no action).

const report = (id: number) => getDb().reports.find((r) => r.id === id)!;

async function open() {
  const view = await renderApp('/admin/reports', 'admin');
  await heading('Safety reports');
  await screen.findByRole('tab', { name: /^Open/ });
  return view;
}

/** The card for the report about this person. */
const card = (reported: string) => screen.getAllByText(reported).at(-1)!.closest('.py-5') as HTMLElement;

describe('safety reports (D-12)', () => {
  it('lists open reports with the written description only', async () => {
    await open();
    expect(screen.getByText(/Messages and notes are never attached or visible to admins/)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Open · 2' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Resolved · 2' })).toBeTruthy();
    expect(within(card('Om Pandey')).getByText(report(2).reason)).toBeTruthy();
    expect(within(card('Om Pandey')).queryByText(/Mentorship #/)).toBeNull();
  });

  it('resolves a report with a warning', async () => {
    const { user } = await open();
    await user.click(within(card('Om Pandey')).getByRole('button', { name: 'Resolve report' }));
    expect(await screen.findByText('Report resolved: warning')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Open · 1' })).toBeTruthy());
    expect(report(2)).toMatchObject({ status: 'RESOLVED', admin_action: 'WARNING' });
  });

  it('explains what a suspension does before resolving with it (R10)', async () => {
    const { user } = await open();
    // Each open report has its own "Action taken" select.
    await user.click(within(card('Om Pandey')).getByLabelText('Action taken'));
    await user.click(await screen.findByRole('option', { name: 'Suspension' }));
    expect(screen.getByText(/Suspends Om Pandey's account: their pending requests are cancelled/)).toBeTruthy();
    await user.click(within(card('Om Pandey')).getByRole('button', { name: 'Resolve report' }));
    expect(await screen.findByText('Report resolved: suspension')).toBeTruthy();
    expect(seedUser('Om Pandey').account_status).toBe('SUSPENDED');
  });

  it('shows how resolved reports were closed', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Resolved · 2' }));
    const yash = card('Yash Mishra');
    expect(within(yash).getByText('Suspended')).toBeTruthy();
    expect(within(yash).getByText(/by Program Admin/)).toBeTruthy();
    expect(within(yash).getByText('Suspension')).toBeTruthy();
    expect(within(card('Juhi Shetty')).getByText('No action')).toBeTruthy();
  });

  it('copes with a resolved report missing who and what', async () => {
    Object.assign(report(4), { resolved_by: null, resolved_at: null, admin_action: null });
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Resolved · 2' }));
    expect(within(card('Juhi Shetty')).getByText(/by an admin/)).toBeTruthy();
    expect(within(card('Juhi Shetty')).getByText('No action')).toBeTruthy();
  });

  it('says when there are no reports in a tab', async () => {
    getDb().reports = [];
    const { user } = await open();
    expect(screen.getByText('No open reports')).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Resolved · 0' }));
    expect(screen.getByText('No resolved reports yet')).toBeTruthy();
  });
});

describe('the reported mentorship (R9: status and session count only)', () => {
  const mentorship = () => getDb().mentorships.find((m) => m.id === report(1).mentorship_id)!;

  it('reinstates a suspended mentorship', async () => {
    const { user } = await open();
    expect(await within(card('Kunal Chopra')).findByText(/Mentorship #\d+/)).toBeTruthy();
    expect(within(card('Kunal Chopra')).getByText('0 agreed sessions')).toBeTruthy();
    await user.click(within(card('Kunal Chopra')).getByRole('button', { name: 'Reinstate' }));
    expect(await screen.findByText('Mentorship reinstated')).toBeTruthy();
    expect(mentorship().status).toBe('ACTIVE');
  });

  it('ends a suspended mentorship after asking', async () => {
    const { user } = await open();
    await user.click(await within(card('Kunal Chopra')).findByRole('button', { name: 'End' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'End this mentorship?' });
    await user.click(within(dialog).getByRole('button', { name: 'End mentorship' }));
    expect(await screen.findByText('Mentorship ended')).toBeTruthy();
    expect(mentorship().status).toBe('ENDED');
  });

  it('suspends an active mentorship while the report is reviewed', async () => {
    mentorship().status = 'ACTIVE';
    getDb().sessions.push({ ...getDb().sessions[0]!, id: 999, mentorship_id: mentorship().id });
    const { user } = await open();
    expect(await within(card('Kunal Chopra')).findByText('1 agreed session')).toBeTruthy();
    await user.click(within(card('Kunal Chopra')).getByRole('button', { name: 'Suspend mentorship' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Suspend' }));
    expect(await screen.findByText('Mentorship suspended')).toBeTruthy();
    expect(mentorship().status).toBe('SUSPENDED');
  });

  it('offers no actions once the report is resolved', async () => {
    report(3).mentorship_id = report(1).mentorship_id;
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Resolved · 2' }));
    const yash = card('Yash Mishra');
    expect(await within(yash).findByText(/Mentorship #\d+/)).toBeTruthy();
    expect(within(yash).queryByRole('button')).toBeNull();
  });
});
