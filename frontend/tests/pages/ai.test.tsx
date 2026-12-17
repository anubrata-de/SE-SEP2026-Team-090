import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/mocks';
import { DEMO_DAILY_LIMIT } from '@/mocks/ai';
import { clock } from '@/mocks/clock';
import { getDb } from '@/mocks/core';
import { choose, heading, renderApp, seedUser } from '../setup/render';

// Every AI feature on its page, with the demo AI of mock mode (src/mocks/ai.ts).

/** Render another page in the same test, after taking the last one down. */
async function next(path: string, as: Parameters<typeof renderApp>[1]) {
  cleanup();
  return renderApp(path, as);
}

const aiButton = (name: string | RegExp) => screen.findByRole('button', { name }, { timeout: 3000 });
const section = (name: string) => screen.findByRole('region', { name }, { timeout: 3000 });
const mentorshipOf = (student: string, mentor: string) =>
  getDb().mentorships.find((m) => m.student_id === seedUser(student).id && m.mentor_id === seedUser(mentor).id)!;

async function openMentorship(as: Parameters<typeof renderApp>[1] = 'student') {
  const view = await renderApp(`/mentorships/${mentorshipOf('Aarav Sen', 'Meera Iyer').id}`, as);
  await heading('Aarav Sen and Meera Iyer');
  await screen.findByRole('heading', { name: 'Sessions' });
  return view;
}

describe('AI for students', () => {
  it('turns a description into search filters, and shows how well each mentor matches the words', async () => {
    const { user } = await renderApp('/mentors', 'student');
    await heading('Find a mentor');
    await user.type(await screen.findByLabelText(/describe who you need/), 'Higher studies, someone free');
    await user.click(await aiButton(/Find with AI/));
    expect(await screen.findByText('Searching for Higher studies.')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Higher studies' }).getAttribute('aria-pressed')).toBe('true'));
    const wish = screen.getByLabelText(/describe who you need/);
    await user.clear(wish);
    await user.type(wish, 'Germany');
    await user.click(screen.getByRole('button', { name: /Find with AI/ }));
    expect(await screen.findByText('Searching for "Germany".')).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: /Clear filters/ }).at(-1)!);

    await user.type(screen.getByRole('searchbox'), 'Germany{Enter}');
    expect((await screen.findAllByText(/% keyword match$/)).length).toBeGreaterThan(0);
  });

  it('coaches a request and says how a mentor could help', async () => {
    const { user } = await renderApp(`/mentors/${seedUser('Sana Kapoor').id}`, 'student');
    await heading('Sana Kapoor');
    await user.click(await aiButton(/Improve my request/));
    await waitFor(() => expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value.length).toBeGreaterThan(50));
    expect(screen.getByText(/AI rewrote your request above/)).toBeTruthy();
    expect(screen.getByText('Name the options you are choosing between.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /How could they help me/ }));
    const help = await section('How this mentor could help you');
    expect(within(help).getByText(/Sana/)).toBeTruthy();
    await user.click(within(help).getByRole('button', { name: 'Close How this mentor could help you' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'How this mentor could help you' })).toBeNull());
  });

  it('keeps the chosen decision when the coach suggests none', async () => {
    vi.spyOn(mockApi, 'runAi').mockResolvedValueOnce({ already_tried: 'Tried things.', question: 'A question.', decision_tag_id: null, tips: [] });
    const { user } = await renderApp(`/mentors/${seedUser('Sana Kapoor').id}`, 'student');
    await heading('Sana Kapoor');
    await choose(user, /What decision are you facing/, 'Job');
    await user.click(await aiButton(/Improve my request/));
    await waitFor(() => expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe('A question.'));
    expect(mockApi.runAi).toHaveBeenCalledWith('request-coach', expect.objectContaining({ decision_tag_id: getDb().tags.find((t) => t.name === 'Job')!.id }));
    expect(screen.getByLabelText(/What decision are you facing/).textContent).toBe('Job');
    expect(screen.queryByText(/AI rewrote your request above/)).toBeNull();
  });

  it('improves on a declined request with the suggested mentor', async () => {
    await renderApp('/student/requests', 'student');
    await heading('My requests');
    const link = await screen.findByRole('link', { name: /Ask Vikram with AI help/ }, { timeout: 3000 });
    const declined = getDb().requests.find((r) => r.status === 'DECLINED' && r.student_id === seedUser('Aarav Sen').id)!;
    expect(link.getAttribute('href')).toBe(`/mentors/${seedUser('Vikram Rao').id}?improve=${declined.id}`);

    const { user } = await next(`/mentors/${seedUser('Sana Kapoor').id}?improve=${declined.id}`, 'student');
    await heading('Sana Kapoor');
    await user.click(await aiButton(/Improve my earlier request/));
    expect(await screen.findByText("Say what's changed since your last request.")).toBeTruthy();
  });

  it('writes the profile summary and suggests tags with a reason, explaining how tags are used', async () => {
    const { user } = await renderApp('/student/profile', 'student');
    await heading('Your profile');
    expect(await screen.findByText(/A shared pathway counts 3 points, an interest 2 and a skill 1/)).toBeTruthy();
    const summary = screen.getByLabelText(/Your situation/) as HTMLTextAreaElement;
    await user.clear(summary);
    await user.click(await aiButton('Write it with AI'));
    await waitFor(() => expect(summary.value).toMatch(/level student graduating in/));
    await user.click(screen.getByRole('button', { name: 'Improve with AI' }));

    await user.clear(summary);
    await user.type(summary, 'zzz');
    await user.click(screen.getByRole('button', { name: /Suggest tags from what I wrote/ }));
    const ideas = await section('Suggested tags');
    const [first] = within(ideas).getAllByRole('button', { name: /^Add / });
    const name = first!.getAttribute('aria-label')!.replace('Add ', '');
    await user.click(first!);
    expect(within(ideas).queryByRole('button', { name: `Add ${name}` })).toBeNull();
    expect(screen.getByRole('button', { name, pressed: true })).toBeTruthy();
  });

  it('says when no more tags fit', async () => {
    vi.spyOn(mockApi, 'runAi').mockResolvedValueOnce({ suggestions: [] });
    const { user } = await renderApp('/student/profile', 'student');
    await heading('Your profile');
    await user.click(await aiButton(/Suggest tags from what I wrote/));
    expect(await screen.findByText('No more tags fit what you wrote.')).toBeTruthy();
  });

  it('answers questions in the assistant on any page', async () => {
    const { user } = await renderApp('/student', 'student');
    await user.click(await aiButton('Ask Mentor Connect'));
    const dialog = await screen.findByRole('dialog', { name: 'Ask Mentor Connect' });
    expect(within(dialog).getByText(/Try: “How do I send a good request\?”/)).toBeTruthy();
    const send = within(dialog).getByRole('button', { name: 'Send question' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.submit(send.closest('form')!);
    await user.type(within(dialog).getByLabelText('Question for Mentor Connect'), 'How do I send a request?');
    await user.click(send);
    expect(await within(dialog).findByText(/choose Request mentoring/)).toBeTruthy();
    expect(within(dialog).getByText('How do I send a request?')).toBeTruthy();
  });
});

