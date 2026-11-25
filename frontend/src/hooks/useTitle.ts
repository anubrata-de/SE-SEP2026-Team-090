import { useEffect } from 'react';

/** Sets the browser tab title so each page is announced and bookmarkable by name. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Mentor Connect` : 'Mentor Connect';
  }, [title]);
}
