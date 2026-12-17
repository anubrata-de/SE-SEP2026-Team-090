import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Check } from 'lucide-react';
import { LogoMark } from '@/components/Logo';
import { DemoFooter } from '@/components/layout/DemoFooter';
import { cn } from '@/utils/cn';

const PROMISES = [
  'Every mentor is a verified graduate',
  'Your contact details are never shared',
  'Sessions happen only when both of you agree a time',
];

/**
 * The canvas's log-in layout: the pitch on the left, the raised form card on the right, on one soft-UI surface.
 * `top` pins a short card level with the headline instead of centring it beside the pitch.
 */
export function AuthLayout({ children, align = 'center' }: { children: ReactNode; align?: 'center' | 'top' }) {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="container flex flex-1 flex-col py-10 lg:py-14">
        <div className="flex flex-1 flex-wrap items-center gap-10 lg:gap-14">
          <section className="flex min-w-0 flex-[1_1_480px] flex-col gap-8">
            <Link
              to="/"
              className="flex w-fit items-center gap-3.5 rounded-2xl text-[22px] font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4"
            >
              <span className="flex size-[52px] items-center justify-center rounded-2xl bg-background shadow-neu">
                <LogoMark />
              </span>
              Mentor Connect
            </Link>
            <div className="hidden flex-col gap-8 sm:flex">
              <h1 className="max-w-[560px] text-4xl font-bold leading-[1.1] tracking-tight lg:text-5xl">
                Career guidance from people who have walked the path.
              </h1>
              <p className="max-w-[540px] text-lg leading-relaxed text-muted-foreground lg:text-[19px]">
                IIT Madras BS students near graduation, matched with alumni who made the same decisions: jobs, higher
                studies, startups and research.
              </p>
              <ul className="flex flex-col gap-[18px]">
                {PROMISES.map((p) => (
                  <li key={p} className="flex items-center gap-4 text-[17px] font-medium">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-background shadow-neu-sm">
                      <Check className="size-[18px] text-success" strokeWidth={2.5} aria-hidden="true" />
                    </span>
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </section>
          <section
            className={cn(
              'flex min-w-0 flex-[0_1_560px] justify-center',
              // Level with the headline: below the 52px logo and the 32px gap under it.
              align === 'top' && 'self-start lg:mt-[84px]',
            )}
          >
            {children}
          </section>
        </div>
        <p className="mt-10 hidden text-sm text-muted-foreground sm:block">Team 090 · Software Engineering project · Sep 2026</p>
      </div>
      <DemoFooter />
    </div>
  );
}
