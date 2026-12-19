import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/errors';
import { mockApi } from '@/mocks';
import type { ActivityInsight, PerformanceInsight } from '@/types';
import { choose, heading, renderApp, signIn } from '../../setup/render';
import { gridRows } from '../../setup/grid';

// Kept before any test replaces them, to build variations of the real answers.
const real = { getPerformance: mockApi.getPerformance, getMentorLoad: mockApi.getMentorLoad };

async function open() {
  const view = await renderApp('/admin', 'admin');
  await heading(/Insights/);
  await screen.findByRole('list', { name: 'Request funnel' });
  return view;
}

/** A stat card's label, which also holds its tone label. Stat cards come first on the page. */
const stat = (label: string) => screen.getAllByText(label)[0]!;
const items = (list: string) => within(screen.getByRole('list', { name: list })).getAllByRole('listitem');

describe('admin insights', () => {
  it('judges the headline numbers against the health bands', async () => {
    await open();
    expect(within(stat('Accepted')).getByText('On track')).toBeTruthy(); // 42 of 62 accepted
    expect(screen.getByText('68%')).toBeTruthy();
    expect(screen.getByText('42 requests')).toBeTruthy();
    await waitFor(() => expect(within(stat('Median reply')).getByText('On track')).toBeTruthy());
    await waitFor(() => expect(within(stat('Average rating')).getByText('Watch')).toBeTruthy());
    expect(screen.getByText('from 72 ratings')).toBeTruthy();
  });

  it('shows the funnel as shares of the requests sent', async () => {
    await open();
    expect(items('Request funnel').map((li) => li.textContent)).toEqual([
      'Requests sent62',
      'Accepted42 · 68%',
      'First agreed session36 · 58%',
      'Continued after first29 · 47%',
    ]);
    expect(screen.getByText(/^Of the 62 requests: 7 pending, 42 accepted, 5 declined/)).toBeTruthy();
  });

  it('shows only the share of requests sent when hovering a funnel bar', async () => {
    const { user } = await open();
    await user.hover(within(screen.getByRole('list', { name: 'Request funnel' })).getByText('Continued after first'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('47%'); // 29 of 62
  });

  it('shows 0% on hover when no requests have been sent', async () => {
    await signIn('admin');
    const funnel = await mockApi.getFunnel({ period: 'all' });
    vi.spyOn(mockApi, 'getFunnel').mockResolvedValue({ ...funnel, requests: 0, accepted: 0, first_session: 0, continued: 0 });
    const { user } = await open();
    await user.hover(within(screen.getByRole('list', { name: 'Request funnel' })).getByText('Accepted'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('0%');
  });

  it('shows only the share of all replies when hovering a reply-time bar', async () => {
    const { user } = await open();
    await user.hover(within(await screen.findByRole('list', { name: 'Reply times' })).getByText('1 to 3 days'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('73%'); // 37 of 51
  });

  it('reloads for another period', async () => {
    const funnel = vi.spyOn(mockApi, 'getFunnel');
    const { user } = await open();
    await choose(user, 'Period', 'Last 30 days');
    await waitFor(() => expect(funnel).toHaveBeenCalledWith({ period: '30d' }));
  });
});

describe('CSV export', () => {
  const urls = { create: vi.fn(() => 'blob:insights'), revoke: vi.fn() };
  afterEach(() => {
    // jsdom has no object URLs; these are added per test.
    delete (URL as unknown as Record<string, unknown>).createObjectURL;
    delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
  });

  it('downloads the chosen period as a CSV file', async () => {
    Object.assign(URL, { createObjectURL: urls.create, revokeObjectURL: urls.revoke });
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Export CSV/ }));
    expect(await screen.findByText('Insights exported as CSV')).toBeTruthy();
    expect(downloads).toEqual(['mentor-connect-insights-all.csv']);
    expect(urls.revoke).toHaveBeenCalledWith('blob:insights');
  });

  it('shows the error when the export fails', async () => {
    vi.spyOn(mockApi, 'exportInsightsCsv').mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'Only admins can export.'));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Export CSV/ }));
    expect(await screen.findByText('Only admins can export.')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Export CSV/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('load, reply times, demand and feedback', () => {
  it('shows six mentors on a narrow screen, and all of them in a dialog', async () => {
    const { user } = await open();
    const table = within(screen.getByRole('columnheader', { name: 'Places used' }).closest('table')!);
    expect(await table.findAllByRole('row')).toHaveLength(7); // header + 6
    await user.click(screen.getByRole('button', { name: 'Show all 24 mentors' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mentor load' });
    await waitFor(() => expect(gridRows(dialog)).toHaveLength(24));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows reply times, with expired requests as their own bar', async () => {
    await open();
    expect(await screen.findByText('2.0 days')).toBeTruthy();
    expect(items('Reply times').map((li) => li.textContent)).toEqual(['Under 1 day5', '1 to 3 days37', '3 to 7 days5', 'No reply, expired4']);
  });

  it('says when nobody has replied yet', async () => {
    vi.spyOn(mockApi, 'getResponseTimes').mockResolvedValue({ median_days: null, buckets: [] });
    await open();
    expect(await screen.findByText('no replies yet')).toBeTruthy();
    expect(within(stat('Median reply').parentElement!).getByText('–')).toBeTruthy();
  });

  it('lists topics students want that no mentor with room covers', async () => {
    await open();
    expect(await screen.findByText('14 students · no mentors')).toBeTruthy();
    expect(screen.getByText('Quantitative finance')).toBeTruthy();
  });

  it('words a single student and a single full mentor', async () => {
    vi.spyOn(mockApi, 'getUnmetDemand').mockResolvedValue([
      { tag: { id: 1, name: 'Job', type: 'PATHWAY', active: true }, students: 1, mentors_total: 1, mentors_with_room: 0 },
      { tag: { id: 2, name: 'Finance', type: 'DOMAIN', active: true }, students: 3, mentors_total: 2, mentors_with_room: 0 },
    ]);
    await open();
    expect(await screen.findByText('1 student · 1 mentor, all full')).toBeTruthy();
    expect(screen.getByText('3 students · 2 mentors, all full')).toBeTruthy();
    expect(screen.getByText('Pathway')).toBeTruthy();
  });

  it('says when every topic has a mentor with room', async () => {
    vi.spyOn(mockApi, 'getUnmetDemand').mockResolvedValue([]);
    await open();
    expect(await screen.findByText('Every topic students list has at least one mentor with room.')).toBeTruthy();
  });

  it('shows the rating distribution and flags stale mentorships (D-08)', async () => {
    await open();
    await screen.findByRole('list', { name: 'Rating distribution' });
    expect(items('Rating distribution').map((li) => li.textContent)).toEqual(['5 · very useful43', '413', '35', '28', '1 · not useful3']);
    expect(await screen.findByText('1 mentorship has gone quiet: no messages or sessions in the last 60 days (D-08).')).toBeTruthy();
  });

  it('words several stale mentorships', async () => {
    await signIn('admin');
    const load = await real.getMentorLoad();
    vi.spyOn(mockApi, 'getMentorLoad').mockResolvedValue({ ...load, stale_mentorships: 2 });
    await open();
    expect(await screen.findByText('2 mentorships have gone quiet: no messages or sessions in the last 60 days (D-08).')).toBeTruthy();
  });

  it("uses the admin's stale setting, and leaves the number out if settings don't load", async () => {
    await signIn('admin');
    const settings = await mockApi.getSettings();
    const getSettings = vi.spyOn(mockApi, 'getSettings').mockResolvedValue({ ...settings, stale_flag_days: 45 });
    const first = await open();
    expect(await screen.findByText('1 mentorship has gone quiet: no messages or sessions in the last 45 days (D-08).')).toBeTruthy();
    first.unmount();

    getSettings.mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'Only admins can see settings.'));
    await open();
    expect(await screen.findByText('1 mentorship has gone quiet: no recent messages or sessions (D-08).')).toBeTruthy();
  });

  it('says nothing about stale mentorships when there are none', async () => {
    await signIn('admin');
    const load = await real.getMentorLoad();
    vi.spyOn(mockApi, 'getMentorLoad').mockResolvedValue({ ...load, stale_mentorships: 0 });
    await open();
    await screen.findByRole('button', { name: 'Show all 24 mentors' });
    expect(screen.queryByText(/gone quiet/)).toBeNull();
  });

  it('shows dashes when no feedback has been given', async () => {
    vi.spyOn(mockApi, 'getFeedbackInsights').mockResolvedValue({ count: 0, average: null, distribution: [] });
    await open();
    await screen.findByText('Session feedback');
    await waitFor(() => expect(within(stat('Average rating').parentElement!).getByText('–')).toBeTruthy());
  });
});

describe('mentor load beside the other cards (lg and up)', () => {
  const WIDE = '(min-width: 1024px)';
  let wide = true;
  let roomHeight = 500;
  let mediaChange = () => {};
  const observed: { el: Element; callback: ResizeObserverCallback }[] = [];
  const resize = () => act(() => observed.forEach(({ callback }) => callback([], {} as ResizeObserver)));
  const loadRows = () => within(screen.getByRole('columnheader', { name: 'Places used' }).closest('table')!).getAllByRole('row');

  beforeEach(() => {
    wide = true;
    roomHeight = 500;
    observed.length = 0;
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          get matches() {
            return query === WIDE && wide;
          },
          media: query,
          addEventListener: (_type: string, listener: () => void) => {
            if (query === WIDE) mediaChange = listener;
          },
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }
        observe(el: Element) {
          observed.push({ el, callback: this.callback });
        }
        unobserve() {}
        disconnect() {}
      },
    );
    // jsdom lays nothing out. Here the table header is 40px, each row 50px, and the card has roomHeight for its table.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'THEAD' ? 40 : this.tagName === 'TR' ? 50 : 0;
    });
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      return observed.some((o) => o.el === this) ? roomHeight : 0;
    });
  });

  it('shows as many whole rows as fit, and all of them once there is room', async () => {
    await open();
    await waitFor(() => expect(loadRows()).toHaveLength(10)); // header + 9: (500 - 40) / 50
    expect(screen.getByRole('button', { name: 'Show all 24 mentors' })).toBeTruthy();
    roomHeight = 2000;
    resize();
    expect(loadRows()).toHaveLength(25);
    expect(screen.queryByRole('button', { name: 'Show all 24 mentors' })).toBeNull();
  });

  it('goes back to six rows when the window narrows', async () => {
    await open();
    await waitFor(() => expect(loadRows()).toHaveLength(10));
    wide = false;
    act(() => mediaChange());
    expect(loadRows()).toHaveLength(7);
  });

  it('has nothing to measure, and nothing to show all of, without mentors', async () => {
    vi.spyOn(mockApi, 'getMentorLoad').mockResolvedValue({ rows: [], stale_mentorships: 0 });
    await open();
    await waitFor(() => expect(loadRows()).toHaveLength(1)); // the header only
    expect(screen.queryByRole('button', { name: /^Show all \d+ mentors$/ })).toBeNull();
  });
});

