import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/errors';
import { mockApi } from '@/mocks';
import type { PerformanceInsight } from '@/types';
import { choose, heading, renderApp, signIn } from '../../setup/render';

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
    expect(within(stat('Accepted')).getByText('Watch')).toBeTruthy(); // 19 of 39 accepted, just under 50%
    expect(screen.getByText('49%')).toBeTruthy();
    expect(screen.getByText('19 requests')).toBeTruthy();
    await waitFor(() => expect(within(stat('Median reply')).getByText('On track')).toBeTruthy());
    await waitFor(() => expect(within(stat('Average rating')).getByText('Watch')).toBeTruthy());
    expect(screen.getByText('from 33 ratings')).toBeTruthy();
  });

  it('shows the funnel as shares of the requests sent', async () => {
    await open();
    expect(items('Request funnel').map((li) => li.textContent)).toEqual([
      'Requests sent39',
      'Accepted19 · 49%',
      'First agreed session14 · 36%',
      'Continued after first9 · 23%',
    ]);
    expect(screen.getByText(/^Of the 39 requests: 7 pending, 19 accepted, 5 declined/)).toBeTruthy();
  });

  it('shows the exact numbers on hover', async () => {
    const { user } = await open();
    await user.hover(within(screen.getByRole('list', { name: 'Request funnel' })).getByText('Continued after first'));
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toContain('Continued after first: 9 · 23%');
    expect(tip.textContent).toContain('Two or more agreed sessions');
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
  it('shows six mentors at first, and all on request', async () => {
    const { user } = await open();
    const table = () => within(screen.getByRole('columnheader', { name: 'Places used' }).closest('table')!);
    expect(await table().findAllByRole('row')).toHaveLength(7); // header + 6
    await user.click(screen.getByRole('button', { name: 'Show all 24 mentors' }));
    expect(table().getAllByRole('row')).toHaveLength(25);
    await user.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(table().getAllByRole('row')).toHaveLength(7);
  });

  it('shows reply times, with expired requests as their own bar', async () => {
    await open();
    expect(await screen.findByText('2.0 days')).toBeTruthy();
    expect(items('Reply times').map((li) => li.textContent)).toEqual(['Under 1 day5', '1 to 3 days14', '3 to 7 days5', 'No reply, expired4']);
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
    expect(items('Rating distribution').map((li) => li.textContent)).toEqual(['5 · very useful20', '48', '32', '22', '1 · not useful1']);
    expect(await screen.findByText(/1 mentorship has had no messages or sessions for 60 days and is flagged as stale/)).toBeTruthy();
  });

  it('words several stale mentorships', async () => {
    await signIn('admin');
    const load = await real.getMentorLoad();
    vi.spyOn(mockApi, 'getMentorLoad').mockResolvedValue({ ...load, stale_mentorships: 2 });
    await open();
    expect(await screen.findByText(/2 mentorships have had no messages or sessions for 60 days and are flagged as stale/)).toBeTruthy();
  });

  it('says nothing about stale mentorships when there are none', async () => {
    await signIn('admin');
    const load = await real.getMentorLoad();
    vi.spyOn(mockApi, 'getMentorLoad').mockResolvedValue({ ...load, stale_mentorships: 0 });
    await open();
    await screen.findByRole('button', { name: 'Show all 24 mentors' });
    expect(screen.queryByText(/flagged as stale/)).toBeNull();
  });

  it('shows dashes when no feedback has been given', async () => {
    vi.spyOn(mockApi, 'getFeedbackInsights').mockResolvedValue({ count: 0, average: null, distribution: [] });
    await open();
    await screen.findByText('Session feedback');
    await waitFor(() => expect(within(stat('Average rating').parentElement!).getByText('–')).toBeTruthy());
  });
});

describe("who's doing well, and who needs support", () => {
  it('counts the highlighted bands on each tab and filters by band', async () => {
    const { user } = await open();
    const mentorsTab = await screen.findByRole('tab', { name: /^Mentors/ });
    expect(within(mentorsTab).getByLabelText('2 high')).toBeTruthy();
    expect(within(mentorsTab).getByLabelText('2 needs support')).toBeTruthy();
    const filter = screen.getByRole('group', { name: 'Filter mentors by band' });
    expect(within(filter).getByRole('button', { name: /^All\s*25$/ }).getAttribute('aria-pressed')).toBe('true');
    await user.click(within(filter).getByRole('button', { name: /^Needs support\s*2$/ }));
    const rows = within(screen.getByRole('tabpanel')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.textContent!.includes('Needs support'))).toBe(true);
  });

  it('shows eight rows at first, and all on request', async () => {
    const { user } = await open();
    await screen.findByRole('group', { name: 'Filter mentors by band' });
    const bodyRows = () => within(screen.getByRole('tabpanel')).getAllByRole('row').length - 1;
    expect(bodyRows()).toBe(8);
    await user.click(screen.getByRole('button', { name: 'Show all 25 mentors' }));
    expect(bodyRows()).toBe(25);
    await user.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(bodyRows()).toBe(8);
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
    const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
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
    expect(within(rowOf('Student None')).getByText('–')).toBeTruthy();
    expect(rowOf('Student Some').textContent).toContain('2 of 3');
    expect(rowOf('Student Some').textContent).toContain('75% · 3 of 4');
    expect(screen.getByText("1 verified student without a mentorship yet isn't listed.")).toBeTruthy();
  });
});
