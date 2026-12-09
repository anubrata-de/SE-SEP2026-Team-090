import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, isApiError } from '@/api/errors';
import { queryClient } from '@/cachingClient/query';
import { useAuth, useMe } from '@/context/AuthProvider';
import { mockApi } from '@/mocks';
import { profilePath } from '@/routes/guards';
import type { Me } from '@/types';
import { renderApp, renderWithProviders } from '../setup/render';

function WhoAmI() {
  const { user, isLoading } = useAuth();
  return <p>{isLoading ? 'checking' : (user?.name ?? 'signed out')}</p>;
}

describe('auth provider', () => {
  it('treats a session check that fails for another reason as signed out', async () => {
    // Not a 401: the check itself errors (here, the network), and nobody is treated as signed in.
    vi.spyOn(mockApi, 'getMe').mockRejectedValue(new TypeError('Failed to fetch'));
    renderWithProviders(<WhoAmI />);
    expect(await screen.findByText('signed out')).toBeTruthy();
  });

  it('refuses to be used outside its provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // React reports the render error.
    expect(() => render(<WhoAmI />)).toThrow('useAuth must be used inside AuthProvider');
  });

  it('refuses useMe without a signed-in user', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function Profile() {
      return <p>{useMe().name}</p>;
    }
    // Nobody is signed in on the first render, so a page outside RequireAuth would fail loudly.
    expect(() => renderWithProviders(<Profile />)).toThrow('useMe called without a logged-in user');
  });
});

describe('route guards', () => {
  it('shows a spinner while the session is checked', async () => {
    vi.spyOn(mockApi, 'getMe').mockReturnValue(new Promise(() => {}));
    await renderApp('/student');
    expect(screen.getByRole('status').textContent).toBe('Loading');
  });

  it('sends each role to its own profile page', () => {
    const me = (role: Me['role']) => ({ role }) as Me;
    expect(profilePath(me('STUDENT'))).toBe('/student/profile');
    expect(profilePath(me('MENTOR'))).toBe('/mentor/profile');
    expect(profilePath(me('ADMIN'))).toBe('/admin');
  });
});

describe('shared query client', () => {
  const retry = queryClient.getDefaultOptions().queries!.retry as (count: number, error: Error) => boolean;

  it('retries network failures twice, but never an answer from the API', () => {
    expect(retry(0, new Error('offline'))).toBe(true);
    expect(retry(1, new Error('offline'))).toBe(true);
    expect(retry(2, new Error('offline'))).toBe(false);
    const answered = new ApiError(409, 'INVALID_TRANSITION', 'No.');
    expect(isApiError(answered)).toBe(true);
    expect(retry(0, answered)).toBe(false);
  });
});
