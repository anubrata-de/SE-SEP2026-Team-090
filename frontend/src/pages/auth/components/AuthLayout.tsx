import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { CircleCheck } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { DemoFooter } from '@/components/layout/DemoFooter';

const PROMISES = [
  'Every mentor is a verified graduate',
  'Your contact details are never shared',
  'Sessions happen only when both of you agree a time',
];

/** The canvas's split log-in layout: brand panel on the left, form on the right. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex flex-1 flex-col lg:flex-row">
        <section className="flex flex-col justify-between gap-10 bg-ink px-6 py-10 text-primary-foreground sm:px-12 lg:w-[46%] lg:py-16">
          <Link to="/" className="w-fit rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-tint">
            <Logo inverted className="text-xl" />
          </Link>
          <div className="hidden max-w-md flex-col gap-6 sm:flex">
            <h1 className="text-4xl font-bold leading-tight lg:text-[44px]">
              Career guidance from people who have walked the path.
            </h1>
            <p className="text-lg leading-relaxed text-ink-muted">
              IIT Madras BS students near graduation, matched with alumni who made the same decisions: jobs, higher
              studies, startups and research.
            </p>
            <ul className="flex flex-col gap-3.5">
              {PROMISES.map((p) => (
                <li key={p} className="flex items-start gap-3 text-base">
                  <CircleCheck className="mt-0.5 size-5 shrink-0 text-primary-tint" aria-hidden="true" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <p className="hidden text-sm text-ink-muted sm:block">Team 090 · Software Engineering project · Sep 2026</p>
        </section>
        <section className="flex flex-1 items-start justify-center bg-background px-4 py-10 sm:px-10 lg:items-center lg:py-16">
          {children}
        </section>
      </div>
      <DemoFooter />
    </div>
  );
}
