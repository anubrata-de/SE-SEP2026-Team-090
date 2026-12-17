import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { getDb } from '@/mocks/core';
import { currentPath, heading, renderApp } from '../setup/render';

async function openMenu(user: Awaited<ReturnType<typeof renderApp>>['user'], name: string) {
  await user.click(await screen.findByRole('button', { name: `Account menu for ${name}` }));
  return screen.findByRole('menu');
}

describe('account menu', () => {
  it('shows who is signed in, and opens their profile', async () => {
    const { user } = await renderApp('/student', 'student');
    const menu = await openMenu(user, 'Aarav Sen');
    expect(within(menu).getByText('Student')).toBeTruthy();
    expect(within(menu).getByText('Verified')).toBeTruthy();
    await user.click(within(menu).getByRole('menuitem', { name: /Profile/ }));
    await waitFor(() => expect(currentPath()).toBe('/student/profile'));
  });

  it('opens notifications', async () => {
    const { user } = await renderApp('/mentor', 'mentor');
    const menu = await openMenu(user, 'Meera Iyer');
    await user.click(within(menu).getByRole('menuitem', { name: /Notifications/ }));
    await waitFor(() => expect(currentPath()).toBe('/notifications'));
  });

  it('has no profile or verification badge for an admin', async () => {
    const { user } = await renderApp('/admin', 'admin');
    const menu = await openMenu(user, 'Program Admin');
    expect(within(menu).queryByRole('menuitem', { name: /Profile/ })).toBeNull();
    expect(within(menu).queryByText('Verified')).toBeNull();
  });

  it('logs out', async () => {
    const { user } = await renderApp('/student', 'student');
    const menu = await openMenu(user, 'Aarav Sen');
    await user.click(within(menu).getByRole('menuitem', { name: /Log out/ }));
    expect(await screen.findByText('Logged out')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(getDb().current_user_id).toBeNull();
  });
});

describe('demo footer', () => {
  it('resets the demo data after asking, and logs out', async () => {
    getDb().settings.pending_request_limit = 9;
    const { user } = await renderApp('/student', 'student');
    expect(await screen.findByText(/Demo mode: generated people and mock data/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Reset demo data/ }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Reset data' }));
    expect(await screen.findByText('Demo data reset')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(getDb().settings.pending_request_limit).toBe(3);
  });

  it('is not shown against the real backend', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_USE_MOCKS', 'false');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 }))); // nobody signed in
    // Loaded fresh, so the provider must come from the same fresh modules as the footer.
    const [{ DemoFooter }, { AuthProvider }] = await Promise.all([import('@/components/layout/DemoFooter'), import('@/context/AuthProvider')]);
    // A data router, because the footer reads the route's handle to size itself.
    const footer = createMemoryRouter([{ path: '/', element: <DemoFooter /> }]);
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <RouterProvider router={footer} />
        </AuthProvider>
      </QueryClientProvider>,
    );
    expect(container.innerHTML).toBe('');
  });
});

describe('navigation counts', () => {
  it('shows open safety reports in red and the verification queue in amber, on both menus', async () => {
    const { user } = await renderApp('/admin', 'admin');
    await heading(/Insights/);
    const main = screen.getByRole('navigation', { name: 'Main' });
    const count = async (name: RegExp) => (await within(main).findByRole('link', { name })).lastElementChild!;
    expect((await count(/^Reports\s*\d+$/)).className).toContain('bg-destructive');
    expect((await count(/^Verification\s*\d+$/)).className).toContain('bg-warning');

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const reports = await screen.findByRole('menuitem', { name: /^Reports\s*\d+$/ });
    expect(reports.lastElementChild!.className).toContain('bg-destructive');
  });
});
