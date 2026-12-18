import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/errors';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { choose, heading, renderApp, seedUser } from '../../setup/render';

// Seed (src/mocks/seed.ts): Aarav and Meera have an active ongoing mentorship with one completed
// session (Meera rated it, Aarav hasn't yet), one booked session in two days with a Meet link, and
// a proposal from Aarav waiting for Meera. Aarav and Vikram have a one-off whose only proposal was declined.

const DAY = 86_400_000;

const mentorshipOf = (student: string, mentor: string) =>
  getDb().mentorships.find((m) => m.student_id === seedUser(student).id && m.mentor_id === seedUser(mentor).id)!;
const sessionsOf = (mentorshipId: number) => getDb().sessions.filter((s) => s.mentorship_id === mentorshipId);
const meeraAndAarav = () => mentorshipOf('Aarav Sen', 'Meera Iyer');
const booked = () => sessionsOf(meeraAndAarav().id).find((s) => s.status === 'SCHEDULED')!;

async function open(
  student = 'Aarav Sen',
  mentor = 'Meera Iyer',
  as: Parameters<typeof renderApp>[1] = student === 'Aarav Sen' ? 'student' : { email: seedUser(student).email },
) {
  const view = await renderApp(`/mentorships/${mentorshipOf(student, mentor).id}`, as);
  await heading(`${student} and ${mentor}`);
  await screen.findByRole('heading', { name: 'Sessions' });
  return view;
}
const asMeera = () => open('Aarav Sen', 'Meera Iyer', 'mentor');

describe('the mentorship page', () => {
  it('shows both people, the kind of help and the decision', async () => {
    await open();
    expect(screen.getByText('Ongoing mentorship')).toBeTruthy();
    expect(screen.getByText(/· since /)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Back to dashboard/ }).getAttribute('href')).toBe('/student');
    expect(document.title).toBe('Aarav Sen and Meera Iyer · Mentor Connect');
  });

  it('takes a mentor back to their own dashboard', async () => {
    await asMeera();
    expect(screen.getByRole('link', { name: /Back to dashboard/ }).getAttribute('href')).toBe('/mentor');
  });

  it("lets the mentor open their mentee's profile from the name, without contact details", async () => {
    const { user } = await asMeera();
    const name = within(screen.getByRole('heading', { level: 1 })).getByRole('button', { name: 'Aarav Sen' });
    expect(name.getAttribute('title')).toBe('About Aarav');
    await user.click(name);
    const dialog = await screen.findByRole('dialog', { name: 'Aarav Sen' });
    expect(within(dialog).getByText(/graduating/)).toBeTruthy();
    expect(within(dialog).getByText(/Contact details are never shown/)).toBeTruthy();
    expect(dialog.textContent).not.toContain(seedUser('Aarav Sen').email);
  });

  it('keeps the profile open to the mentor once the mentorship is closed', async () => {
    const { user } = await open('Rahul Khan', 'Meera Iyer', 'mentor');
    await user.click(screen.getByRole('button', { name: 'Rahul Khan' }));
    expect(await screen.findByRole('dialog', { name: 'Rahul Khan' })).toBeTruthy();
  });

  it('keeps the name plain text for the student', async () => {
    await open();
    expect(within(screen.getByRole('heading', { level: 1 })).queryByRole('button')).toBeNull();
  });

  it('flags a mentorship that has gone quiet', async () => {
    meeraAndAarav().last_activity_at = new Date(Date.now() - 90 * DAY).toISOString();
    await open();
    expect(screen.getByText(/Quiet for 60\+ days/)).toBeTruthy();
  });

  it('shows an error for a mentorship that does not exist', async () => {
    await renderApp('/mentorships/99999', 'student');
    expect(await screen.findByText("This didn't load")).toBeTruthy();
  });
});

