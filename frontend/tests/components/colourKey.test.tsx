import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FoldingColourKey, KEY_SHOWN_MS } from '@/components/Dashboard';

const key = () => screen.getByRole('list', { name: 'Colour key', hidden: true });
const shown = () => !key().classList.contains('hidden');
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("the dashboards' colour key", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows for a few seconds, then folds into a dot that opens it again', () => {
    render(<FoldingColourKey />);
    expect(shown()).toBe(true);
    expect(screen.getByRole('button', { name: 'Hide the colour key' }).getAttribute('aria-expanded')).toBe('true');

    wait(KEY_SHOWN_MS);
    expect(shown()).toBe(false);
    const dot = screen.getByRole('button', { name: 'Show the colour key' });
    expect(dot.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(dot);
    expect(shown()).toBe(true);
    // Opened by hand: it stays open.
    wait(KEY_SHOWN_MS * 2);
    expect(shown()).toBe(true);

    // Clicking anywhere on the open key folds it.
    fireEvent.click(key());
    expect(shown()).toBe(false);
  });

  it('stays open while the pointer is on it', () => {
    const { container } = render(<FoldingColourKey />);
    const pill = container.firstElementChild!;
    fireEvent.mouseEnter(pill);
    wait(KEY_SHOWN_MS * 2);
    expect(shown()).toBe(true);
    fireEvent.mouseLeave(pill);
    wait(KEY_SHOWN_MS);
    expect(shown()).toBe(false);
  });
});
