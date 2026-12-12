import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FloatingInfo } from '@/pages/auth/components/FloatingInfo';

const SHOW_FOR = 5000;

function setup() {
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  render(
    <>
      <button type="button">Elsewhere</button>
      <FloatingInfo title="Which account to use" showFor={SHOW_FOR}>
        Use your IITM email. <a href="#more">More</a>
      </FloatingInfo>
    </>,
  );
  return {
    user,
    button: screen.getByRole('button', { name: 'Which account to use' }),
    notice: screen.getByText(/Use your IITM email/),
  };
}

const expanded = (button: HTMLElement) => button.getAttribute('aria-expanded');

const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  // shouldAdvanceTime: Testing Library waits on a real setTimeout after each user action. The few
  // milliseconds that adds are nothing next to SHOW_FOR.
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('FloatingInfo', () => {
  it('shows the notice on load, then folds it into the button', () => {
    const { button, notice } = setup();
    expect(expanded(button)).toBe('true');
    expect(button.getAttribute('aria-controls')).toBe(notice.parentElement!.id);
    wait(SHOW_FOR - 1);
    expect(expanded(button)).toBe('true');
    wait(1);
    expect(expanded(button)).toBe('false');
  });

  it('stays open while the pointer is on it, and folds once the pointer leaves', async () => {
    const { user, button, notice } = setup();
    await user.hover(notice);
    wait(SHOW_FOR * 2);
    expect(expanded(button)).toBe('true');
    await user.unhover(notice);
    wait(SHOW_FOR);
    expect(expanded(button)).toBe('false');
  });

  it('stays open while focus is inside it, and folds once focus leaves', async () => {
    const { user, button } = setup();
    await user.tab(); // "Elsewhere"
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.tab(); // The link in the notice: focus is still inside.
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'More' }));
    wait(SHOW_FOR * 2);
    expect(expanded(button)).toBe('true');
    await user.tab(); // Out of the page.
    wait(SHOW_FOR);
    expect(expanded(button)).toBe('false');
  });

  it('opens again from the button, and then stays open until closed', async () => {
    const { user, button } = setup();
    wait(SHOW_FOR);
    await user.click(button);
    expect(expanded(button)).toBe('true');
    wait(SHOW_FOR * 2);
    expect(expanded(button)).toBe('true');
    await user.click(button);
    expect(expanded(button)).toBe('false');
  });

  it('closes on Escape and on a click elsewhere, but not on a click inside', async () => {
    const { user, button, notice } = setup();
    await user.keyboard('{Escape}');
    expect(expanded(button)).toBe('false');
    await user.click(button);
    await user.click(notice);
    expect(expanded(button)).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(expanded(button)).toBe('false');
  });
});
