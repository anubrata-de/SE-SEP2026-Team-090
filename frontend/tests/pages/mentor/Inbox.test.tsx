import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { DECLINE_REASON_LABEL } from '@/constants/labels';
import { RULES } from '@/constants/rules';
import { choose, currentPath, heading, mentorProfileOf, renderApp, seedUser } from '../../setup/render';

// Seed: Meera has 2 places and uses 1. Tanvi (Higher studies, ongoing) and Ishaan (Startup, one-off,
// expires first) are waiting; five earlier requests were accepted.

const meera = () => seedUser('Meera Iyer').id;
const pendingFor = (student: string) => getDb().requests.find((r) => r.status === 'PENDING' && r.student_id === seedUser(student).id && r.mentor_id === meera())!;

async function open() {
  const view = await renderApp('/mentor/requests', 'mentor');
  await heading('Requests');
  await screen.findByRole('tab', { name: /^Waiting/ });
  await screen.findByText(/places used$/);
  return view;
}

/** The card of a waiting request, found by the student's name. */
const card = (student: string) => screen.getByRole('button', { name: student }).closest('.py-5') as HTMLElement;

describe("the mentor's requests", () => {
  it('counts requests per tab and lists the soonest to expire first', async () => {
    await open();
    expect(screen.getByText(/^2 students are waiting for your reply\. Requests expire after 7 days/)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Waiting · 2' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Answered · 5' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Closed · 0' })).toBeTruthy();
    const names = screen.getAllByRole('button', { name: /^(Tanvi Rao|Ishaan Gupta)$/ }).map((b) => b.textContent);
    expect(names).toEqual(['Ishaan Gupta', 'Tanvi Rao']);
    expect(within(card('Tanvi Rao')).getByText('Degree level · graduating 2026 · Higher studies')).toBeTruthy();
  });

  it('says how soon a request expires', async () => {
    pendingFor('Tanvi Rao').expires_at = new Date(Date.now() + 3 * 3_600_000).toISOString();
    await open();
    expect(within(card('Tanvi Rao')).getByText('Expires within a day')).toBeTruthy();
  });

  it('uses the singular for one waiting student, and says when none are waiting', async () => {
    getDb().requests = getDb().requests.filter((r) => r.id !== pendingFor('Ishaan Gupta').id);
    const { unmount } = await open();
    expect(screen.getByText(/^1 student is waiting for your reply/)).toBeTruthy();
    unmount();
    getDb().requests = getDb().requests.filter((r) => r.status !== 'PENDING');
    await open();
    expect(screen.getByText('No requests waiting')).toBeTruthy();
  });

  it('shows answered requests with a link to each mentorship, and an empty closed tab', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('tab', { name: 'Answered · 5' }));
    expect(within(screen.getByRole('tabpanel')).getAllByRole('link', { name: 'Open mentorship' })).toHaveLength(5);
    await user.click(screen.getByRole('tab', { name: 'Closed · 0' }));
    expect(screen.getByText('Expired, withdrawn and cancelled requests show up here.')).toBeTruthy();
  });
});