describe('AI for mentors', () => {
  it('summarises the inbox and helps decline kindly', async () => {
    const { user } = await renderApp('/mentor/requests', 'mentor');
    await heading('Requests');
    await user.click(await aiButton('Summarise my inbox'));
    const digest = await section('Your inbox at a glance');
    expect(within(digest).getByText(/2 requests waiting; Ishaan's expires first\./)).toBeTruthy();

    const card = screen.getByRole('button', { name: 'Tanvi Rao' }).closest('.py-5') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: /Decline/ }));
    const dialog = await screen.findByRole('dialog', { name: "Decline Tanvi's request" });
    await user.click(within(dialog).getByRole('button', { name: /Write a kind note/ }));
    await waitFor(() => expect((within(dialog).getByLabelText(/A short note/) as HTMLTextAreaElement).value).toMatch(/^Hi Tanvi, thank you/));
  });

  it('suggests who to refer a student to', async () => {
    const { user } = await renderApp('/mentor/requests', 'mentor');
    await heading('Requests');
    const card = (await screen.findByRole('button', { name: 'Tanvi Rao' })).closest('.py-5') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: /Refer to another mentor/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Refer Tanvi to another mentor' });
    await user.click(within(dialog).getByRole('button', { name: /Who fits best/ }));
    expect(await within(dialog).findByText(/Sana Kapoor: Works on Higher studies and has a free place\./)).toBeTruthy();
    expect(within(dialog).getByLabelText(/^Suggest another mentor/).textContent).toMatch(/^Sana Kapoor/);
    await user.click(within(dialog).getByRole('button', { name: /Write a kind note/ }));
    await waitFor(() => expect((within(dialog).getByLabelText(/A short note/) as HTMLTextAreaElement).value).toContain('Sana would be a great person'));
  });

  it('says when nobody on the pathway has room', async () => {
    vi.spyOn(mockApi, 'runAi').mockResolvedValueOnce({ suggestions: [] });
    const { user } = await renderApp('/mentor/requests', 'mentor');
    await heading('Requests');
    const card = (await screen.findByRole('button', { name: 'Tanvi Rao' })).closest('.py-5') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: /Refer to another mentor/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Refer Tanvi to another mentor' });
    await user.click(within(dialog).getByRole('button', { name: /Who fits best/ }));
    expect(await within(dialog).findByText('No mentor on this pathway has a free place right now.')).toBeTruthy();
  });

  it('writes the "how you can help" text', async () => {
    const { user } = await renderApp('/mentor/profile', 'mentor');
    await heading('Your mentor profile');
    const experience = (await screen.findByLabelText(/How you can help/)) as HTMLTextAreaElement;
    await user.clear(experience);
    await user.click(await aiButton('Write it with AI'));
    await waitFor(() => expect(experience.value).toMatch(/^I work as a/));
    expect(screen.getByText(/Tags decide which students find you/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Suggest tags from what I wrote/ }));
    const [add] = within(await section('Suggested tags')).getAllByRole('button', { name: /^Add / });
    const name = add!.getAttribute('aria-label')!.replace('Add ', '');
    await user.click(add!);
    expect(screen.getByRole('button', { name, pressed: true })).toBeTruthy();
  });
});

