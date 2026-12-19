import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ColDef } from 'ag-grid-community';
import { afterEach, describe, expect, it } from 'vitest';
import { DataGrid } from '@/components/DataGrid';

interface Person {
  id: number;
  name: string;
  role: string;
  score: number | null;
}

const PEOPLE: Person[] = [
  { id: 1, name: 'Asha', role: 'Student', score: 70 },
  { id: 2, name: 'Ravi', role: 'Mentor', score: null },
  { id: 3, name: 'Meera', role: 'Mentor', score: 90 },
  { id: 4, name: 'Tara', role: 'Student', score: 40 },
];

const COLUMNS: ColDef<Person>[] = [
  { colId: 'name', headerName: 'Name', field: 'name', lockVisible: true, filter: 'agTextColumnFilter' },
  { colId: 'role', headerName: 'Role', field: 'role', filter: 'agTextColumnFilter' },
  { colId: 'score', headerName: 'Score', field: 'score', filter: 'agNumberColumnFilter' },
  { colId: 'notes', headerName: 'Notes', valueGetter: () => '', hide: true },
];

function grid(props: Partial<Parameters<typeof DataGrid<Person>>[0]> = {}) {
  const user = userEvent.setup();
  render(<DataGrid rows={PEOPLE} columns={COLUMNS} label="People" noun="people" getRowId={(p) => String(p.id)} {...props} />);
  return user;
}
const region = () => screen.getByRole('region', { name: 'People' });
/** The names in the order the grid shows them. */
const names = () =>
  [...region().querySelectorAll('.ag-row')]
    .sort((a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')))
    .map((row) => row.querySelector('[col-id="name"]')!.textContent);
const headers = () => [...region().querySelectorAll('.ag-header-row-column [role="columnheader"]')].map((h) => h.textContent!.trim());

afterEach(() => window.localStorage.clear());

describe('the data grid', () => {
  it('shows every row, and sorts by a column when its header is clicked', async () => {
    const user = grid();
    await waitFor(() => expect(names()).toEqual(['Asha', 'Ravi', 'Meera', 'Tara']));
    expect(headers()).toEqual(['Name', 'Role', 'Score']); // Notes starts hidden.
    await user.click(within(region()).getByText('Score'));
    await waitFor(() => expect(names()).toEqual(['Ravi', 'Tara', 'Asha', 'Meera'])); // Up, missing first
    await user.click(within(region()).getByText('Score'));
    await waitFor(() => expect(names()).toEqual(['Meera', 'Asha', 'Tara', 'Ravi']));
    expect(Object.keys(window.localStorage).filter((key) => key.startsWith('mentor-connect.grid.'))).toEqual([]); // No storage key, so nothing kept
  });

  it('searches every column, counts the matches and clears the search', async () => {
    const user = grid();
    await waitFor(() => expect(names()).toHaveLength(4));
    await user.type(screen.getByRole('searchbox', { name: 'Search People' }), 'mentor');
    await waitFor(() => expect(names()).toEqual(['Ravi', 'Meera']));
    expect(screen.getByText('Showing 2 of 4 people')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Clear filters/ }));
    await waitFor(() => expect(names()).toHaveLength(4));
    expect(screen.getByText('4 people')).toBeTruthy();
  });

  it('pages long lists', async () => {
    grid({ pageSize: 2 });
    await waitFor(() => expect(names()).toHaveLength(2));
    expect(within(region()).getByText(/page size/i)).toBeTruthy();
  });

  it('shows, hides and moves columns from the chooser, keeps the choice, and resets it', async () => {
    const user = grid({ storageKey: 'people' });
    await waitFor(() => expect(headers()).toEqual(['Name', 'Role', 'Score']));
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    const dialog = screen.getByRole('dialog', { name: 'Columns' });
    expect((within(dialog).getByRole('checkbox', { name: 'Name' }) as HTMLButtonElement).disabled).toBe(true); // Always shown
    await user.click(within(dialog).getByRole('checkbox', { name: 'Notes' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Role' }));
    await user.click(within(dialog).getByRole('button', { name: 'Move Score up' }));
    await waitFor(() => expect(headers()).toEqual(['Name', 'Score', 'Notes']));
    const kept = JSON.parse(window.localStorage.getItem('mentor-connect.grid.people')!) as { colId: string; hide: boolean }[];
    expect(kept.map((c) => [c.colId, c.hide])).toEqual([
      ['name', false],
      ['score', false],
      ['role', true],
      ['notes', false],
    ]);
    await user.click(within(dialog).getByRole('button', { name: /Reset columns/ }));
    await waitFor(() => expect(headers()).toEqual(['Name', 'Role', 'Score']));
    expect(window.localStorage.getItem('mentor-connect.grid.people')).toBeNull();
  });

  it('moves a column down, but not past the end', async () => {
    const user = grid();
    await waitFor(() => expect(headers()).toEqual(['Name', 'Role', 'Score']));
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(screen.getByRole('button', { name: 'Move Name down' }));
    await waitFor(() => expect(headers()).toEqual(['Role', 'Name', 'Score']));
    expect((screen.getByRole('button', { name: 'Move Notes down' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('starts from a saved layout, and ignores a broken one', async () => {
    window.localStorage.setItem('mentor-connect.grid.people', JSON.stringify([{ colId: 'role' }, { colId: 'name' }, { colId: 'score', hide: true }]));
    const { unmount } = render(<DataGrid rows={PEOPLE} columns={COLUMNS} label="People" noun="people" getRowId={(p) => String(p.id)} storageKey="people" />);
    await waitFor(() => expect(headers()).toEqual(['Role', 'Name']));
    unmount();
    window.localStorage.setItem('mentor-connect.grid.people', '{broken');
    grid({ storageKey: 'people' });
    await waitFor(() => expect(headers()).toEqual(['Name', 'Role', 'Score']));
  });

  it('leaves sorting, filtering and search to the server for server-paged tables', async () => {
    const user = grid({ serverSide: true });
    await waitFor(() => expect(names()).toHaveLength(4));
    expect(screen.queryByRole('searchbox')).toBeNull();
    await user.click(within(region()).getByText('Score'));
    expect(names()).toEqual(['Asha', 'Ravi', 'Meera', 'Tara']);
    expect(screen.getByRole('button', { name: 'Columns' })).toBeTruthy();
  });
});
