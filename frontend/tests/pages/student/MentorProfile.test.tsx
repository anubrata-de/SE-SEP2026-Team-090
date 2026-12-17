import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/errors';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import type { MentorDetail } from '@/types';
import { choose, currentPath, heading, mentorProfileOf, renderApp, seedUser, signIn } from '../../setup/render';

// Kept before any test replaces it, to build variations of the real answer.
const realGetMentor = mockApi.getMentor;

/** The real mock answer for a mentor, as the demo student sees it. */
async function realMentor(id: number): Promise<MentorDetail> {
  await signIn('student');
  return realGetMentor(id);
}

const QUESTION = 'Should I apply for a master’s this cycle, or work for a year first and apply with more experience?';

async function openMentor(name: string, as: Parameters<typeof renderApp>[1] = 'student') {
  const view = await renderApp(`/mentors/${seedUser(name).id}`, as);
  await heading(name);
  return view;
}

/** Fill the request form with valid answers. */
async function fill(user: Awaited<ReturnType<typeof renderApp>>['user']) {
  await user.type(screen.getByLabelText('What have you already tried?'), 'Compared eight programmes and asked two seniors.');
  await user.type(screen.getByLabelText('Your question'), QUESTION);
}

/** The warning box that holds this message. */
/** The newest request from the demo student to this mentor. */
const latestRequestTo = (name: string) =>
  getDb()
    .requests.filter((r) => r.mentor_id === seedUser(name).id && r.student_id === seedUser('Aarav Sen').id)
    .sort((a, b) => b.id - a.id)[0]!;

const alertWith = (message: string | RegExp) => screen.getByText(message).closest('[role="status"]') as HTMLElement;

describe("a mentor's profile", () => {
  it('shows who they are, what they can help with, and keeps contact details private', async () => {
    await openMentor('Sana Kapoor');
    expect(screen.getByText(/Verified graduate · BS 2024/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Can help with' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Career path' })).toBeTruthy();
    expect(screen.getByText(/Contact details stay private/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to mentors' }).getAttribute('href')).toBe('/mentors');
    expect(document.title).toBe('Sana Kapoor · Mentor Connect');
  });

  it('shows the average rating once there are enough ratings (D-07)', async () => {
    const id = seedUser('Sana Kapoor').id;
    vi.spyOn(mockApi, 'getMentor').mockResolvedValue({ ...(await realMentor(id)), rating: { average: 4.25, count: 6, min_count: 3 } });
    await openMentor('Sana Kapoor');
    expect(screen.getByText('4.3 from 6')).toBeTruthy();
  });

  it('hides the average until then', async () => {
    const id = seedUser('Sana Kapoor').id;
    vi.spyOn(mockApi, 'getMentor').mockResolvedValue({ ...(await realMentor(id)), rating: { average: null, count: 1, min_count: 3 } });
    await openMentor('Sana Kapoor');
    expect(screen.getByText('Shown after 3 ratings')).toBeTruthy();
  });

  it('says how quickly they usually reply', async () => {
    const mentorId = seedUser('Sana Kapoor').id;
    for (const [days, text] of [
      [null, 'No replies yet'],
      [0.5, 'Within a day'],
      [1.2, 'In 1 day'],
      [3.4, 'In 3 days'],
    ] as const) {
      vi.spyOn(mockApi, 'getMentor').mockResolvedValueOnce({ ...(await realMentor(mentorId)), median_reply_days: days });
      const { unmount } = await openMentor('Sana Kapoor');
      expect(screen.getByText(text)).toBeTruthy();
      unmount();
    }
  });

  it('says so when a mentor has no expertise tags yet', async () => {
    mentorProfileOf('Sana Kapoor').tag_ids = [];
    await openMentor('Sana Kapoor');
    expect(screen.getByText('No expertise tags yet.')).toBeTruthy();
  });

  it('shows an error with a retry when the mentor does not exist', async () => {
    await renderApp('/mentors/99999', 'student');
    expect(await screen.findByText("This didn't load")).toBeTruthy();
    expect(screen.getByRole('button', { name: /Try again/ })).toBeTruthy();
  });
});

describe('sending a request', () => {
  it('sends a request and goes to My requests', async () => {
    const { user } = await openMentor('Sana Kapoor');
    // The decision defaults to a pathway the mentor offers.
    await waitFor(() => expect(screen.getByLabelText('What decision are you facing?').textContent).not.toBe('Choose a pathway'));
    await fill(user);
    expect(screen.getByText(/of 600 characters · at least 50/).className).toContain('text-success');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(currentPath()).toBe('/student/requests'));
    expect(await screen.findByText('Request sent to Sana Kapoor')).toBeTruthy();
    expect(latestRequestTo('Sana Kapoor')).toMatchObject({ status: 'PENDING', question: QUESTION, mode: 'ONGOING' });
  });

  it('lets the student choose the decision and the kind of help', async () => {
    const { user } = await openMentor('Sana Kapoor');
    await choose(user, 'What decision are you facing?', 'Job');
    await user.click(screen.getByLabelText('One-off call'));
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(currentPath()).toBe('/student/requests'));
    const sent = latestRequestTo('Sana Kapoor');
    expect(sent.mode).toBe('ONE_OFF');
    expect(getDb().tags.find((t) => t.id === sent.decision_tag_id)?.name).toBe('Job');
  });

  it('checks the form before sending', async () => {
    const { user } = await openMentor('Sana Kapoor');
    await user.type(screen.getByLabelText('What have you already tried?'), 'Nothing');
    await user.type(screen.getByLabelText('Your question'), 'Too short');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByText(/at least 10 characters/)).toBeTruthy();
    expect(screen.getByText('Your question needs 50 to 600 characters.')).toBeTruthy();
    expect(screen.getByLabelText('Your question').getAttribute('aria-invalid')).toBe('true');
    expect(currentPath()).toBe(`/mentors/${seedUser('Sana Kapoor').id}`);
  });

  it('flags a question that is too long', async () => {
    const { user } = await openMentor('Sana Kapoor');
    const box = screen.getByLabelText('Your question');
    await user.click(box);
    await user.paste('x'.repeat(620));
    expect(screen.getByText(/620 of 600 characters/).className).toContain('text-destructive-text');
  });

  it('asks for a decision when there is none to default to', async () => {
    vi.spyOn(mockApi, 'listTags').mockResolvedValue([]);
    const { user } = await openMentor('Sana Kapoor');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByText('Choose the decision you are facing.')).toBeTruthy();
  });

  it.each([
    [{ already_tried: 'Say more' }, 'What have you already tried?'],
    [{ decision_tag_id: 'Pick one' }, null],
    [{ question: 'Be specific' }, 'Your question'],
  ])('puts a field error from the API next to its field (%o)', async (fields, label) => {
    vi.spyOn(mockApi, 'createRequest').mockRejectedValue(new ApiError(400, 'VALIDATION', 'Check this field.', fields));
    const { user } = await openMentor('Sana Kapoor');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Check this field.')).toBeTruthy();
    if (label) expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows any other error above the form', async () => {
    vi.spyOn(mockApi, 'createRequest').mockRejectedValue(new ApiError(409, 'MENTOR_FULL', 'Sana just filled up.'));
    const { user } = await openMentor('Sana Kapoor');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(within(await screen.findByRole('alert')).getByText('Sana just filled up.')).toBeTruthy();
  });
});

