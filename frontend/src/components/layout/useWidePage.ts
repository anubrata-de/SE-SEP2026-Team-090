import { useMatches } from 'react-router';
import { cn } from '@/utils/cn';

/** Route handle for pages that use the full screen width, such as the dashboards. */
export interface PageHandle {
  wide?: boolean;
}

/**
 * The container class for the header, main area and footer. Wide pages grow to 1680px
 * instead of 1200px, so the dashboards don't leave empty bands on both sides of large screens.
 */
export function useContainerClass(): string {
  const wide = useMatches().some((m) => (m.handle as PageHandle | undefined)?.wide);
  return cn('container', wide && 'min-[1200px]:max-w-[1680px] 2xl:px-10');
}
