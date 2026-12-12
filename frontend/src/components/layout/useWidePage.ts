import { useMatches } from 'react-router';
import { cn } from '@/utils/cn';

/** Route handle for pages that use the full screen width, such as the dashboards. */
export interface PageHandle {
  wide?: boolean;
}

/**
 * The container for the header and footer of logged-in pages. It's always the wide one, up to
 * 1680px, so the header keeps the same width and position as you move between pages.
 */
export const frameContainer = cn('container', 'min-[1200px]:max-w-[1680px] 2xl:px-10');

/**
 * The container class for the main area. Wide pages grow to the frame's 1680px instead of 1200px,
 * so the dashboards don't leave empty bands on both sides of large screens.
 */
export function useContainerClass(): string {
  const wide = useMatches().some((m) => (m.handle as PageHandle | undefined)?.wide);
  return wide ? frameContainer : 'container';
}
