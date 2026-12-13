import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { heading, renderApp } from '../../setup/render';

async function open() {
  const view = await renderApp('/admin/settings', 'admin');
  await heading('Rule settings');
  await screen.findByText('No unsaved changes');
  return view;
}

const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const save = () => screen.getByRole('button', { name: /Save changes/ }) as HTMLButtonElement;

describe('rule settings (R14, D-09)', () => {
  it('shows every rule with the decision it comes from', async () => {
    await open();
    expect(field(/Pending requests per student/).value).toBe('3');
    expect(field(/Request expires after/).value).toBe('7');
    expect(screen.getByLabelText(/Pending requests per student/).closest('div')!.textContent).toContain('D-01');
    expect(save().disabled).toBe(true);
  });

  it('saves one change', async () => {
    const { user } = await open();
    await user.clear(field(/Pending requests per student/));
    await user.type(field(/Pending requests per student/), '4');
    expect(screen.getByText('1 unsaved change')).toBeTruthy();
    await user.click(save());
    expect(await screen.findByText('Saved 1 setting')).toBeTruthy();
    expect(getDb().settings.pending_request_limit).toBe(4);
    expect(await screen.findByText('No unsaved changes')).toBeTruthy();
  });

  it('saves several changes together', async () => {
    const { user } = await open();
    await user.clear(field(/Request expires after/));
    await user.type(field(/Request expires after/), '10');
    await user.clear(field(/Feedback open for/));
    await user.type(field(/Feedback open for/), '21');
    expect(screen.getByText('2 unsaved changes')).toBeTruthy();
    await user.click(save());
    expect(await screen.findByText('Saved 2 settings')).toBeTruthy();
    expect(getDb().settings).toMatchObject({ request_expiry_days: 10, feedback_window_days: 21 });
  });

  it('discards unsaved changes', async () => {
    const { user } = await open();
    await user.clear(field(/Request expires after/));
    await user.type(field(/Request expires after/), '10');
    await user.click(screen.getByRole('button', { name: /Discard/ }));
    expect(field(/Request expires after/).value).toBe('7');
    expect(screen.getByText('No unsaved changes')).toBeTruthy();
  });

  it('switches automatic verification of new students on (D-17)', async () => {
    const { user } = await open();
    const toggle = screen.getByRole('switch', { name: /Verify new students automatically/ });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(/every mentor still need you/)).toBeTruthy();

    await user.click(toggle);
    expect(screen.getByText('1 unsaved change')).toBeTruthy();
    await user.click(save());
    expect(await screen.findByText('Saved 1 setting')).toBeTruthy();
    expect(getDb().settings.auto_verify_students).toBe(true);
    expect(screen.getByRole('switch', { name: /Verify new students automatically/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('shows why a value was refused', async () => {
    const { user } = await open();
    await user.clear(field(/Default mentor capacity/));
    await user.type(field(/Default mentor capacity/), '9');
    await user.click(save());
    expect(within(await screen.findByRole('alert')).getByText('The default capacity cannot be above the maximum.')).toBeTruthy();
    expect(getDb().settings.default_capacity).toBe(2);
  });

  it('falls back to a general message for an unexpected error', async () => {
    vi.spyOn(mockApi, 'updateSettings').mockRejectedValue(new Error('boom'));
    const { user } = await open();
    await user.clear(field(/Request expires after/));
    await user.type(field(/Request expires after/), '8');
    await user.click(save());
    expect(within(await screen.findByRole('alert')).getByText('Could not save.')).toBeTruthy();
  });
});