describe('AI inside a mentorship', () => {
  it('suggests replies, polishes with a warning, and translates', async () => {
    const { user } = await openMentorship();
    await user.click(await aiButton('Suggest replies'));
    const reply = await screen.findByRole('button', { name: "Thanks, that's really helpful!" });
    await user.click(reply);
    const box = screen.getByLabelText('Write a message') as HTMLTextAreaElement;
    expect(box.value).toBe("Thanks, that's really helpful!");
    expect(screen.queryByRole('button', { name: "Thanks, that's really helpful!" })).toBeNull();

    await user.clear(box);
    await user.type(box, 'call me on +91 98765 43210');
    await user.click(screen.getByRole('button', { name: 'Polish my message' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/contact details/);

    const [translate] = screen.getAllByLabelText('Translate into');
    await user.selectOptions(translate!, 'Hindi');
    expect(await screen.findByText(/^\[Hindi\] Happy to help, Aarav/)).toBeTruthy();
    await user.selectOptions(translate!, '');
  });

  it('helps prepare, recap and keep notes', async () => {
    const { user } = await openMentorship();
    const [prepare] = await screen.findAllByRole('button', { name: 'Help me prepare' });
    await user.click(prepare!);
    expect(await screen.findByText('What would you do in my position?')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Recap our progress' }));
    expect(within(await section('Progress so far')).getByText(/sessions so far, 1 completed/)).toBeTruthy();

    const notes = screen.getAllByRole('textbox', { name: 'Shared notes', hidden: true }).find((el) => (el as HTMLTextAreaElement).value.startsWith('Shortlist')) as HTMLTextAreaElement;
    await user.click(screen.getByRole('button', { name: 'Add key points and next steps' }));
    await waitFor(() => expect(notes.value).toMatch(/Key points\n- Shortlist: three programmes in Germany/));
    await user.click(screen.getByRole('button', { name: 'Tidy notes' }));
    await waitFor(() => expect(notes.value).toMatch(/^Shortlist: three programmes in Germany\. Action for Aarav/));
  });

  it('makes feedback clearer and warns about rudeness', async () => {
    const { user } = await openMentorship();
    const comment = (await screen.findByLabelText(/^Comment/)) as HTMLTextAreaElement;
    await user.type(comment, 'useless call');
    await user.click(screen.getByRole('button', { name: 'Make it clearer' }));
    expect(await screen.findByText('It may come across as rude.')).toBeTruthy();
    expect(comment.value).toBe('Useless call.');
  });

  it('suggests an agenda for a new session', async () => {
    const { user } = await openMentorship();
    await user.click(screen.getByRole('button', { name: /Propose a session/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Propose a session' });
    await user.click(within(dialog).getByRole('button', { name: /Suggest an agenda/ }));
    await waitFor(() => expect((within(dialog).getByLabelText('Agenda') as HTMLTextAreaElement).value).toMatch(/^1\. Where things stand \(45 min\)/));
  });

  it("drafts the mentor's welcome in a new thread", async () => {
    const id = mentorshipOf('Aarav Sen', 'Meera Iyer').id;
    getDb().messages = getDb().messages.filter((m) => m.mentorship_id !== id);
    const { user } = await openMentorship('mentor');
    await user.click(await aiButton('Draft a welcome'));
    await waitFor(() => expect((screen.getByLabelText('Write a message') as HTMLTextAreaElement).value).toMatch(/^Hi Aarav, welcome!/));
  });
});

describe('AI for admins', () => {
  it('briefs on the insights, answers questions, drafts an invite and scores the ideal mentee', async () => {
    const { user } = await renderApp('/admin', 'admin');
    await heading(/Insights/);
    await user.click(await aiButton('What should I look at?'));
    expect(within(await section('Briefing')).getByText(/What's going well/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await user.type(screen.getByLabelText('Or ask about the numbers'), 'Why so few?');
    fireEvent.submit(screen.getByLabelText('Or ask about the numbers').closest('form')!);
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText(/demo answer to "Why so few\?"/)).toBeTruthy();

    await user.click(await aiButton('Draft an invite to alumni'));
    expect(within(await section('Invite to alumni')).getByText(/IIT Madras BS alumni/)).toBeTruthy();

    expect(await screen.findByRole('columnheader', { name: 'Ideal mentee' })).toBeTruthy();
    expect(screen.getByText('The ideal mentee, scored out of 100')).toBeTruthy();
    expect(screen.getByText('Attends every agreed session (100% attendance)')).toBeTruthy();
    expect(screen.getAllByText(/^\d+\/100$/).length).toBeGreaterThan(0);
  });

  it('suggests tag clean-ups and rule changes, and shows AI use with a connection test', async () => {
    let view = await renderApp('/admin/tags', 'admin');
    await heading('Tags');
    await view.user.click(await aiButton('Find duplicate or unused tags'));
    expect(within(await section('Tag clean-up ideas')).getByText(/are related:/)).toBeTruthy();

    getDb().requests[0]!.status = 'EXPIRED';
    view = await next('/admin/settings', 'admin');
    await heading('Rule settings');
    await view.user.click(await aiButton('Suggest changes from the numbers'));
    expect(within(await section('Suggested changes')).getByText('Request expires after')).toBeTruthy();

    expect(await screen.findByText('On.')).toBeTruthy();
    expect(screen.getByText('Main: demo.ai · demo')).toBeTruthy();
    expect(screen.getByText(/^briefing: \d+$|^tag-suggestions: 1$/)).toBeTruthy();
    await view.user.click(screen.getByRole('button', { name: /Test connection/ }));
    expect(await screen.findByText('demo.ai (demo): answered in 1 ms')).toBeTruthy();
  });

  it('shows a failed connection, a backup provider and an unused AI', async () => {
    getDb().ai_usage = [];
    vi.spyOn(mockApi, 'getAiUsage').mockResolvedValue({
      enabled: true,
      daily_limit: 30,
      providers: [
        { name: 'api.groq.com', model: 'm1' },
        { name: 'backup.example', model: 'm2' },
      ],
      days: [{ date: '2026-12-17', calls: 0 }],
      features: [],
    });
    vi.spyOn(mockApi, 'runAi').mockResolvedValueOnce({ results: [{ name: 'api.groq.com', model: 'm1', ok: false, ms: 0, error: 'HTTP 401' }] });
    const { user } = await renderApp('/admin/settings', 'admin');
    await heading('Rule settings');
    expect(await screen.findByText('Backup: backup.example · m2')).toBeTruthy();
    expect(screen.getAllByText('Not used yet.')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /Test connection/ }));
    expect(await screen.findByText('api.groq.com (m1): failed: HTTP 401')).toBeTruthy();
  });

  it('names settings it has no label for, and suggests merging tags', async () => {
    vi.spyOn(mockApi, 'runAi')
      .mockResolvedValueOnce({ advice: [{ key: 'new_rule', current: 1, suggested: 2, reason: 'Because.' }] })
      .mockResolvedValueOnce({ merge: [{ tag_ids: [1, 2], names: ['ML', 'Machine learning'], reason: 'Same thing.' }], retire: [], related: [] });
    let view = await renderApp('/admin/settings', 'admin');
    await heading('Rule settings');
    await view.user.click(await aiButton('Suggest changes from the numbers'));
    expect(within(await section('Suggested changes')).getByText('new_rule')).toBeTruthy();
    view = await next('/admin/tags', 'admin');
    await heading('Tags');
    await view.user.click(await aiButton('Find duplicate or unused tags'));
    expect(await screen.findByText('Merge ML + Machine learning: Same thing.')).toBeTruthy();
  });

  it('says no rule needs changing', async () => {
    getDb().requests.forEach((r) => r.status === 'EXPIRED' && (r.status = 'WITHDRAWN'));
    const { user } = await renderApp('/admin/settings', 'admin');
    await heading('Rule settings');
    await user.click(await aiButton('Suggest changes from the numbers'));
    expect(await screen.findByText("The numbers don't point to any change right now.")).toBeTruthy();
  });

  it('checks applications, triages reports and explains audit history', async () => {
    let view = await renderApp('/admin/verification', 'admin');
    await heading('Verification queue');
    const [check] = await screen.findAllByRole('button', { name: /Check with AI/ });
    await view.user.click(check!);
    expect(await screen.findByText(/waiting since/)).toBeTruthy();

    view = await next('/admin/reports', 'admin');
    await heading('Safety reports');
    const [triage] = await screen.findAllByRole('button', { name: /How urgent is this/ });
    await view.user.click(triage!);
    expect(await screen.findByText('Medium urgency')).toBeTruthy();

    view = await next('/admin/audit-log', 'admin');
    await heading('Audit log');
    expect(screen.queryByRole('button', { name: /Explain what happened/ })).toBeNull();
    await choose(view.user, 'Record type', 'Report');
    fireEvent.change(screen.getByLabelText('Record id'), { target: { value: String(getDb().reports[0]!.id) } });
    await view.user.click(screen.getByRole('button', { name: 'Filter' }));
    await view.user.click(await aiButton(/Explain what happened to report #/));
    expect(within(await section('What happened')).getByText(/changes?: create/)).toBeTruthy();
  });

  it('shows checks with nothing more to look at', async () => {
    vi.spyOn(mockApi, 'runAi').mockResolvedValueOnce({ summary: 'Looks complete.', checks: [] });
    const { user } = await renderApp('/admin/verification', 'admin');
    await heading('Verification queue');
    const [check] = await screen.findAllByRole('button', { name: /Check with AI/ });
    await user.click(check!);
    expect(await screen.findByText('Looks complete.')).toBeTruthy();
  });

  it.each([
    ['HIGH', 'High urgency'],
    ['LOW', 'Low urgency'],
  ] as const)('marks %s urgency', async (urgency, label) => {
    vi.spyOn(mockApi, 'runAi').mockResolvedValueOnce({ summary: 's', urgency, reason: 'r' });
    const { user } = await renderApp('/admin/reports', 'admin');
    await heading('Safety reports');
    const [triage] = await screen.findAllByRole('button', { name: /How urgent is this/ });
    await user.click(triage!);
    expect(await screen.findByText(label)).toBeTruthy();
  });
});

describe('when AI is off or used up', () => {
  it('hides every AI button and says so to admins', async () => {
    vi.spyOn(mockApi, 'getAiStatus').mockResolvedValue({ enabled: false, daily_limit: 30, used_today: 0 });
    vi.spyOn(mockApi, 'getAiUsage').mockResolvedValue({ enabled: false, daily_limit: 30, providers: [], days: [], features: [] });
    await renderApp('/student/profile', 'student');
    await heading('Your profile');
    await screen.findByRole('button', { name: /Save profile/ });
    expect(screen.queryByRole('button', { name: /with AI|Suggest tags/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ask Mentor Connect' })).toBeNull();

    await next('/mentors', 'student');
    await heading('Find a mentor');
    expect(screen.queryByLabelText(/describe who you need/)).toBeNull();

    await next('/student/requests', 'student');
    await heading('My requests');
    await screen.findByRole('tab', { name: /^All/ });
    expect(screen.queryByRole('link', { name: /with AI help/ })).toBeNull();

    await next(`/mentorships/${mentorshipOf('Aarav Sen', 'Meera Iyer').id}`, 'student');
    await heading('Aarav Sen and Meera Iyer');
    await screen.findByText(/^Happy to help, Aarav/);
    expect(screen.queryByLabelText('Translate into')).toBeNull();

    await next('/admin', 'admin');
    await heading(/Insights/);
    expect(screen.queryByText('AI briefing')).toBeNull();

    await next('/admin/settings', 'admin');
    await heading('Rule settings');
    expect(await screen.findByText('Off.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Test connection/ })).toBeNull();
  });

  it('says when the daily limit is reached', async () => {
    const { user } = await renderApp('/student/profile', 'student');
    await heading('Your profile');
    const me = seedUser('Aarav Sen').id;
    for (let i = 0; i < DEMO_DAILY_LIMIT; i++) getDb().ai_usage.push({ id: 1000 + i, user_id: me, feature: 'polish', created_at: clock.nowIso() });
    await user.click(await aiButton('Improve with AI'));
    expect(await screen.findByText(new RegExp(`You've used today's ${DEMO_DAILY_LIMIT} AI requests`))).toBeTruthy();
  });
});
