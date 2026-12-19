import type { ColumnState } from 'ag-grid-community';

/** Each grid's column order, widths, visibility and sort, kept in this browser. */
const PREFIX = 'mentor-connect.grid.';

/** The saved column state, or null if there's none, it's broken or storage is off, so the grid starts from its default. */
export function readGridLayout(key: string | undefined): ColumnState[] | null {
  if (!key) return null;
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(PREFIX + key) ?? 'null');
    return Array.isArray(saved) ? saved.filter((item): item is ColumnState => typeof item?.colId === 'string') : null;
  } catch {
    return null;
  }
}

/** Saves the column state, or forgets it with null so the grid's default applies again. */
export function writeGridLayout(key: string | undefined, state: ColumnState[] | null): void {
  if (!key) return;
  try {
    if (state) window.localStorage.setItem(PREFIX + key, JSON.stringify(state));
    else window.localStorage.removeItem(PREFIX + key);
  } catch {
    // Storage is off: the layout lasts until the page is left.
  }
}
