import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CareerEditor } from '@/components/CareerEditor';
import { CareerTimeline, careerDates } from '@/components/CareerTimeline';
import { TagPicker } from '@/components/TagPicker';
import type { CareerEntry, Tag } from '@/types';
import { choose } from '../setup/render';

const THIS_YEAR = new Date().getFullYear();
const analyst: CareerEntry = { kind: 'WORK', title: 'Data analyst', organisation: 'Logistics company', start_year: 2024, end_year: 2025, summary: 'Built dashboards.' };
const ms: CareerEntry = { kind: 'STUDY', title: 'MS Data Science', organisation: 'University in Germany', start_year: 2025, end_year: null, summary: '' };

/** The editor inside a form's state, as the profile pages use it. */
function Editor({ initial = [] as CareerEntry[], onChange = vi.fn() }) {
  const [value, setValue] = useState(initial);
  return (
    <CareerEditor
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('career dates', () => {
  it('shows the range and whole years', () => {
    expect(careerDates(analyst, 2026)).toBe('2024 – 2025 · 1 yr');
    expect(careerDates({ ...analyst, start_year: 2020, end_year: 2024 }, 2026)).toBe('2020 – 2024 · 4 yrs');
    expect(careerDates(ms, 2027)).toBe('2025 – Present · 2 yrs');
    expect(careerDates({ ...analyst, start_year: 2024, end_year: 2024 }, 2026)).toBe('2024 · Under a year');
  });
});

describe('career timeline', () => {
  it('lists the steps and closes with the verified BS graduation for mentors', () => {
    render(<CareerTimeline entries={[ms, analyst]} graduationYear={2024} />);
    const steps = within(screen.getByRole('list', { name: 'Career path' })).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[0]!.textContent).toContain('Study: MS Data Science');
    expect(steps[1]!.textContent).toContain('Work: Data analyst');
    expect(steps[1]!.textContent).toContain('Built dashboards.');
    expect(steps[2]!.textContent).toContain('Graduation verified by an admin');
  });

  it('has no graduation step for students', () => {
    render(<CareerTimeline entries={[analyst]} label="Experience" />);
    expect(within(screen.getByRole('list', { name: 'Experience' })).getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('career editor', () => {
  it('starts empty, with a prompt', () => {
    render(<Editor />);
    expect(screen.getByText('No steps yet. Add what you do now.')).toBeTruthy();
  });

  it('adds a step and keeps the list newest first', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Editor initial={[analyst]} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: /Add a step/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a step' });
    await user.click(within(dialog).getByLabelText('Study'));
    expect(within(dialog).getByLabelText('Programme')).toBeTruthy();
    await user.type(within(dialog).getByLabelText('Programme'), '  MS Data Science ');
    await user.type(within(dialog).getByLabelText('University'), 'University in Germany');
    await choose(user, 'From', '2025');
    await user.type(within(dialog).getByLabelText(/What you did/), 'Thesis on forecasting.');
    expect(within(dialog).getByText('22 of 300 characters')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Add step' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    const saved = onChange.mock.calls.at(-1)![0] as CareerEntry[];
    expect(saved.map((e) => e.title)).toEqual(['MS Data Science', 'Data analyst']);
    expect(saved[0]).toMatchObject({ kind: 'STUDY', start_year: 2025, end_year: null, summary: 'Thesis on forecasting.' });
  });

  it('checks a step before adding it', async () => {
    const user = userEvent.setup();
    render(<Editor />);
    await user.click(screen.getByRole('button', { name: /Add a step/ }));
    const dialog = await screen.findByRole('dialog');
    await choose(user, 'From', String(THIS_YEAR));
    await choose(user, 'To', String(THIS_YEAR - 1));
    await user.click(within(dialog).getByRole('button', { name: 'Add step' }));
    expect(within(dialog).getByText('Add the role.')).toBeTruthy();
    expect(within(dialog).getByText('Add the organisation.')).toBeTruthy();
    expect(within(dialog).getByText('The end year must be the start year or later.')).toBeTruthy();

    await user.click(within(dialog).getByLabelText('Study'));
    await user.click(within(dialog).getByRole('button', { name: 'Add step' }));
    expect(within(dialog).getByText('Add the programme.')).toBeTruthy();
    expect(within(dialog).getByText('Add the university.')).toBeTruthy();
  });

  it('edits a step', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Editor initial={[analyst]} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Edit Data analyst' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit this step' });
    const role = within(dialog).getByLabelText('Role');
    await user.clear(role);
    await user.type(role, 'Senior data analyst');
    await choose(user, 'To', 'Present');
    await user.click(within(dialog).getByRole('button', { name: 'Update step' }));
    expect(onChange.mock.calls.at(-1)![0]).toEqual([{ ...analyst, title: 'Senior data analyst', end_year: null }]);
  });

  it('cancels an edit without changing anything', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Editor initial={[analyst]} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Edit Data analyst' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('removes a step', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Editor initial={[ms, analyst]} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Remove MS Data Science' }));
    expect(onChange).toHaveBeenLastCalledWith([analyst]);
  });

  it('stops adding at eight steps', () => {
    render(<Editor initial={Array.from({ length: 8 }, (_, i) => ({ ...analyst, title: `Job ${i}` }))} />);
    expect((screen.getByRole('button', { name: /Add a step/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('tag picker', () => {
  const tags: Tag[] = [
    { id: 1, name: 'Job', type: 'PATHWAY', active: true },
    { id: 2, name: 'Research', type: 'PATHWAY', active: true },
  ] as Tag[];

  it('toggles chips on and off', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TagPicker legend="Pathways" hint="Pick any" tags={tags} value={[1]} onChange={onChange} />);
    expect(screen.getByText('Pick any')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Job' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Research' }));
    expect(onChange).toHaveBeenLastCalledWith([1, 2]);
    await user.click(screen.getByRole('button', { name: 'Job' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('works without a hint', () => {
    render(<TagPicker legend="Skills" tags={tags} value={[]} onChange={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Skills' })).toBeTruthy();
  });
});
