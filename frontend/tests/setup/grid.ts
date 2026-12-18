import { screen } from '@testing-library/react';

/** The body rows of the AG Grid data grids inside `within` (the page by default), in the order they're shown. */
export function gridRows(within: ParentNode = document): HTMLElement[] {
  return [...within.querySelectorAll<HTMLElement>('.ag-row')].sort(
    (a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
  );
}

/** The grid row with a cell that starts with `text`. */
export function gridRowOf(text: string | RegExp): HTMLElement {
  const name = typeof text === 'string' ? new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) : text;
  return screen.getByRole('gridcell', { name }).closest('.ag-row') as HTMLElement;
}