describe('when the student cannot ask this mentor', () => {
  const sendButton = () => screen.getByRole('button', { name: 'Send request' }) as HTMLButtonElement;

  it('points to the pending request with this mentor', async () => {
    await openMentor('Kavya Nair');
    const box = alertWith('You already have a pending request with Kavya.');
    expect(within(box).getByRole('link', { name: 'See your requests' }).getAttribute('href')).toBe('/student/requests');
    expect(sendButton().disabled).toBe(true);
  });

  it('points to the mentorship they already have', async () => {
    await openMentor('Meera Iyer');
    const box = alertWith('You already have a mentorship with Meera.');
    expect(within(box).getByRole('link', { name: 'Open your mentorship' }).getAttribute('href')).toMatch(/^\/mentorships\/\d+$/);
  });

  it('points to their requests at the pending limit (D-01)', async () => {
    await signIn('student');
    await mockApi.createRequest({
      mentor_id: seedUser('Sana Kapoor').id,
      decision_tag_id: getDb().tags.find((t) => t.name === 'Job')!.id,
      already_tried: 'Read about both options online.',
      question: QUESTION,
      mode: 'ONE_OFF',
    });
    await openMentor('Esha Goel');
    expect(within(alertWith(/pending requests, the most allowed/)).getByRole('link', { name: 'See your requests' })).toBeTruthy();
  });

  it('suggests other mentors when this one is full or not accepting', async () => {
    mentorProfileOf('Esha Goel').capacity = 0;
    await openMentor('Esha Goel');
    const box = alertWith(/Esha is full right now/);
    expect(within(box).getByRole('link', { name: 'See suggested mentors' }).getAttribute('href')).toBe('/mentors');
  });

  it('says when the student can ask again after a decline (D-03)', async () => {
    const esha = seedUser('Esha Goel');
    await signIn('student');
    const request = await mockApi.createRequest({
      mentor_id: esha.id,
      decision_tag_id: getDb().tags.find((t) => t.name === 'Job')!.id,
      already_tried: 'Read about both options online.',
      question: QUESTION,
      mode: 'ONE_OFF',
    });
    await signIn({ email: esha.email });
    await mockApi.declineRequest(request.id, { reason: 'NO_TIME' } as never);
    await openMentor('Esha Goel');
    expect(screen.getByText(/You can ask Esha again from/)).toBeTruthy();
  });

  it('shows the message without a link when there is nowhere useful to go', async () => {
    const id = seedUser('Sana Kapoor').id;
    vi.spyOn(mockApi, 'getMentor').mockResolvedValue({
      ...(await realMentor(id)),
      relationship: null,
      request_eligibility: { allowed: false, code: 'ALREADY_MENTORED', message: 'You already have a mentorship with Sana.' },
    });
    await openMentor('Sana Kapoor');
    expect(within(alertWith('You already have a mentorship with Sana.')).queryByRole('link')).toBeNull();
  });
});