describe("who's doing well, and who needs support", () => {
  it('opens on the students tab, with mentors second', async () => {
    await open();
    await screen.findByRole('group', { name: 'Filter students by band' });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent!.replace(/[\d\s]+$/, ''))).toEqual(['Students', 'Mentors']);
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
  });

  it('counts the highlighted bands on each tab and filters by band', async () => {
    const { user } = await open();
    const mentorsTab = await screen.findByRole('tab', { name: /^Mentors/ });
    expect(within(mentorsTab).getByLabelText('4 high')).toBeTruthy();
    expect(within(mentorsTab).getByLabelText('2 needs support')).toBeTruthy();
    await user.click(mentorsTab);
    const filter = screen.getByRole('group', { name: 'Filter mentors by band' });
    expect(within(filter).getByRole('button', { name: /^All\s*30$/ }).getAttribute('aria-pressed')).toBe('true');
    await user.click(within(filter).getByRole('button', { name: /^Needs support\s*2$/ }));
    const rows = gridRows(screen.getByRole('tabpanel'));
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.textContent!.includes('Needs support'))).toBe(true);
  });

  it('shows eight rows a page, with a pager for the rest', async () => {
    const { user } = await open();
    await user.click(await screen.findByRole('tab', { name: /^Mentors/ }));
    const panel = screen.getByRole('tabpanel');
    await waitFor(() => expect(gridRows(panel)).toHaveLength(8));
    await user.click(within(panel).getByRole('button', { name: 'Go to next page' }));
    await waitFor(() => expect(panel.querySelector('.ag-paging-row-summary-panel')!.textContent).toMatch(/9\s*to\s*16\s*of\s*30/));
    expect(gridRows(panel)).toHaveLength(8);
    await user.click(within(panel).getByRole('button', { name: 'Go to last page' }));
    await waitFor(() => expect(gridRows(panel)).toHaveLength(6));
  });

  it('lists students, and says how many have no mentorship yet', async () => {
    const { user } = await open();
    await user.click(await screen.findByRole('tab', { name: /^Students/ }));
    expect(screen.getByRole('group', { name: 'Filter students by band' })).toBeTruthy();
    expect(screen.getByText("27 verified students without a mentorship yet aren't listed.")).toBeTruthy();
  });

  it('shows each measure, or says there is none yet', async () => {
    await signIn('admin');
    const base = await real.getPerformance({ period: 'all' });
    const m = base.mentors[0]!;
    const s = base.students[0]!;
    const crafted: PerformanceInsight = {
      mentors: [
        { ...m, mentor: { ...m.mentor, name: 'Mentor Judged' }, band: 'HIGH', rating: { average: 4.7, count: 3, min_count: 3 }, reply_rate: 1, requests_answered: 3, requests_expired: 0, median_reply_days: 2.4, sessions_missed: 0 },
        { ...m, mentor: { ...m.mentor, id: -2, name: 'Mentor New' }, band: 'NEW', rating: { average: null, count: 0, min_count: 3 }, reply_rate: null, median_reply_days: null, sessions_completed: 0, sessions_missed: 0 },
        { ...m, mentor: { ...m.mentor, id: -3, name: 'Mentor Early' }, band: 'LOW', rating: { average: null, count: 1, min_count: 3 }, reply_rate: 0.5, requests_answered: 1, requests_expired: 1, median_reply_days: null, sessions_missed: 2 },
      ],
      students: [
        { ...s, student: { ...s.student, name: 'Student None' }, band: 'NEW', attendance: null, sessions_completed: 0, sessions_missed: 0, feedback_given: 0 },
        { ...s, student: { ...s.student, id: -2, name: 'Student Some' }, band: 'STEADY', attendance: 0.75, sessions_completed: 3, sessions_missed: 1, feedback_given: 2 },
      ],
      students_without_mentorship: 1,
    };
    vi.spyOn(mockApi, 'getPerformance').mockResolvedValue(crafted);
    const { user } = await open();
    const rowOf = (name: string) => screen.getByText(name).closest('.ag-row') as HTMLElement;
    await user.click(await screen.findByRole('tab', { name: /^Mentors/ }));
    await screen.findByText('Mentor Judged');
    expect(rowOf('Mentor Judged').textContent).toContain('4.7 · 3');
    expect(rowOf('Mentor Judged').textContent).toContain('100% · 3 of 3');
    expect(rowOf('Mentor Judged').textContent).toContain('median 2.4 days');
    expect(within(rowOf('Mentor New')).getAllByText('None yet')).toHaveLength(2);
    expect(rowOf('Mentor Early').textContent).toContain('1 of 3 needed');
    expect(rowOf('Mentor Early').textContent).toContain('50% · 1 of 2');
    expect(within(rowOf('Mentor Early')).getByText('2 missed')).toBeTruthy();

    // No steady mentors in this data.
    await user.click(within(screen.getByRole('group', { name: 'Filter mentors by band' })).getByRole('button', { name: /^Steady/ }));
    expect(screen.getByText('No mentors in this band for the period.')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: /^Students/ }));
    expect(within(rowOf('Student None')).getAllByText('–').length).toBeGreaterThan(0); // No feedback to count yet
    expect(rowOf('Student Some').textContent).toContain('2 of 3');
    expect(rowOf('Student Some').textContent).toContain('75% · 3 of 4');
    expect(screen.getByText("1 verified student without a mentorship yet isn't listed.")).toBeTruthy();
  });

  it("shows each student's Progress Index, its trend and any needs-help flags", async () => {
    await signIn('admin');
    const base = await real.getPerformance({ period: 'all' });
    const s = base.students[0]!;
    const parts = { attendance: 0.5, rating: null, engagement: 0.2, initiative: 0.4 };
    const crafted: PerformanceInsight = {
      ...base,
      students: [
        {
          ...s,
          student: { ...s.student, name: 'Student Flagged' },
          band: 'LOW',
          reasons: [
            'No session for 45 days, long for them (usually one every 14 days)',
            'Less active than their usual for several weeks',
            'Attended 6 of 6 agreed sessions',
          ],
          progress: { index: 58, trend: 'DOWN', flags: ['OVERDUE_SESSION', 'ACTIVITY_DROPPING'], ...parts },
        },
        { ...s, student: { ...s.student, id: -2, name: 'Student Rising' }, band: 'HIGH', progress: { index: 81, trend: 'UP', flags: [], ...parts } },
        { ...s, student: { ...s.student, id: -3, name: 'Student New' }, band: 'NEW', progress: { index: null, trend: null, flags: [], ...parts } },
      ],
    };
    vi.spyOn(mockApi, 'getPerformance').mockResolvedValue(crafted);
    const { user } = await open();
    const rowOf = (name: string) => screen.getByText(name).closest('.ag-row') as HTMLElement;
    await screen.findByText('Student Flagged');
    expect(screen.getByRole('columnheader', { name: 'Progress' })).toBeTruthy();

    const flagged = rowOf('Student Flagged');
    expect(within(flagged).getByRole('img', { name: 'Needs support: overdue session, activity dropping' })).toBeTruthy(); // An icon, named on hover
    expect(within(flagged).queryByText('Needs support')).toBeNull();
    expect(within(flagged).getByText('58')).toBeTruthy();
    const flags = within(flagged).getByRole('list', { name: 'Needs help with' });
    expect(within(flags).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Overdue session', 'Activity dropping']);
    // The columns show the facts, so they aren't repeated under the name.
    expect(flagged.textContent).not.toContain('Attended 6 of 6 agreed sessions');

    const rising = rowOf('Student Rising');
    expect(within(rising).getByText('81')).toBeTruthy();
    expect(within(rising).getByRole('img', { name: 'High' })).toBeTruthy();
    expect(within(rising).queryByRole('list', { name: 'Needs help with' })).toBeNull();

    const fresh = rowOf('Student New');
    expect(within(fresh).getByRole('img', { name: 'Not enough data' })).toBeTruthy();
    expect(within(fresh).getByText('No score yet')).toBeTruthy();
    expect(screen.getByText(/^Progress is a score out of 100/)).toBeTruthy();

    // Attendance counts for 0.36 of the 0.73 there is without a rating: 0.36 × 50 / 0.73 = 24.7.
    await user.click(within(flagged).getByRole('button', { name: /^Student Flagged: 58 out of 100/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Student Flagged: 58 out of 100' });
    expect(within(dialog).getByRole('row', { name: /^Attendance.* 50% 49% 24\.7$/ })).toBeTruthy();
    expect(within(dialog).getByRole('row', { name: /^Mentor rating.* Needs 3 ratings, so left out$/ })).toBeTruthy();
    const why = within(dialog).getByRole('list', { name: 'Why they need support' });
    expect(within(why).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Overdue sessionNo session for 45 days, long for them (usually one every 14 days)',
      'Activity droppingLess active than their usual for several weeks',
    ]);
    expect(within(dialog).getByText('Attended 6 of 6 agreed sessions')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    await user.click(within(rowOf('Student New')).getByRole('button', { name: /^Student New: no score yet/ }));
    dialog = await screen.findByRole('dialog', { name: 'Student New: no score yet' });
    expect(within(dialog).getByText('There is no score until an agreed session is due.')).toBeTruthy();
    expect(within(dialog).queryByRole('table')).toBeNull();
  });
});

describe('the performance columns', () => {
  afterEach(() => window.localStorage.clear()); // Each grid keeps its columns in this browser.

  /** The text of one column, from the top row down. */
  const column = (id: string) => gridRows(screen.getByRole('tabpanel')).map((row) => row.querySelector(`[col-id="${id}"]`)?.textContent);

  it('sorts mentors by band, the highlighted ones first', async () => {
    const { user } = await open();
    await user.click(await screen.findByRole('tab', { name: /^Mentors/ }));
    await user.click(await screen.findByText('Band', { selector: '.ag-header-cell-text' }));
    await waitFor(() => expect(column('band')).toEqual([...Array(4).fill('High'), ...Array(2).fill('Needs support'), ...Array(2).fill('Steady')]));
    await user.click(screen.getByText('Band', { selector: '.ag-header-cell-text' }));
    await waitFor(() => expect(new Set(column('band'))).toEqual(new Set(['Not enough data'])));
  });

  it("draws each student's last 30 days, and names the band's icon on hover", async () => {
    await signIn('admin');
    const base = await real.getPerformance({ period: 'all' });
    const s = base.students[0]!;
    expect(s.recent_activity).toHaveLength(30);
    const days = Array.from({ length: 30 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 10, 13 + i)).toISOString().slice(0, 10), // 13 Nov to 12 Dec
      count: i === 15 ? 4 : i === 28 ? 1 : 0,
    }));
    vi.spyOn(mockApi, 'getPerformance').mockResolvedValue({
      ...base,
      students: [
        { ...s, student: { ...s.student, name: 'Student Busy' }, band: 'HIGH', recent_activity: days },
        { ...s, student: { ...s.student, id: -2, name: 'Student Quiet' }, recent_activity: days.map((day) => ({ ...day, count: 0 })) },
      ],
    });
    const { user } = await open();
    const rowOf = (name: string) => screen.getByText(name).closest('.ag-row') as HTMLElement;
    await screen.findByText('Student Busy');
    expect(within(rowOf('Student Quiet')).getByText('No activity')).toBeTruthy();
    const line = within(rowOf('Student Busy')).getByRole('img', { name: '5 actions in the last 30 days' });
    const tooltip = () => document.querySelector('[data-radix-popper-content-wrapper]')?.textContent ?? '';
    await user.hover(within(line).getAllByTestId('point')[15]!);
    await waitFor(() => expect(tooltip()).toContain('4 actions · Sat 28 Nov'));
    await user.unhover(line);
    await waitFor(() => expect(tooltip()).toBe(''));
    await user.hover(within(rowOf('Student Busy')).getByRole('img', { name: 'High' }));
    await waitFor(() => expect(tooltip()).toContain('High'));

    // The breakdown has the same line, which the arrow keys read.
    await user.click(screen.getByRole('button', { name: /^Student Busy:/ }));
    const dialog = await screen.findByRole('dialog');
    expect(document.activeElement).toBe(dialog); // Not the chart, which would open its tooltip.
    act(() => within(dialog).getByRole('group', { name: /^Activity, last 30 days/ }).focus());
    await user.keyboard('{ArrowLeft}');
    expect(within(dialog).getByText('1 action, Fri 11 Dec')).toBeTruthy();
  });

  it('keeps more detail in columns that start hidden', async () => {
    await signIn('admin');
    const base = await real.getPerformance({ period: 'all' });
    const [m, s] = [base.mentors[0]!, base.students[0]!];
    const none = { attendance: 0.6, rating: null, engagement: null, initiative: null };
    vi.spyOn(mockApi, 'getPerformance').mockResolvedValue({
      ...base,
      mentors: [
        { ...m, median_reply_days: 2.44 },
        { ...m, mentor: { ...m.mentor, id: -2, name: 'Mentor New' }, median_reply_days: null },
      ],
      students: [
        { ...s, band: 'LOW', progress: { index: 42, trend: 'DOWN', flags: [], ...none, engagement: 0.254, initiative: 0.5 } },
        { ...s, student: { ...s.student, id: -2, name: 'Student New' }, band: 'NEW', progress: { index: 60, trend: null, flags: [], ...none } },
      ],
    });
    const { user } = await open();
    const show = async (...names: string[]) => {
      await user.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: 'Columns' }));
      const dialog = await screen.findByRole('dialog', { name: 'Columns' });
      for (const name of names) await user.click(within(dialog).getByRole('checkbox', { name }));
      await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    };
    await screen.findByText('Student New');
    await show('Trend', 'Engagement', 'Initiative');
    await waitFor(() => expect(column('trend')).toEqual(['Less active than a month ago', '']));
    expect(column('engagement')).toEqual(['25%', '–']);
    expect(column('initiative')).toEqual(['50%', '–']);

    // Under 50 is enough for Needs support, with nothing flagged. Too little to judge says what it takes.
    await user.click(screen.getByRole('button', { name: new RegExp(`^${s.student.name}: 42 out of 100`) }));
    expect(within(await screen.findByRole('dialog')).getByText('Needs support: under 50.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: /^Student New: 60 out of 100/ }));
    expect(within(await screen.findByRole('dialog')).getByText(/^An early number, not judged yet\. That takes 4 due sessions/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('tab', { name: /^Mentors/ }));
    await screen.findByText('Mentor New');
    await show('Median reply (days)');
    await waitFor(() => expect(column('median_reply_days')).toEqual(['2.4', '–']));
  });
});