describe('accepting (D-04)', () => {
  it('warns about the last free place, then blocks accepting at capacity', async () => {
    const { user } = await open();
    expect(within(card('Tanvi Rao')).getByText('Accepting uses your last free place.')).toBeTruthy();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText('Mentorship with Tanvi Rao started')).toBeTruthy();
    await waitFor(() => expect(within(card('Ishaan Gupta')).getByText(/You're at capacity\./)).toBeTruthy());
    expect((within(card('Ishaan Gupta')).getByRole('button', { name: 'Accept' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(card('Ishaan Gupta')).getByRole('link', { name: 'Raise your capacity' }).getAttribute('href')).toBe('#capacity');
  });

  it('offers to open the new mentorship from the toast', async () => {
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: 'Accept' }));
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    const started = getDb().mentorships.find((m) => m.student_id === seedUser('Tanvi Rao').id && m.mentor_id === meera())!;
    await waitFor(() => expect(currentPath()).toBe(`/mentorships/${started.id}`));
  });
});

describe('declining and referring (US-05, D-03)', () => {
  it('declines with a reason and a note the student sees', async () => {
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /Decline/ }));
    const dialog = await screen.findByRole('dialog', { name: "Decline Tanvi's request" });
    expect(within(dialog).getByText(new RegExp(`ask you again for ${RULES.cooldownDays} days`))).toBeTruthy();
    await choose(user, /^Reason/, DECLINE_REASON_LABEL.NOT_A_FIT);
    await user.type(within(dialog).getByLabelText(/A short note/), 'Try someone in research.');
    // Someone has to be suggested, from the smart suggestions or the list.
    await user.click(within(dialog).getByRole('button', { name: 'Decline request' }));
    expect(within(dialog).getByText('Choose a mentor to suggest.')).toBeTruthy();
    expect(pendingFor('Tanvi Rao').status).toBe('PENDING');
    await user.click(await within(dialog).findByRole('button', { name: /Sana Kapoor/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Decline request' }));
    expect(await screen.findByText('Declined and suggested another mentor to Tanvi')).toBeTruthy();
    expect(getDb().requests.find((r) => r.student_id === seedUser('Tanvi Rao').id && r.mentor_id === meera())).toMatchObject({
      status: 'DECLINED',
      decline_reason: 'NOT_A_FIT',
      decline_note: 'Try someone in research.',
      referred_mentor_id: seedUser('Sana Kapoor').id,
    });
  });

  it('asks for a mentor when referring, and only offers mentors with a free place', async () => {
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /Refer to another mentor/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Refer Tanvi to another mentor' });
    // Referring defaults the reason to "outside my experience".
    expect(within(dialog).getByLabelText(/^Reason/).textContent).toBe(DECLINE_REASON_LABEL.OUTSIDE_EXPERIENCE);
    await user.click(within(dialog).getByRole('button', { name: 'Decline and refer' }));
    expect(within(dialog).getByText('Choose a mentor to suggest.')).toBeTruthy();

    await user.click(within(dialog).getByLabelText(/^Suggest another mentor/));
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(options.some((o) => o.startsWith('Imran Qureshi'))).toBe(true);
    for (const m of (await mockApi.getReferrals(pendingFor('Tanvi Rao').id)).suggestions) {
      expect(options.some((o) => o.startsWith(m.name))).toBe(false); // already in the smart suggestions
    }
    expect(options.some((o) => o.startsWith('Rohan Das'))).toBe(false); // full
    expect(options.some((o) => o.startsWith('Sneha Kulkarni'))).toBe(false); // not accepting
    await user.click(screen.getByRole('option', { name: /^Imran Qureshi ·/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Decline and refer' }));
    expect(await screen.findByText('Declined and suggested another mentor to Tanvi')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: /^Answered/ }));
    expect(await screen.findByText(new RegExp(`${DECLINE_REASON_LABEL.OUTSIDE_EXPERIENCE} · referred to Imran Qureshi`))).toBeTruthy();
  });

  it('does not carry a cancelled referral into a later decline', async () => {
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /Refer to another mentor/ }));
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText(/^Suggest another mentor/));
    await user.click(await screen.findByRole('option', { name: /^Imran Qureshi ·/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /Decline/ }));
    dialog = await screen.findByRole('dialog', { name: "Decline Tanvi's request" });
    expect(within(dialog).getByLabelText(/^Reason/).textContent).toBe(DECLINE_REASON_LABEL.NO_TIME);
    expect(within(dialog).getByLabelText(/^Suggest another mentor/).textContent).toBe('Choose a mentor');
    await user.click(within(dialog).getByRole('button', { name: 'Decline request' }));
    expect(within(dialog).getByText('Choose a mentor to suggest.')).toBeTruthy();
    expect(pendingFor('Tanvi Rao').status).toBe('PENDING');
  });

  it('suggests mentors who fit the question, and refers to the one picked', async () => {
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /Refer to another mentor/ }));
    const dialog = await screen.findByRole('dialog');
    const group = await within(dialog).findByRole('group', { name: 'Smart suggestions' });
    await user.click(within(dialog).getByRole('button', { name: 'Decline and refer' }));
    expect(within(dialog).getByText('Choose a mentor to suggest.')).toBeTruthy();

    const [best] = await within(group).findAllByRole('button');
    const name = (await mockApi.getReferrals(pendingFor('Tanvi Rao').id)).suggestions[0]!.name;
    expect(best!.textContent).toContain(name);
    expect(best!.textContent).toContain('Helps with Higher studies');
    await user.click(best!);
    expect(best!.getAttribute('aria-pressed')).toBe('true');
    expect(within(dialog).queryByText('Choose a mentor to suggest.')).toBeNull();
    const list = within(dialog).getByLabelText(/^Suggest another mentor/);
    expect(list.textContent).toBe(`${name}, picked above`);

    // Picking them again clears it.
    await user.click(best!);
    expect(best!.getAttribute('aria-pressed')).toBe('false');
    expect(list.textContent).toBe('Choose a mentor');

    await user.click(best!);
    const refetch = vi.spyOn(mockApi, 'getReferrals');
    await user.click(within(dialog).getByRole('button', { name: 'Decline and refer' }));
    expect(await screen.findByText('Declined and suggested another mentor to Tanvi')).toBeTruthy();
    expect(refetch).not.toHaveBeenCalled();
    refetch.mockRestore();
    expect(getDb().requests.find((r) => r.student_id === seedUser('Tanvi Rao').id && r.mentor_id === meera())!.referred_mentor_id).toBe(seedUser(name).id);
  });

  it('can pick a suggested mentor who is off the pathway, and leaves the suggestions out when no one fits', async () => {
    const suggest = vi.spyOn(mockApi, 'getReferrals');
    const other = seedUser('Imran Qureshi');
    suggest.mockResolvedValueOnce({
      suggestions: [{ id: other.id, name: 'Off Pathway', current_role: 'Founder', organisation: 'A startup', reasons: ['Shared skill: SQL'] }],
      others: [],
    });
    getDb().mentor_profiles.find((p) => p.user_id === other.id)!.tag_ids = [];
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /Decline/ }));
    let dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('button', { name: /Off Pathway/ }));
    expect(within(dialog).getByLabelText(/^Suggest another mentor/).textContent).toBe('Off Pathway, picked above');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    suggest.mockResolvedValue({ suggestions: [], others: [] });
    await user.click(within(card('Ishaan Gupta')).getByRole('button', { name: /Decline/ }));
    dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).queryByRole('group', { name: 'Smart suggestions' })).toBeNull());
    suggest.mockRestore();
  });

  it('lets a mentor decline without a suggestion only when there is no one to suggest', async () => {
    // The others are open, but every one of them has blocked this student.
    const tanvi = seedUser('Tanvi Rao').id;
    for (const p of getDb().mentor_profiles) {
      if (p.user_id !== meera()) getDb().blocks.push({ blocker_id: p.user_id, blocked_id: tanvi } as ReturnType<typeof getDb>['blocks'][number]);
    }
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /Decline/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/You can still decline without one/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Decline request' }));
    expect(await screen.findByText("Declined Tanvi's request")).toBeTruthy();
    expect(getDb().requests.find((r) => r.student_id === seedUser('Tanvi Rao').id && r.mentor_id === meera())!.referred_mentor_id).toBeNull();
  });

  it('closes without declining on Cancel', async () => {
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /Decline/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(pendingFor('Tanvi Rao').status).toBe('PENDING');
  });
});

