import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ColumnChart, niceTop } from '@/pages/admin/Insights/components/ColumnChart';
import { LineSparkline } from '@/pages/admin/Insights/components/LineSparkline';
import { renderWithProviders } from '../../setup/render';

const spoken = () => document.querySelector('[aria-live="polite"]')!.textContent;
/** The dots a sparkline draws, as [left, top] percentages. */
const dots = () => [...document.querySelectorAll<HTMLElement>('span.rounded-full')].map((d) => [d.style.left, d.style.top]);

describe('niceTop', () => {
  it('ends the axis two clean steps up, at or above the largest value', () => {
    expect([0, 1, 2, 3, 7, 10, 19, 20, 21, 130].map(niceTop)).toEqual([2, 2, 2, 4, 10, 10, 20, 20, 40, 200]);
  });
});

describe('ColumnChart', () => {
  it('draws an empty chart that keys and focus leave alone', async () => {
    const { user } = renderWithProviders(<ColumnChart title="Nothing yet" unit="student" height={100} xLabels={[]} data={[]} />);
    expect(screen.queryAllByTestId('column')).toHaveLength(0);
    act(() => screen.getByRole('group', { name: /^Nothing yet/ }).focus());
    await user.keyboard('{ArrowLeft}{End}');
    expect(spoken()).toBe('');
  });

  it('labels no column when every value is zero', () => {
    renderWithProviders(<ColumnChart title="Quiet" unit="student" height={100} xLabels={['7 Dec']} data={[{ label: 'Mon 7 Dec', value: 0 }]} />);
    expect(screen.getAllByTestId('column')).toHaveLength(1);
    expect(screen.getAllByText('2')).toHaveLength(2); // The top tick, and its width keeper: no peak label.
  });
});

describe('LineSparkline', () => {
  const WEEKS = [
    { label: 'Week of 23 Nov', value: 4 },
    { label: 'Week of 30 Nov', value: 2 },
    { label: 'This week so far', value: 0 },
  ];

  it('marks the latest point, and the one being read', async () => {
    const { user } = renderWithProviders(<LineSparkline title="Agreed sessions" unit="session" height={44} summary={null} data={WEEKS} />);
    expect(dots()).toEqual([['100%', '100%']]);
    await user.hover(screen.getAllByTestId('point')[0]!);
    await waitFor(() => expect(spoken()).toBe('4 sessions, Week of 23 Nov'));
    expect(dots()).toEqual([
      ['0%', '0%'],
      ['100%', '100%'],
    ]);
    await user.unhover(screen.getByRole('group'));
    await user.keyboard('{Tab}{ArrowLeft}'); // Focus starts at the latest point.
    expect(spoken()).toBe('2 sessions, Week of 30 Nov');
    expect(dots()).toHaveLength(2);
    await user.keyboard('{End}');
    expect(dots()).toHaveLength(1); // The latest point already has its dot.
    // The pointer passing over and away while the chart keeps focus: the keys start again from the latest.
    await user.hover(screen.getAllByTestId('point')[0]!);
    await user.unhover(screen.getByRole('group'));
    expect(spoken()).toBe('');
    await user.keyboard('{ArrowLeft}');
    expect(spoken()).toBe('2 sessions, Week of 30 Nov');
  });

  it('gives each point the stretch nearest to it', () => {
    renderWithProviders(<LineSparkline title="Sign-ups" unit="sign-up" height={44} summary={null} data={WEEKS} />);
    expect(screen.getAllByTestId('point').map((p) => [p.style.left, p.style.right])).toEqual([
      ['0%', '75%'],
      ['25%', '25%'],
      ['75%', '0%'],
    ]);
  });

  it('centres a single point, and draws nothing for no points', () => {
    const { unmount } = renderWithProviders(
      <LineSparkline title="One" unit="request" height={44} summary={null} data={[{ label: 'This week so far', value: 3 }]} />,
    );
    expect(dots()).toEqual([['50%', '0%']]);
    expect(screen.getAllByTestId('point').map((p) => [p.style.left, p.style.right])).toEqual([['0%', '0%']]);
    unmount();
    renderWithProviders(<LineSparkline title="None" unit="request" height={44} summary={null} data={[]} />);
    expect(dots()).toEqual([]);
    expect(screen.queryAllByTestId('point')).toHaveLength(0);
  });
});