describe('messages (US-06)', () => {
  it('shows the thread, with "You" for the viewer', async () => {
    await open();
    expect((await screen.findAllByText('You')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Meera Iyer').length).toBeGreaterThan(0);
    expect(screen.getByText(/Admins can see that messages exist, never what they say/)).toBeTruthy();
  });

  it('sends a message with the button and clears the box', async () => {
    const { user } = await open();
    const box = await screen.findByLabelText('Write a message');
    await user.type(box, '  Sharing my draft statement tomorrow.  ');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sharing my draft statement tomorrow.')).toBeTruthy();
    expect((box as HTMLTextAreaElement).value).toBe('');
    expect(getDb().messages.at(-1)!.body).toBe('Sharing my draft statement tomorrow.');
  });

  it('sends with Ctrl+Enter, and never sends an empty message', async () => {
    const { user } = await open();
    const box = await screen.findByLabelText('Write a message');
    const before = getDb().messages.length;
    await user.type(box, '   {Control>}{Enter}{/Control}');
    expect(getDb().messages.length).toBe(before);
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
    await user.clear(box);
    await user.type(box, 'Quick question{Control>}{Enter}{/Control}');
    expect(await screen.findByText('Quick question')).toBeTruthy();
  });

  it('invites the first message in an empty thread', async () => {
    getDb().messages = getDb().messages.filter((m) => m.mentorship_id !== meeraAndAarav().id);
    await open();
    expect(await screen.findByText('No messages yet')).toBeTruthy();
  });
});

describe('sessions (D-13)', () => {
  it('lists upcoming sessions first, soonest first, then past ones', async () => {
    await open();
    const lines = (await screen.findAllByText(/· Agenda:/)).map((p) => p.textContent!.split(' · ')[0]);
    expect(lines).toEqual(['Proposed by Meera', 'You proposed this', 'Proposed by Meera']);
    expect(screen.getByText('2 agreed sessions so far. Admins see only this count.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Join the meeting/ }).getAttribute('href')).toBe(booked().meet_link);
  });

  it('says when there are no sessions yet', async () => {
    getDb().sessions = getDb().sessions.filter((s) => s.mentorship_id !== meeraAndAarav().id);
    await open();
    expect(await screen.findByText('No sessions yet')).toBeTruthy();
    expect(screen.getByText('0 agreed sessions so far. Admins see only this count.')).toBeTruthy();
  });

  it('lets the proposer withdraw their proposal', async () => {
    const { user } = await open();
    expect(await screen.findByText('Proposed · waiting for Meera')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Withdraw proposal' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText("Meera won't be able to confirm it any more.")).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText('Proposal withdrawn')).toBeTruthy();
  });

  it('lets the other person confirm a proposal', async () => {
    const { user } = await asMeera();
    expect(await screen.findByText('Proposed · waiting for you')).toBeTruthy();
    expect(screen.getByText('Confirming notifies Aarav, and the session is booked.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Session booked. Aarav has been notified.')).toBeTruthy();
    expect(sessionsOf(meeraAndAarav().id).filter((s) => s.status === 'SCHEDULED')).toHaveLength(2);
  });

  it('lets the other person decline a proposal', async () => {
    const { user } = await asMeera();
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Proposal declined')).toBeTruthy();
  });

  it('keeps a proposal on hold while the mentorship is paused', async () => {
    meeraAndAarav().status = 'PAUSED';
    await asMeera();
    expect((await screen.findByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('You can confirm once the mentorship is active again. The proposal is kept until then.')).toBeTruthy();
  });

  it('cancels a booked session, and says a new time can be proposed', async () => {
    const { user } = await open();
    await user.click(await screen.findByRole('button', { name: 'Cancel session' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Meera is notified. You can propose a new time afterwards.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel session' }));
    expect(await screen.findByText('Session cancelled')).toBeTruthy();
    expect(booked()).toBeUndefined();
  });

  it('asks the mentor whether a past session happened', async () => {
    booked().scheduled_at = new Date(Date.now() - 2 * DAY).toISOString();
    const { user } = await asMeera();
    expect(await screen.findByText('Did the session happen?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Mark completed' }));
    expect(await screen.findByText('Marked as completed. Feedback is open.')).toBeTruthy();
  });

  it('leaves the student waiting for the mentor to mark it', async () => {
    booked().scheduled_at = new Date(Date.now() - 2 * DAY).toISOString();
    await open();
    expect(await screen.findByText(/Waiting for Meera to mark whether the session happened/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark completed' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark missed' })).toBeNull();
  });

  it('lets the mentor mark a past session as missed, saying who missed it', async () => {
    const session = booked();
    session.scheduled_at = new Date(Date.now() - 2 * DAY).toISOString();
    const { user } = await asMeera();
    await user.click(await screen.findByRole('button', { name: 'Mark missed' }));
    const who = screen.getByRole('group', { name: 'Who missed the session?' });
    await user.click(within(who).getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Mark missed' }));
    await user.click(screen.getByRole('button', { name: 'Aarav missed it' }));
    expect(await screen.findByText('Marked as missed')).toBeTruthy();
    expect(getDb().sessions.find((s) => s.id === session.id)!.missed_by).toBe('STUDENT');
    expect(await screen.findByText('Aarav missed it.')).toBeTruthy();
  });

  it('tells the student who missed a session', async () => {
    Object.assign(booked(), { scheduled_at: new Date(Date.now() - 2 * DAY).toISOString(), status: 'MISSED', missed_by: 'MENTOR' });
    await open();
    expect(await screen.findByText('Meera missed it.')).toBeTruthy();
  });

  it('saves shared notes on a session', async () => {
    const { user } = await open();
    const summary = await screen.findByText('Shared notes (empty)');
    await user.click(summary);
    const details = summary.closest('details')!;
    const save = within(details).getByRole('button', { name: 'Save notes' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.type(within(details).getByLabelText('Shared notes'), 'Bring the SOP draft.');
    await user.click(save);
    expect(await screen.findByText('Notes saved')).toBeTruthy();
    expect(booked().shared_notes).toBe('Bring the SOP draft.');
  });

  it('hides empty notes once the mentorship is closed', async () => {
    await open('Rahul Khan', 'Meera Iyer', 'mentor');
    await screen.findByText(/You rated this/);
    expect(screen.queryByText(/Shared notes/)).toBeNull();
  });

  it('shows notes read-only once the mentorship is closed', async () => {
    sessionsOf(mentorshipOf('Rahul Khan', 'Meera Iyer').id)[0]!.shared_notes = 'Apply in January.';
    await open('Rahul Khan', 'Meera Iyer', 'mentor');
    expect(await screen.findByText('Apply in January.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save notes' })).toBeNull();
  });

  it('collects a rating and comment after a session (D-07)', async () => {
    const { user } = await open();
    expect(await screen.findByText('How useful was this session?')).toBeTruthy();
    const submit = screen.getByRole('button', { name: 'Submit feedback' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await user.click(screen.getByRole('radio', { name: '4 out of 5' }));
    expect(screen.getByRole('radio', { name: '4 out of 5' }).getAttribute('aria-checked')).toBe('true');
    await user.type(screen.getByLabelText(/Comment/), 'Very concrete.');
    await user.click(submit);
    expect(await screen.findByText('Thanks for the feedback')).toBeTruthy();
    expect(await screen.findByText('You rated this 4 out of 5.')).toBeTruthy();
  });

  it('shows the rating already given', async () => {
    await asMeera();
    expect(await screen.findByText('You rated this 5 out of 5.')).toBeTruthy();
  });

  it('says when feedback has closed', async () => {
    const done = sessionsOf(meeraAndAarav().id).find((s) => s.status === 'COMPLETED')!;
    done.completed_at = new Date(Date.now() - 30 * DAY).toISOString();
    await open();
    expect(await screen.findByText('Feedback for this session has closed.')).toBeTruthy();
  });

  it('notes when a confirmed session was cancelled later', async () => {
    booked().status = 'CANCELLED';
    await open();
    expect(await screen.findByText(/cancelled later\. A one-off allowance stays used\./)).toBeTruthy();
  });
});

describe('proposing a session', () => {
  it('checks the time, the agenda and the link', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Propose a session/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Propose a session' });
    fireEvent.change(within(dialog).getByLabelText('Date and time (IST)'), { target: { value: '2020-01-01T10:00' } });
    await user.type(within(dialog).getByLabelText(/Meeting link/), 'meet.google.com/abc');
    await user.click(within(dialog).getByRole('button', { name: 'Send proposal' }));
    expect(within(dialog).getByText('Pick a time in the future.')).toBeTruthy();
    expect(within(dialog).getByText('Say what you want to cover.')).toBeTruthy();
    expect(within(dialog).getByText('The link must start with https://')).toBeTruthy();
  });

  it('sends a proposal with the chosen length and link', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Propose a session/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Propose a session' });
    // The default is 7 PM IST two days from now.
    expect((within(dialog).getByLabelText('Date and time (IST)') as HTMLInputElement).value).toMatch(/T19:00$/);
    await user.type(within(dialog).getByLabelText('Agenda'), 'Review the SOP outline');
    await choose(user, 'Duration', '60 min');
    await user.type(within(dialog).getByLabelText(/Meeting link/), 'https://meet.google.com/abc-defg-hij');
    await user.click(within(dialog).getByRole('button', { name: 'Send proposal' }));
    expect(await screen.findByText("Proposed. It's booked once Meera confirms.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const sent = getDb().sessions.at(-1)!;
    expect(sent).toMatchObject({ status: 'PROPOSED', duration_min: 60, agenda: 'Review the SOP outline', meet_link: 'https://meet.google.com/abc-defg-hij' });
  });

  it('shows an error from the API inside the dialog', async () => {
    vi.spyOn(mockApi, 'proposeSession').mockRejectedValue(new ApiError(409, 'INVALID_TRANSITION', 'That time clashes.'));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Propose a session/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Agenda'), 'Anything');
    await user.click(within(dialog).getByRole('button', { name: 'Send proposal' }));
    expect(await within(dialog).findByText('That time clashes.')).toBeTruthy();
  });

  it('falls back to a general message for an unexpected error', async () => {
    vi.spyOn(mockApi, 'proposeSession').mockRejectedValue(new Error('boom'));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Propose a session/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Agenda'), 'Anything');
    await user.click(within(dialog).getByRole('button', { name: 'Send proposal' }));
    expect(await within(dialog).findByText('Could not propose.')).toBeTruthy();
  });

  it('closes without sending on Cancel', async () => {
    const { user } = await open();
    const before = getDb().sessions.length;
    await user.click(screen.getByRole('button', { name: /Propose a session/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(getDb().sessions.length).toBe(before);
  });

  it('allows one proposal at a time in a one-off', async () => {
    const { user } = await open('Aarav Sen', 'Vikram Rao', 'student');
    expect(screen.getByText(/One-off call: one agreed session\./)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Propose a session/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/A one-off mentorship has a single agreed session\./)).toBeTruthy();
    await user.type(within(dialog).getByLabelText('Agenda'), 'Offer comparison');
    await user.click(within(dialog).getByRole('button', { name: 'Send proposal' }));
    expect(await screen.findByText('A proposal is waiting for a reply.')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Propose a session/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('stops booking once a one-off has its agreed session', async () => {
    const declined = sessionsOf(mentorshipOf('Aarav Sen', 'Vikram Rao').id)[0]!;
    Object.assign(declined, { status: 'SCHEDULED', confirmed_at: new Date().toISOString(), scheduled_at: new Date(Date.now() + 3 * DAY).toISOString() });
    const { user } = await open('Aarav Sen', 'Vikram Rao', 'student');
    expect(await screen.findByText('This one-off mentorship already has its agreed session.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel session' }));
    expect(await screen.findByText(/This was your one agreed session/)).toBeTruthy();
  });

  it('is off while the mentorship is not active', async () => {
    meeraAndAarav().status = 'PAUSED';
    await open();
    const propose = screen.getByRole('button', { name: /Propose a session/ });
    expect((propose as HTMLButtonElement).disabled).toBe(true);
    expect(propose.getAttribute('title')).toBe('Sessions can only be proposed while the mentorship is active.');
  });
});

describe('pausing, completing and ending', () => {
  it('pauses and resumes', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Pause/ }));
    expect(await screen.findByText('Mentorship paused')).toBeTruthy();
    expect(await screen.findByText(/sessions can't be booked or confirmed until it's resumed/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Resume/ }));
    expect(await screen.findByText('Mentorship resumed')).toBeTruthy();
    await waitFor(() => expect(meeraAndAarav().status).toBe('ACTIVE'));
  });

  it('marks it complete after asking, and offers the student a new request', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Mark complete/ }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Mark complete' }));
    expect(await screen.findByText('Marked as complete')).toBeTruthy();
    expect(await screen.findByText(/This mentorship is complete on/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'send Meera a new request' }).getAttribute('href')).toBe(`/mentors/${seedUser('Meera Iyer').id}`);
    expect(screen.getByText('This mentorship is closed. The thread stays readable but takes no new messages.')).toBeTruthy();
  });

  it('ends it early with a reason both people see', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /End early/ }));
    const dialog = await screen.findByRole('dialog', { name: 'End this mentorship early?' });
    await user.type(within(dialog).getByLabelText(/Reason/), 'Busy');
    await user.click(within(dialog).getByRole('button', { name: 'End mentorship' }));
    expect(within(dialog).getByText('Give a short reason.')).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/Reason/), ' with exams until March');
    await user.click(within(dialog).getByRole('button', { name: 'End mentorship' }));
    expect(await screen.findByText('Mentorship ended')).toBeTruthy();
    expect(await screen.findByText(/This mentorship ended on .* \(Busy with exams until March\)/)).toBeTruthy();
  });

  it('keeps it going when the person changes their mind', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /End early/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(meeraAndAarav().status).toBe('ACTIVE');
  });

  it('shows the mentor a closed mentorship without the new-request link', async () => {
    await open('Meghna Chatterjee', 'Meera Iyer', 'mentor');
    expect(screen.getByText(/This mentorship ended on .* \(Got placed and no longer needs regular sessions\)/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /new request/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Pause/ })).toBeNull();
  });

  it('explains a suspension while an admin reviews a report', async () => {
    meeraAndAarav().status = 'SUSPENDED';
    await open();
    expect(screen.getByText(/This mentorship is suspended while an admin reviews a report/)).toBeTruthy();
    expect(screen.getByText('Messaging is paused while an admin reviews this mentorship.')).toBeTruthy();
  });
});