describe('activity (D-16)', () => {
  const dayAt = (i: number) => new Date(Date.UTC(2026, 10, 13 + i)).toISOString().slice(0, 10); // 13 Nov to 12 Dec
  const ACTIVITY: ActivityInsight = {
    // The busiest day is the 16th, Sat 28 Nov, with 7; the last two have 2 and 1.
    student_sign_ins: Array.from({ length: 30 }, (_, i) => ({ date: dayAt(i), count: i === 15 ? 7 : i % 3 })),
    students_signed_in: 12,
    students_total: 40,
    weeks: Array.from({ length: 12 }, (_, i) => ({
      week_start: new Date(Date.UTC(2026, 8, 21 + 7 * i)).toISOString().slice(0, 10), // Mondays, 21 Sept to 7 Dec
      sign_ups: i,
      verified: 1,
      requests: 2,
      sessions: i === 11 ? 1 : 0,
    })),
  };

  async function openActivity(activity: ActivityInsight = ACTIVITY) {
    vi.spyOn(mockApi, 'getActivity').mockResolvedValue(activity);
    const view = await open();
    await screen.findByRole('group', { name: /^Students signing in each day/ });
    return view;
  }
  const chart = (title: string) => screen.getByRole('group', { name: new RegExp(`^${title}`) });
  const columns = (title: string) => within(chart(title)).getAllByTestId('column');
  /** What a screen reader hears about the column in focus or under the pointer. */
  const spoken = () => document.querySelector('[aria-live="polite"].sr-only:not(:empty)')?.textContent ?? '';
  const sentence = (text: string) => screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === text);

  it('says how many students signed in, and charts them day by day', async () => {
    await openActivity();
    expect(sentence('12 of 40 students signed in during the last 30 days (30%).')).toBeTruthy();
    expect(columns('Students signing in each day')).toHaveLength(30);
    const daily = within(chart('Students signing in each day').parentElement!);
    expect(daily.getByText('7')).toBeTruthy(); // The busiest day is labelled.
    expect(daily.getByText('5')).toBeTruthy(); // The axis goes 0, 5, 10.
    expect(screen.getByText('13 Nov')).toBeTruthy();
    expect(screen.getByText('12 Dec')).toBeTruthy();
  });

  it('shows a column\'s count in a tooltip while pointing at it', async () => {
    const { user } = await openActivity();
    await user.hover(columns('Students signing in each day')[15]!);
    await waitFor(() => expect(document.querySelector('[data-radix-popper-content-wrapper]')?.textContent).toContain('7 students · Sat 28 Nov'));
    expect(spoken()).toBe('7 students, Sat 28 Nov');
    await user.unhover(chart('Students signing in each day'));
    await waitFor(() => expect(spoken()).toBe(''));
  });

  it('reads the columns one by one with the arrow keys', async () => {
    const { user } = await openActivity();
    act(() => chart('Students signing in each day').focus());
    expect(spoken()).toBe('2 students, Sat 12 Dec'); // Today first.
    await user.keyboard('{ArrowLeft}');
    expect(spoken()).toBe('1 student, Fri 11 Dec');
    await user.keyboard('{Home}');
    expect(spoken()).toBe('0 students, Fri 13 Nov');
    await user.keyboard('{ArrowLeft}a');
    expect(spoken()).toBe('0 students, Fri 13 Nov');
    await user.keyboard('{End}{ArrowRight}');
    expect(spoken()).toBe('2 students, Sat 12 Dec');
    act(() => chart('Students signing in each day').blur());
    expect(spoken()).toBe('');
  });

  it('totals each weekly count over the 12 weeks, and names the weeks', async () => {
    const { user } = await openActivity();
    const total = (title: string) => within(chart(title).parentElement!).getByText('in 12 weeks').parentElement!.textContent;
    expect(total('Sign-ups')).toBe('66in 12 weeks');
    expect(total('Verified')).toBe('12in 12 weeks');
    expect(total('Requests sent')).toBe('24in 12 weeks');
    expect(total('Agreed sessions')).toBe('1in 12 weeks');
    const weeks = within(chart('Agreed sessions')).getAllByTestId('point');
    expect(weeks).toHaveLength(12);
    await user.hover(weeks[11]!);
    await waitFor(() => expect(spoken()).toBe('1 session, This week so far'));
    await user.hover(weeks[0]!);
    await waitFor(() => expect(spoken()).toBe('0 sessions, Week of 21 Sept'));
  });

  it('gives no share when there are no student accounts, and copes with no days at all', async () => {
    await openActivity({ ...ACTIVITY, students_signed_in: 0, students_total: 0, student_sign_ins: [] });
    expect(sentence('0 of 0 students signed in during the last 30 days.')).toBeTruthy();
    expect(within(chart('Students signing in each day')).queryAllByTestId('column')).toHaveLength(0);
  });

  it('shows every number as tables', async () => {
    const { user } = await openActivity();
    await user.click(screen.getByRole('button', { name: 'Show the numbers as tables' }));
    const dialog = await screen.findByRole('dialog', { name: 'Activity' });
    const [weekly, daily] = within(dialog).getAllByRole('table');
    expect(within(weekly!).getAllByRole('row')).toHaveLength(13);
    expect(within(weekly!).getAllByRole('row')[12]!.textContent).toBe('7 Dec (so far)11121');
    expect(within(daily!).getAllByRole('row')).toHaveLength(31);
    expect(within(daily!).getAllByRole('row')[16]!.textContent).toBe('Sat 28 Nov7');
  });
});
