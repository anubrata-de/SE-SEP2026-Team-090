/**
 * Rendering helpers for the jsdom tests.
 *
 * - renderApp(path, as): the whole app (router, guards, header, toasts) on the in-browser mock API,
 *   signed in as a demo account. Use it for pages.
 * - renderWithProviders(ui): one component inside a query client, auth and a router. Use it for
 *   components that need those but not a whole page.
 */
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { App } from '@/App';
import { queryClient } from '@/cachingClient/query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider } from '@/context/AuthProvider';
import { DEMO_ACCOUNTS, mockApi, mockGoogleCredential } from '@/mocks';
import { getDb } from '@/mocks/core';
import { router } from '@/routes';

export type DemoKey = (typeof DEMO_ACCOUNTS)[number]['key'];

export const demo = (key: DemoKey) => DEMO_ACCOUNTS.find((a) => a.key === key)!;

/** The seed user with this name (seed names are unique). */
export function seedUser(name: string) {
  const user = getDb().users.find((u) => u.name === name);
  if (!user) throw new Error(`No seed user called ${name}`);
  return user;
}

/** Start a mock session, exactly as the account chooser would. */
export async function signIn(who: DemoKey | { email: string }) {
  const email = typeof who === 'string' ? demo(who).email : who.email;
  const result = await mockApi.signInWithGoogle({ credential: mockGoogleCredential({ email }) });
  if (result.status !== 'LOGGED_IN') throw new Error(`${email} has no account`);
  return result.user;
}

/** Render the app at `path`, signed in as `as` (or signed out). */
export async function renderApp(path: string, as?: DemoKey | { email: string }) {
  if (as) await signIn(as);
  queryClient.clear();
  await router.navigate(path);
  const user = userEvent.setup();
  const view = render(<App />);
  return { user, ...view };
}

/** The current route's path, after redirects. */
export const currentPath = () => router.state.location.pathname;

export function renderWithProviders(ui: ReactElement, { path = '/', route = '*' }: { path?: string; route?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const user = userEvent.setup();
  const view = render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <TooltipProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path={route} element={ui} />
              <Route path="*" element={<p>Navigated away</p>} />
            </Routes>
          </MemoryRouter>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { user, client, ...view };
}

/** Wait for a page's main heading, which appears once its data has loaded. */
export const heading = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name }, { timeout: 3000 });

type User = ReturnType<typeof userEvent.setup>;

/** Pick an option from one of the app's dropdowns (Radix Select), found by its label. */
export async function choose(user: User, label: string | RegExp, option: string | RegExp) {
  await user.click(screen.getByLabelText(label));
  await user.click(await screen.findByRole('option', { name: option }));
}

/** The mock database row for a seed mentor's profile, to set up a case before rendering. */
export function mentorProfileOf(name: string) {
  const id = seedUser(name).id;
  return getDb().mentor_profiles.find((p) => p.user_id === id)!;
}