describe('the kind of help on offer', () => {
  it('limits the choice to what the mentor offers', async () => {
    mentorProfileOf('Sana Kapoor').modes_offered = 'ONE_OFF';
    await openMentor('Sana Kapoor');
    expect((screen.getByLabelText('Ongoing mentorship') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Sana offers one-off calls only.')).toBeTruthy();
  });

  it('blocks ongoing help once the student has two ongoing mentorships (D-05)', async () => {
    getDb().settings.ongoing_mentorship_limit = 1;
    await openMentor('Sana Kapoor');
    expect((screen.getByLabelText('Ongoing mentorship') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/ongoing mentorships, the most allowed/)).toBeTruthy();
    expect(screen.getByLabelText('One-off call').getAttribute('aria-checked')).toBe('true');
  });
});

describe('checking a request before sending', () => {
  it('shows tips and points to a closer mentor, without sending anything', async () => {
    const { user } = await openMentor('Sana Kapoor');
    const before = getDb().requests.length;
    expect((screen.getByRole('button', { name: 'Check my request' }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText('What have you already tried?'), 'nothing');
    await user.type(screen.getByLabelText('Your question'), 'Which quantitative finance skills matter? Any advice?');
    await user.click(screen.getByRole('button', { name: 'Check my request' }));

    const panel = await screen.findByRole('region', { name: 'Suggestions for your request' });
    expect(within(panel).getByText(/This seems far from Sana's experience \(MS Data Science student\)/)).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'Kiran Shetty' }).getAttribute('href')).toBe(`/mentors/${seedUser('Kiran Shetty').id}`);
    expect(within(panel).getByText(/Say what you've actually done so far/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
    expect(getDb().requests).toHaveLength(before);
  });

  it('says so when the request is ready', async () => {
    const { user } = await openMentor('Kiran Shetty');
    await user.type(screen.getByLabelText('What have you already tried?'), 'Did two courses on derivatives pricing and asked a senior at a trading firm.');
    await user.type(screen.getByLabelText('Your question'), 'Should I learn C++ or stay with Python for quantitative finance roles in 2027?');
    await user.click(screen.getByRole('button', { name: 'Check my request' }));
    const panel = await screen.findByRole('region', { name: 'Suggestions for your request' });
    expect(within(panel).getByText("Good fit: this is close to Kiran's experience (Quant developer).")).toBeTruthy();
    expect(within(panel).getByText("Clear and specific. It's ready to send.")).toBeTruthy();
  });

  it('hides the result once the request changes, until it is checked again', async () => {
    const { user } = await openMentor('Kiran Shetty');
    await user.type(screen.getByLabelText('What have you already tried?'), 'Did two courses on derivatives pricing and asked a senior at a trading firm.');
    const question = screen.getByLabelText('Your question');
    await user.type(question, 'Should I learn C++ or stay with Python for quantitative finance roles in 2027?');
    await user.click(screen.getByRole('button', { name: 'Check my request' }));
    await screen.findByRole('region', { name: 'Suggestions for your request' });

    await user.clear(question);
    await user.type(question, 'Any advice?');
    expect(screen.queryByRole('region', { name: 'Suggestions for your request' })).toBeNull();
    expect(screen.getByText("You've changed your request since it was checked. Check it again for new tips.")).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Check again' }));
    const panel = await screen.findByRole('region', { name: 'Suggestions for your request' });
    expect(within(panel).queryByText("Clear and specific. It's ready to send.")).toBeNull();
    expect(screen.queryByText(/You've changed your request/)).toBeNull();
  });

  it('never shows a result that arrives after the request was edited as current', async () => {
    const coach = mockApi.coachRequest.bind(mockApi);
    let release = () => {};
    vi.spyOn(mockApi, 'coachRequest').mockImplementationOnce(
      (input) => new Promise((resolve) => (release = () => resolve(coach(input)))),
    );
    const { user } = await openMentor('Kiran Shetty');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Check my request' }));
    await user.type(screen.getByLabelText('Your question'), ' Thanks!');
    release();
    expect(await screen.findByText("You've changed your request since it was checked. Check it again for new tips.")).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Suggestions for your request' })).toBeNull();
  });

  it('still lets the student send when the check fails', async () => {
    vi.spyOn(mockApi, 'coachRequest').mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'Offline'));
    const { user } = await openMentor('Sana Kapoor');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Check my request' }));
    expect(await screen.findByText("Couldn't check your request just now. You can still send it.")).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send request' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
