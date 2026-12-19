import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getDb } from '@/mocks/core';
import { choose, heading, renderApp } from '../../setup/render';
import { gridRows } from '../../setup/grid';

async function open() {
  const view = await renderApp('/admin/audit-log', 'admin');
  await heading('Audit log');
  await screen.findByText(/rows · page/);
  return view;
}

const bodyRows = () => gridRows();

describe('audit log (R11)', () => {
  it('pages through the rows, newest first', async () => {
    const total = getDb().audit.length;
    const pages = Math.ceil(total / 25);
    const { user } = await open();
    expect(screen.getByText(`${total} rows · page 1 of ${pages}`)).toBeTruthy();
    expect(bodyRows()).toHaveLength(25);
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText(`${total} rows · page 2 of ${pages}`)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(await screen.findByText(`${total} rows · page 1 of ${pages}`)).toBeTruthy();
  });

  it('filters by record type, and shows system actions and status changes', async () => {
    const { user } = await open();
    await choose(user, 'Record type', 'Request');
    await waitFor(() => expect(bodyRows().every((r) => /Request #\d+/.test(r.textContent ?? ''))).toBe(true));
    const expired = getDb().audit.filter((a) => a.entity_type === 'MENTORING_REQUEST' && a.action === 'EXPIRE');
    expect(expired.length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Record id'), { target: { value: String(expired[0]!.entity_id) } });
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const row = await screen.findByText('EXPIRE');
    const cells = within(row.closest<HTMLElement>('.ag-row')!);
    expect(cells.getByText('SYSTEM')).toBeTruthy();
    // From and to, with an arrow icon between them.
    expect(cells.getByLabelText('to').parentElement!.textContent).toBe('PENDINGEXPIRED');
  });

  it('shows a dash when a row has no status change', async () => {
    const db = getDb();
    db.audit.push({ ...db.audit[0]!, id: 9999, entity_type: 'SETTING', entity_id: 0, action: 'NOTE', from_status: null, to_status: null, reason: 'Checked', created_at: new Date().toISOString() });
    const { user } = await open();
    await choose(user, 'Record type', 'Setting');
    const row = (await screen.findByText('NOTE')).closest<HTMLElement>('.ag-row')!;
    expect(within(row).getByText('—')).toBeTruthy();
    expect(within(row).getByText('Checked')).toBeTruthy();
  });

  it('says when nothing matches', async () => {
    const { user } = await open();
    fireEvent.change(screen.getByLabelText('Record id'), { target: { value: '987654' } });
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    expect(await screen.findByText('No matching rows')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Record id'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    expect(await screen.findByText(/rows · page 1/)).toBeTruthy();
  });
});
