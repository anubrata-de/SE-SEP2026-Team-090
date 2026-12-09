/**
 * Setup for the jsdom tests (*.test.tsx): browser APIs jsdom lacks that Radix and Sonner use,
 * and a fresh DOM, mock database and storage for every test.
 */
import { cleanup } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, vi } from 'vitest';
import { queryClient } from '@/cachingClient/query';
import { clock, resetDb } from '@/mocks';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

const proto = window.HTMLElement.prototype as HTMLElement & Record<string, unknown>;
proto.hasPointerCapture ??= () => false;
proto.setPointerCapture ??= () => {};
proto.releasePointerCapture ??= () => {};
proto.scrollIntoView ??= () => {};

window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

window.scrollTo = () => {};

beforeEach(() => {
  window.localStorage.clear();
  clock.reset();
  resetDb();
});

afterEach(() => {
  cleanup();
  // Sonner keeps toasts in a module-level store and replays the undismissed ones to the next
  // <Toaster>, so without this a toast from one test would show up in the next.
  toast.dismiss();
  queryClient.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
