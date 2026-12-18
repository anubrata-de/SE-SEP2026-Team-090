import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getDb } from '@/mocks/core';
import { choose, currentPath, heading, renderApp, seedUser } from '../../setup/render';

const profileOf = (name: string) => getDb().student_profiles.find((p) => p.user_id === seedUser(name).id)!;

async function open(as: Parameters<typeof renderApp>[1] = 'student') {
  const view = await renderApp('/student/profile', as);
  await heading('Your profile');
  await screen.findByRole('button', { name: /Save profile/ });
  return view;
}

describe("the student's profile", () => {
  it('saves the level, graduation, summary, links and tags', async () => {
    const { user } = await open();
    await user.click(screen.getByLabelText('Diploma'));
    await choose(user, 'Expected graduation', String(new Date().getFullYear() + 2));
    const summary = screen.getByLabelText(/Your situation/);
    await user.clear(summary);
    await user.type(summary, 'Deciding between a job and a master’s.');
    const github = screen.getByRole('textbox', { name: /GitHub/ });
    await user.clear(github);
    await user.type(github, 'https://github.com/aarav');
    await user.click(screen.getByRole('button', { name: 'Startup' }));
    await user.click(screen.getByRole('button', { name: /Save profile/ }));

    expect(await screen.findByText('Profile saved')).toBeTruthy();
    const saved = profileOf('Aarav Sen');
    expect(saved).toMatchObject({
      level: 'DIPLOMA',
      expected_graduation: String(new Date().getFullYear() + 2),
      summary: 'Deciding between a job and a master’s.',
      github_url: 'https://github.com/aarav',
    });
    expect(saved.tag_ids).toContain(getDb().tags.find((t) => t.name === 'Startup')!.id);
  });

  it('keeps an expected graduation year that is no longer in the list', async () => {
    profileOf('Aarav Sen').expected_graduation = '2019';
    await open();
    expect(screen.getByLabelText('Expected graduation').textContent).toBe('2019');
  });

  it('previews the links as icons once they are full https:// links', async () => {
    const { user } = await open();
    const preview = () => screen.queryByRole('list', { name: "Aarav Sen's links" });
    const linkedIn = screen.getByRole('textbox', { name: /LinkedIn/ });
    await user.clear(linkedIn);
    await user.type(linkedIn, 'linkedin.com/in/aarav');
    expect(preview()?.querySelector('a[href*="linkedin"]') ?? null).toBeNull();
    await user.clear(linkedIn);
    await user.type(linkedIn, 'https://www.linkedin.com/in/aarav');
    await waitFor(() => expect(within(preview()!).getByRole('link', { name: /LinkedIn/ })).toBeTruthy());
  });

  it('shows an error from the API, such as a link on the wrong site', async () => {
    const { user } = await open();
    const github = screen.getByRole('textbox', { name: /GitHub/ });
    await user.clear(github);
    await user.type(github, 'https://gitlab.com/aarav');
    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    // Shown as a toast: this page doesn't pass link errors to ProfileLinkFields.
    expect(await screen.findByText("That isn't a GitHub profile link.")).toBeTruthy();
  });
});

