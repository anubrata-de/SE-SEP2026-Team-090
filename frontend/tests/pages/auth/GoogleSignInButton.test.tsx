import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The button picks Google or the demo chooser when its module loads, and keeps Google's script
// state at module level, so each case loads it fresh with the settings it needs.
async function load(env: { mocks?: boolean; devSignIn?: boolean; clientId?: string }) {
  vi.resetModules();
  vi.stubEnv('VITE_USE_MOCKS', env.mocks ? 'true' : 'false');
  vi.stubEnv('VITE_DEV_SIGN_IN', env.devSignIn ? 'true' : 'false');
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', env.clientId ?? '');
  const [button, chooser] = await Promise.all([
    import('@/pages/auth/components/GoogleSignInButton'),
    import('@/pages/auth/components/MockGoogleButton'),
  ]);
  return { GoogleSignInButton: button.GoogleSignInButton, chooserCredential: chooser.chooserCredential };
}

/** A stand-in for Google Identity Services on window.google. */
function fakeGoogle() {
  const id = { initialize: vi.fn(), renderButton: vi.fn() };
  vi.stubGlobal('google', { accounts: { id } });
  /** Google calling back with an ID token, as after the user picks an account. */
  const respond = (credential: string) => id.initialize.mock.calls[0]![0].callback({ credential });
  return { id, respond };
}

const googleScript = () => document.head.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');

afterEach(() => {
  googleScript()?.remove();
});

describe('Google sign-in button', () => {
  it('says how to set it up when there is no client ID', async () => {
    const { GoogleSignInButton } = await load({ clientId: '' });
    render(<GoogleSignInButton onCredential={vi.fn()} />);
    expect(within(screen.getByRole('alert')).getByText(/Add VITE_GOOGLE_CLIENT_ID to frontend\/\.env\.local/)).toBeTruthy();
  });

  it("renders Google's button and passes on the ID token", async () => {
    const { GoogleSignInButton } = await load({ clientId: 'client-123' });
    const google = fakeGoogle();
    const onCredential = vi.fn();
    render(<GoogleSignInButton onCredential={onCredential} text="signin_with" />);
    await waitFor(() => expect(google.id.renderButton).toHaveBeenCalled());
    expect(google.id.initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: 'client-123', ux_mode: 'popup', auto_select: false }));
    // jsdom has no layout, so the width is clamped to Google's minimum of 200 px.
    expect(google.id.renderButton.mock.calls[0]![1]).toMatchObject({ text: 'signin_with', width: 200 });
    google.respond('id-token');
    expect(onCredential).toHaveBeenCalledWith('id-token');
  });

  it('sets Google up once, and passes tokens to the button on screen', async () => {
    const { GoogleSignInButton } = await load({ clientId: 'client-123' });
    const google = fakeGoogle();
    const first = vi.fn();
    const second = vi.fn();
    const one = render(<GoogleSignInButton onCredential={first} />);
    await waitFor(() => expect(google.id.renderButton).toHaveBeenCalledTimes(1));
    one.unmount();
    const two = render(<GoogleSignInButton onCredential={second} />);
    await waitFor(() => expect(google.id.renderButton).toHaveBeenCalledTimes(2));
    expect(google.id.initialize).toHaveBeenCalledTimes(1);
    google.respond('token');
    expect(second).toHaveBeenCalledWith('token');
    expect(first).not.toHaveBeenCalled();
    two.unmount();
    expect(() => google.respond('late')).not.toThrow();
  });

  it("loads Google's script when it isn't on the page yet", async () => {
    const { GoogleSignInButton } = await load({ clientId: 'client-123' });
    render(<GoogleSignInButton onCredential={vi.fn()} busy />);
    const script = googleScript()!;
    expect(script.async).toBe(true);
    const google = fakeGoogle();
    script.dispatchEvent(new Event('load'));
    await waitFor(() => expect(google.id.renderButton).toHaveBeenCalled());
    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();
  });

  it('says when the script fails to load, and tries again next time', async () => {
    const { GoogleSignInButton } = await load({ clientId: 'client-123' });
    const one = render(<GoogleSignInButton onCredential={vi.fn()} />);
    googleScript()!.dispatchEvent(new Event('error'));
    expect(await screen.findByText(/Couldn't load Google sign-in/)).toBeTruthy();
    expect(googleScript()).toBeNull();
    one.unmount();
    render(<GoogleSignInButton onCredential={vi.fn()} />);
    expect(googleScript()).toBeTruthy();
  });

  it('ignores a script that finishes loading after the button is gone', async () => {
    const { GoogleSignInButton } = await load({ clientId: 'client-123' });
    const view = render(<GoogleSignInButton onCredential={vi.fn()} />);
    view.unmount();
    const google = fakeGoogle();
    googleScript()!.dispatchEvent(new Event('load'));
    await new Promise((r) => setTimeout(r, 0));
    expect(google.id.renderButton).not.toHaveBeenCalled();
  });

  it('shows the demo account chooser in mock mode', async () => {
    const { GoogleSignInButton } = await load({ mocks: true });
    render(<GoogleSignInButton onCredential={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
    expect(googleScript()).toBeNull();
  });
});

describe('development sign-in (DEV_FAKE_GOOGLE)', () => {
  it("sends the backend's development credential from the chooser", async () => {
    const { GoogleSignInButton, chooserCredential } = await load({ devSignIn: true });
    expect(chooserCredential({ email: 'a@alumni.iitm.ac.in', name: 'A B' })).toBe('dev:a@alumni.iitm.ac.in:A B');
    expect(chooserCredential({ email: 'a@alumni.iitm.ac.in' })).toBe('dev:a@alumni.iitm.ac.in');

    const user = userEvent.setup();
    const onCredential = vi.fn();
    render(<GoogleSignInButton onCredential={onCredential} />);
    await user.click(screen.getByRole('button', { name: 'Continue with Google' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Development sign-in: the local backend accepts these without Google/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText('IITM email'), '  new.mentor@alumni.iitm.ac.in ');
    await user.click(within(dialog).getByRole('button', { name: /Continue/ }));
    expect(onCredential).toHaveBeenCalledWith('dev:new.mentor@alumni.iitm.ac.in');
  });
});
