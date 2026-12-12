import type { ComponentType } from 'react';

/** Loads a page module only when its route is first visited, so each role downloads only its own screens. */
export function page<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) {
  return async () => ({ Component: (await load())[name] as ComponentType });
}
