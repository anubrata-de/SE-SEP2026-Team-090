import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// main.tsx runs when imported, so each case loads it fresh into a prepared page.
async function start(html: string) {
  document.body.innerHTML = html;
  vi.resetModules();
  return import('@/main');
}

describe('app entry point', () => {
  it('refuses to start without the #root element', async () => {
    await expect(start('')).rejects.toThrow('Missing #root element');
  });

  it('mounts the app into #root', async () => {
    await start('<div id="root"></div>');
    // Nobody is signed in, so the sign-in page is the home page.
    expect(await screen.findByRole('heading', { name: 'Log in' }, { timeout: 3000 })).toBeTruthy();
    expect(document.getElementById('root')!.childElementCount).toBeGreaterThan(0);
  });
});
