import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/context/AuthProvider';
import { RouteErrorPage } from '@/pages/Errors';
import { renderApp } from '../setup/render';

/** A route whose loader fails, so the router shows its error page. */
function renderFailingRoute(failure: () => never) {
  const router = createMemoryRouter([{ path: '/', loader: failure, element: <p>Loaded</p>, errorElement: <RouteErrorPage /> }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('error pages', () => {
  it('shows a general error when a route fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // React Router logs the thrown error.
    renderFailingRoute(() => {
      throw new Error('boom');
    });
    expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the home page' }).getAttribute('href')).toBe('/');
    expect(document.title).toBe('Something went wrong · Mentor Connect');
  });

  it('shows "not found" when a route answers 404', async () => {
    renderFailingRoute(() => {
      throw new Response('', { status: 404 });
    });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });

  it('sends a signed-in user back to their dashboard', async () => {
    await renderApp('/no-such-page', 'student');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
    // The link changes once the session check finishes.
    expect((await screen.findByRole('link', { name: 'Back to your dashboard' })).getAttribute('href')).toBe('/student');
  });
});
