import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getDb } from '@/mocks/core';
import { heading, renderApp } from '../../setup/render';

const tag = (name: string) => getDb().tags.find((t) => t.name === name);

async function open() {
  const view = await renderApp('/admin/tags', 'admin');
  await heading('Tags');
  await screen.findByText(/^Pathways/);
  return view;
}

describe('tags', () => {
  it('lists each type with its active count', async () => {
    await open();
    expect(screen.getByText('· 4 active')).toBeTruthy(); // pathways
    expect(screen.getByText('· 9 active')).toBeTruthy(); // domains; Blockchain is switched off
    expect(screen.getByText('· 12 active')).toBeTruthy(); // skills
    expect(screen.getByText('Blockchain').className).toContain('line-through');
  });

  it('adds a tag, but only with a real name', async () => {
    const { user } = await open();
    const input = screen.getByRole('textbox', { name: 'New skill tag' });
    const add = () => input.closest('form')!.querySelector('button') as HTMLButtonElement;
    await user.type(input, 'K');
    expect(add().disabled).toBe(true);
    await user.type(input, 'ubernetes');
    await user.click(add());
    expect(await screen.findByText('Added Kubernetes')).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe('');
    expect(tag('Kubernetes')).toMatchObject({ type: 'SKILL', active: true });
  });

  it('shows the error for a duplicate name', async () => {
    const { user } = await open();
    await user.type(screen.getByRole('textbox', { name: 'New skill tag' }), 'python{Enter}');
    expect(await screen.findByText(/already exists/i)).toBeTruthy();
  });

  it('renames a tag', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Rename Python' }));
    const input = screen.getByRole('textbox', { name: 'Rename Python' });
    await user.clear(input);
    await user.type(input, 'P');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(tag('Python')).toBeTruthy(); // too short: not sent
    await user.type(input, 'ython 3');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByText('Tag renamed')).toBeTruthy();
    expect(tag('Python 3')).toBeTruthy();
  });

  it('cancels a rename and keeps the old name', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Rename Python' }));
    await user.type(screen.getByRole('textbox', { name: 'Rename Python' }), 'X');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Rename Python' }));
    expect((screen.getByRole('textbox', { name: 'Rename Python' }) as HTMLInputElement).value).toBe('Python');
  });

  it('switches a tag off and on again', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('switch', { name: 'Python available' }));
    expect(await screen.findByText('Python can no longer be picked')).toBeTruthy();
    await user.click(screen.getByRole('switch', { name: 'Blockchain available' }));
    expect(await screen.findByText('Blockchain is available again')).toBeTruthy();
    await waitFor(() => expect(tag('Python')!.active).toBe(false));
    expect(tag('Blockchain')!.active).toBe(true);
  });
});