describe('reporting and blocking (D-12)', () => {
  it('sends a written report and nothing else', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Safety options' }));
    await user.click(await screen.findByRole('menuitem', { name: /Report Meera/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Report Meera Iyer' });
    expect(within(dialog).getByText(/Your messages are never attached or shown to them/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/What happened/), 'Rude');
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(within(dialog).getByText('Describe what happened in at least 20 characters.')).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/What happened/), ' comments in the last two messages.');
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('Report sent. An admin will review it.')).toBeTruthy();
    expect(getDb().reports.at(-1)).toMatchObject({ reported_user_id: seedUser('Meera Iyer').id, status: 'OPEN' });
  });

  it('closes the report form on Cancel', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Safety options' }));
    await user.click(await screen.findByRole('menuitem', { name: /Report Meera/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('blocks after asking, which closes messages and bookings, then unblocks', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Safety options' }));
    await user.click(await screen.findByRole('menuitem', { name: /Block Meera/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Block Meera?' });
    expect(within(dialog).getByText(/Meera isn't told/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Block Meera' }));
    expect(await screen.findByText('Meera is blocked')).toBeTruthy();
    expect(await screen.findByText(/You blocked Meera/)).toBeTruthy();
    expect(screen.getByText('You blocked this person. Unblock them to send messages.')).toBeTruthy();
    expect(screen.getByText('Unblock this person to book sessions.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Safety options' }));
    await user.click(await screen.findByRole('menuitem', { name: /Unblock Meera/ }));
    expect(await screen.findByText('Meera is unblocked')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/You blocked Meera/)).toBeNull());
  });
});