describe("the student's limited profile", () => {
  it('shows level, interests and no contact details', async () => {
    const { user } = await open();
    await user.click(within(card('Tanvi Rao')).getByRole('button', { name: /About Tanvi/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Tanvi Rao' });
    expect(within(dialog).getByText('Degree level · graduating 2026')).toBeTruthy();
    expect(within(dialog).getByText('Statistics')).toBeTruthy();
    expect(within(dialog).getByText(/Contact details are never shown/)).toBeTruthy();
    expect(within(dialog).queryByRole('heading', { name: 'Experience' })).toBeNull();
  });

  it('shows the summary and experience when there are some, and says when there are no interests', async () => {
    const profile = getDb().student_profiles.find((p) => p.user_id === seedUser('Tanvi Rao').id)!;
    profile.summary = 'Choosing between an MS in statistics and a data job.';
    profile.career = [{ kind: 'WORK', title: 'Intern', organisation: 'Bank', start_year: 2025, end_year: 2025, summary: '' }];
    profile.tag_ids = [];
    const { user } = await open();
    // The name opens the same profile.
    await user.click(screen.getByRole('button', { name: 'Tanvi Rao' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tanvi Rao' });
    expect(within(dialog).getByText(profile.summary)).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Experience' })).toBeTruthy();
    expect(within(dialog).getByText('No interests added yet.')).toBeTruthy();
  });
});

describe('the inbox sidebar', () => {
  it('lists proposals waiting for the mentor and the average rating', async () => {
    await open();
    expect(await screen.findByRole('link', { name: 'Review and confirm' })).toBeTruthy();
    expect(screen.getByText('4.6 from 7')).toBeTruthy();
  });

  it('says when nothing needs confirming and the rating is not shown yet', async () => {
    getDb().sessions = getDb().sessions.filter((s) => s.status !== 'PROPOSED');
    vi.spyOn(mockApi, 'getFeedbackSummary').mockResolvedValue({ average: null, count: 1, min_count: 3 });
    await open();
    expect(await screen.findByText('No sessions waiting for you to confirm.')).toBeTruthy();
    expect(await screen.findByText('After 3 ratings')).toBeTruthy();
  });
});

describe('capacity panel (D-04)', () => {
  it('shows places used and changes the capacity', async () => {
    const { user } = await open();
    expect(screen.getByRole('img', { name: '1 of 2 places used' })).toBeTruthy();
    expect(screen.getByText(/Between 1 and 5\. The default is 2\./)).toBeTruthy();
    await choose(user, 'Maximum mentees', '3');
    expect(await screen.findByText('Capacity set to 3')).toBeTruthy();
    expect(mentorProfileOf('Meera Iyer').capacity).toBe(3);
  });

  it('pauses and resumes new requests', async () => {
    const { user } = await open();
    const toggle = screen.getByRole('switch', { name: 'Accepting new requests' });
    await user.click(toggle);
    expect(await screen.findByText('New requests paused')).toBeTruthy();
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    await user.click(toggle);
    expect(await screen.findByText('You are accepting new requests')).toBeTruthy();
  });

  it('explains when the mentor is above their capacity', async () => {
    mentorProfileOf('Meera Iyer').capacity = 0;
    await open();
    expect(screen.getByText(/You are above this, so no new mentees until one finishes\./)).toBeTruthy();
  });
});
