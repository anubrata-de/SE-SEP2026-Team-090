import { screen, waitFor, within } from '@testing-library/react';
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

  describe('possible duplicates', () => {
    const addSkill = (name: string) => {
      const d = getDb();
      const id = Math.max(...d.tags.map((t) => t.id)) + 1;
      d.tags.push({ id, type: 'SKILL', name, active: true });
      return id;
    };
    const list = () => screen.findByRole('list', { name: 'Possible duplicates' });

    it('says when there are none', async () => {
      await open();
      expect(await screen.findByText('No possible duplicates right now.')).toBeTruthy();
    });

    it('shows a pair with its reason and uses, and merges it after asking', async () => {
      addSkill('Pythons');
      const { user } = await open();
      const row = within(await list()).getByRole('listitem');
      expect(row.textContent).toMatch(/Python \(\d+ profiles?\) and Pythons \(0 profiles\)/);
      expect(within(row).getByText('Skills · Same term')).toBeTruthy();

      await user.click(within(row).getByRole('button', { name: 'Keep Python' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Merge Pythons into Python?' });
      expect(dialog.textContent).toContain('No profile has Pythons, and Pythons is switched off.');
      await user.click(within(dialog).getByRole('button', { name: 'Merge' }));
      expect(await screen.findByText('Merged Pythons into Python')).toBeTruthy();
      expect(tag('Pythons')!.active).toBe(false);
      expect(await screen.findByText('No possible duplicates right now.')).toBeTruthy();
    });

    it('can keep the other tag, or cancel', async () => {
      const golang = addSkill('Golang');
      const go = addSkill('Go');
      getDb().student_profiles[0]!.tag_ids.push(golang);
      const { user } = await open();
      const row = within(await list()).getByRole('listitem');
      expect(row.textContent).toContain('Golang (1 profile) and Go (0 profiles)');

      await user.click(within(row).getByRole('button', { name: 'Keep Go' }));
      let dialog = await screen.findByRole('alertdialog', { name: 'Merge Golang into Go?' });
      expect(dialog.textContent).toContain('The 1 profile with Golang gets Go instead');
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(tag('Golang')!.active).toBe(true);

      await user.click(within(row).getByRole('button', { name: 'Keep Go' }));
      dialog = await screen.findByRole('alertdialog', { name: 'Merge Golang into Go?' });
      await user.click(within(dialog).getByRole('button', { name: 'Merge' }));
      expect(await screen.findByText('Merged Golang into Go')).toBeTruthy();
      expect(getDb().student_profiles[0]!.tag_ids).toContain(go);
    });

    it('keeps two tags apart when they are not the same', async () => {
      addSkill('Java');
      addSkill('JavaScript');
      const { user } = await open();
      const row = within(await list()).getByRole('listitem');
      expect(within(row).getByText('Skills · Shortened form')).toBeTruthy();
      await user.click(within(row).getByRole('button', { name: 'Not the same' }));
      expect(await screen.findByText('Java and JavaScript stay separate')).toBeTruthy();
      expect(await screen.findByText('No possible duplicates right now.')).toBeTruthy();
      expect(tag('Java')!.active && tag('JavaScript')!.active).toBe(true);
    });
  });
});
