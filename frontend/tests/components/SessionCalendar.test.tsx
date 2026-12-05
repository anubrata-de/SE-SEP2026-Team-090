import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionCalendar } from '@/components/SessionCalendar';
import type { UpcomingSession } from '@/hooks/useUpcomingSessions';
import { mockApi } from '@/mocks';
import type { Mentorship, Session, SessionStatus } from '@/types';
import { seedUser, signIn } from '../setup/render';

// Wednesday 9 December 2026, 12:00 IST. Only Date is faked, so user-event's timers still run.
const NOW = new Date('2026-12-09T06:30:00Z');

let mentorship: Mentorship;
let template: Session;
let aarav: number;

beforeEach(async () => {
  await signIn('student');
  aarav = seedUser('Aarav Sen').id;
  mentorship = (await mockApi.listMentorships()).find((m) => m.mentor.name === 'Meera Iyer')!;
  template = (await mockApi.listSessions(mentorship.id))[0]!;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

let nextId = 100;
/** A session at this IST time, e.g. at('2026-12-10T10:00', 'PROPOSED', 'Meera'). */
function at(istTime: string, status: SessionStatus, by: 'Aarav' | 'Meera' = 'Meera'): UpcomingSession {
  const proposer = by === 'Aarav' ? mentorship.student : mentorship.mentor;
  return {
    mentorship,
    session: { ...template, id: nextId++, status, scheduled_at: new Date(`${istTime}:00+05:30`).toISOString(), proposed_by: proposer },
  };
}

const ITEMS = () => [
  at('2026-12-10T10:00', 'PROPOSED', 'Meera'), // needs Aarav
  at('2026-12-10T18:00', 'PROPOSED', 'Aarav'), // waiting for Meera
  at('2026-12-12T19:00', 'SCHEDULED'), // agreed
  at('2026-12-03T19:00', 'SCHEDULED'), // past, outcome not recorded: needs someone
  at('2026-12-02T19:00', 'COMPLETED'), // held
  at('2026-12-01T19:00', 'MISSED'),
  at('2026-12-04T19:00', 'DECLINED'), // never happened: left off the calendar
];

function show(items = ITEMS(), isPending = false) {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <SessionCalendar items={items} viewerId={aarav} isPending={isPending} />
    </MemoryRouter>,
  );
  return user;
}

const day = (date: RegExp) => screen.getByRole('button', { name: date });
const daySection = () => screen.getByRole('region', { name: /^Sessions on / });

describe('session calendar', () => {
  it('counts the month’s sessions and leaves out ones that never happened', () => {
    show();
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
    expect(screen.getByText('6 sessions this month')).toBeTruthy();
    expect(day(/^\w+,? 4 December$/)).toBeTruthy();
  });

  it('describes each day’s markers from the viewer’s side', () => {
    show();
    expect(day(/10 December: 2 sessions, 1 needs you, 1 waiting for them$/)).toBeTruthy();
    expect(day(/12 December: 1 session, 1 agreed$/)).toBeTruthy();
    expect(day(/3 December: 1 session, 1 needs you$/)).toBeTruthy();
    expect(day(/2 December: 1 session, 1 held$/)).toBeTruthy();
    expect(day(/1 December: 1 session, 1 missed$/)).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Colour key' })).getAllByRole('listitem')).toHaveLength(5);
  });

  it('opens on today, and jumps to the next day with sessions', async () => {
    const user = show();
    expect(day(/\s9 December$/).getAttribute('aria-current')).toBe('date');
    expect(within(daySection()).getByRole('heading', { name: 'Today, Wed 9 Dec' })).toBeTruthy();
    expect(within(daySection()).getByText('Nothing on this day.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Next: Thu 10 Dec' }));
    const links = within(daySection()).getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links[0]!.getAttribute('href')).toBe(`/mentorships/${mentorship.id}`);
    expect(links[0]!.textContent).toContain('Needs you');
    expect(links[1]!.textContent).toContain('Waiting for them');
    expect(links[0]!.textContent).toContain('With Meera Iyer');
  });

  it('has no "next" link after the last session', async () => {
    const user = show();
    await user.click(day(/12 December/));
    await user.click(day(/13 December$/));
    expect(within(daySection()).getByText('Nothing on this day.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Next:/ })).toBeNull();
  });

  it('changes month with the arrows and comes back with Today', async () => {
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'January 2027' })).toBeTruthy();
    expect(screen.getByText('0 sessions this month')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
  });

  it('switches month when a day from the neighbouring month is picked', async () => {
    const user = show();
    // December 2026 starts on a Tuesday, so the grid opens with Monday 30 November.
    await user.click(day(/30 November$/));
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeTruthy();
  });

  it('moves between days with the keyboard', async () => {
    const user = show();
    const pressed = () => screen.getAllByRole('button', { pressed: true })[0]!.getAttribute('aria-label');
    day(/\s9 December$/).focus();
    await user.keyboard('{ArrowRight}');
    expect(pressed()).toMatch(/10 December/);
    expect(document.activeElement).toBe(day(/10 December/));
    await user.keyboard('{ArrowDown}');
    expect(pressed()).toMatch(/17 December/);
    await user.keyboard('{ArrowUp}{ArrowLeft}');
    expect(pressed()).toMatch(/\s9 December/);
    await user.keyboard('{Home}');
    expect(pressed()).toMatch(/Monday,? 7 December/);
    await user.keyboard('{End}');
    expect(pressed()).toMatch(/Sunday,? 13 December/);
    await user.keyboard('{PageDown}');
    expect(screen.getByRole('heading', { name: 'January 2027' })).toBeTruthy();
    await user.keyboard('{PageUp}');
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
    await user.keyboard('a');
    expect(pressed()).toMatch(/13 December/);
  });

  it('counts one session in the singular', () => {
    show([at('2026-12-12T19:00', 'SCHEDULED')]);
    expect(screen.getByText('1 session this month')).toBeTruthy();
  });

  it('shows a placeholder while sessions load', () => {
    show([], true);
    expect(screen.getByText('Loading sessions…')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
