import { useEffect, useId, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface FloatingInfoProps {
  /** The notice's title, and the name of the "i" button. */
  title: string;
  children: ReactNode;
  /** How long the notice shows when the page loads, in milliseconds, before it folds into the button. */
  showFor?: number;
}

/**
 * An "i" button fixed to the top-right corner of the page. Its notice shows when the page loads, then folds
 * into the button after a few seconds, unless the pointer or keyboard focus is on it. The button opens and
 * closes it again; so do Escape and a click elsewhere on the page.
 */
export function FloatingInfo({ title, children, showFor = 6000 }: FloatingInfoProps) {
  const [open, setOpen] = useState(true);
  // Only the notice shown on load closes by itself; once someone opens it, it stays until they close it.
  const [autoClose, setAutoClose] = useState(true);
  const [held, setHeld] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open || !autoClose || held) return undefined;
    const timer = window.setTimeout(() => setOpen(false), showFor);
    return () => window.clearTimeout(timer);
  }, [open, autoClose, held, showFor]);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggle = () => {
    setAutoClose(false);
    setOpen((was) => !was);
  };

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false);
  };

  return (
    // The wrapper lets clicks through, so the folded notice's empty space never blocks the page under it.
    <div
      ref={root}
      className="pointer-events-none fixed right-4 top-4 z-40 flex flex-col items-end gap-3 sm:right-6 sm:top-6"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={onBlur}
    >
      <button
        type="button"
        aria-label={title}
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
        className="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-background text-primary shadow-neu-sm transition-shadow hover:shadow-neu focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:shadow-neu-inset-xs"
      >
        <Info className="size-5" aria-hidden="true" />
      </button>
      {/* Hidden with visibility, after the fold animation, so the closed notice can't be read or clicked. */}
      <div
        id={id}
        className={cn(
          'pointer-events-auto flex w-[min(22rem,calc(100vw-2rem))] origin-top-right flex-col gap-1.5 rounded-3xl bg-card p-5 shadow-neu-xl transition-[opacity,transform,visibility] duration-300 ease-out motion-reduce:transition-none',
          open ? 'visible scale-100 opacity-100' : 'invisible -translate-y-2 scale-90 opacity-0',
        )}
      >
        <p className="font-semibold">{title}</p>
        <div className="text-sm leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}