describe('adding an interest or skill (D-18)', () => {
  const skills = () => within(screen.getByRole('group', { name: 'Skills' }));

  it('tidies the term, selects it, and saves it with the profile', async () => {
    const { user } = await open();
    const add = screen.getByRole('button', { name: 'Add skill' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    await user.type(screen.getByRole('combobox', { name: 'New skill' }), 'neural networks');
    await user.click(add);
    expect(await screen.findByText('Neural network selected')).toBeTruthy();
    expect(skills().getByRole('button', { name: 'Neural network' }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByRole('combobox', { name: 'New skill' }) as HTMLInputElement).value).toBe('');

    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    expect(await screen.findByText('Profile saved')).toBeTruthy();
    expect(profileOf('Aarav Sen').tag_ids).toContain(getDb().tags.find((t) => t.name === 'Neural network')!.id);
  });

  it('picks the existing tag on Enter, without saving the profile', async () => {
    const { user } = await open();
    const before = getDb().tags.length;
    await user.type(screen.getByRole('combobox', { name: 'New skill' }), 'sql{Enter}');
    expect(await screen.findByText('SQL selected')).toBeTruthy();
    expect(skills().getAllByRole('button', { name: 'SQL' })).toHaveLength(1);
    expect(getDb().tags).toHaveLength(before);
    expect(screen.queryByText('Profile saved')).toBeNull();
  });

  it('says why a term was refused', async () => {
    const { user } = await open();
    await user.type(screen.getByRole('combobox', { name: 'New interest' }), 'blockchain{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe('This term has been retired.');
  });

  it('suggests existing skills by any word while typing, and picks one with a click', async () => {
    const { user } = await open();
    const box = screen.getByRole('combobox', { name: 'New skill' });
    await user.type(box, 'des');
    const list = await screen.findByRole('listbox', { name: 'Matching skills' });
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['System design', 'Add “Des”']);
    await user.click(within(list).getByRole('option', { name: 'System design' }));
    expect(await screen.findByText('System design selected')).toBeTruthy();
    expect(skills().getByRole('button', { name: 'System design' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('listbox')).toBeNull();

    // Already on the profile: still offered, marked as selected.
    await user.type(box, 'system design');
    await waitFor(() =>
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['System design Selected']),
    );
  });

  it('moves through the suggestions with the arrow keys and picks with Enter', async () => {
    const { user } = await open();
    const box = screen.getByRole('combobox', { name: 'New skill' });
    const before = getDb().tags.length;
    await user.type(box, 'des');
    await screen.findByRole('listbox', { name: 'Matching skills' });
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    const highlighted = screen.getByRole('option', { selected: true });
    expect(highlighted.textContent).toBe('System design');
    expect(box.getAttribute('aria-activedescendant')).toBe(highlighted.id);
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('Add “Des”');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(await screen.findByText('System design selected')).toBeTruthy();
    expect(getDb().tags).toHaveLength(before);
  });

  it('offers the typed text, tidied, when no skill matches', async () => {
    const { user } = await open();
    await user.type(screen.getByRole('combobox', { name: 'New skill' }), 'golangs');
    const list = await screen.findByRole('listbox', { name: 'Matching skills' });
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['Add “Golang”']);
    await user.click(within(list).getByRole('option', { name: 'Add “Golang”' }));
    expect(await screen.findByText('Golang selected')).toBeTruthy();
    expect(getDb().tags.find((t) => t.name === 'Golang')).toMatchObject({ type: 'SKILL', active: true });
  });
});

describe('the account card', () => {
  it('saves a new name, and refuses one that is too short', async () => {
    const { user } = await open();
    const name = screen.getByLabelText('Name');
    const save = () => screen.getByRole('button', { name: /Save name/ }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    await user.clear(name);
    await user.type(name, 'A');
    expect(screen.getByText('Enter your name.')).toBeTruthy();
    expect(save().disabled).toBe(true);
    await user.type(name, 'arav S.');
    await user.click(save());
    expect(await screen.findByText('Name saved')).toBeTruthy();
    expect(seedUser('Aarav S.')).toBeTruthy();
  });

  it('never lets the email be edited, and says who cannot see it', async () => {
    await open();
    expect((screen.getByLabelText('Email') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/never shown to mentors/)).toBeTruthy();
  });

  it('deactivates the account after asking, and logs out (R10)', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Deactivate/ }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Your account is deactivated')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/')); // the sign-in page
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeTruthy();
    expect(seedUser('Aarav Sen').account_status).toBe('DEACTIVATED');
  });
});

describe("a new student's first full save", () => {
  const karan = () => seedUser('Karan Malhotra'); // signed up, no pathway or domain yet

  async function fillIn() {
    const { user } = await renderApp('/student/profile', { email: karan().email });
    await heading('Your profile');
    await user.click(await screen.findByRole('button', { name: 'Job' }));
    await user.click(screen.getByRole('button', { name: 'Data science' }));
    await user.click(screen.getByRole('button', { name: /Save and send for verification/ }));
  }

  it('needs a pathway and a domain before it is sent', async () => {
    const { user } = await renderApp('/student/profile', { email: karan().email });
    await heading('Your profile');
    await user.click(await screen.findByRole('button', { name: /Save and send for verification/ }));
    expect(screen.getByText("Choose at least one decision you're facing.")).toBeTruthy();
    expect(screen.getByText('Choose at least one interest.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Job' }));
    await user.click(screen.getByRole('button', { name: /Save and send for verification/ }));
    expect(screen.queryByText("Choose at least one decision you're facing.")).toBeNull();
    expect(screen.getByText('Choose at least one interest.')).toBeTruthy();
    expect(profileOf('Karan Malhotra').tag_ids).toEqual([]);
  });

  it('sends the profile for verification (D-11)', async () => {
    await fillIn();
    expect(await screen.findByText('Profile sent for verification')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/pending'));
    expect(karan().verification_status).toBe('PENDING');
  });

  it('verifies the account at once while automatic verification is on (D-17)', async () => {
    getDb().settings.auto_verify_students = true;
    await fillIn();
    expect(await screen.findByText('Profile saved and your account is verified')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/student'));
    expect(karan().verification_status).toBe('VERIFIED');
  });
});

describe('verification banner on the profile', () => {
  it('tells a pending student they are waiting', async () => {
    await open('pending');
    expect(screen.getByText(/waiting for admin verification/)).toBeTruthy();
  });

  it('lets a rejected student resubmit only after saving a change (D-11)', async () => {
    const diya = seedUser('Diya Reddy');
    const { user } = await open({ email: diya.email });
    expect(screen.getByText("Your account wasn't verified")).toBeTruthy();
    expect(screen.getByText(/Fix the details below and save, then resubmit/)).toBeTruthy();
    const resubmit = () => screen.getByRole('button', { name: /Resubmit for verification/ }) as HTMLButtonElement;
    expect(resubmit().disabled).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Research' }));
    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    await screen.findByText('Profile saved');
    await waitFor(() => expect(resubmit().disabled).toBe(false));
    expect(screen.getByText(/You saved a change/)).toBeTruthy();

    await user.click(resubmit());
    expect(await screen.findByText('Resubmitted for verification')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/pending'));
  });
});
