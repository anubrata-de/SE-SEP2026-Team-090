import { Link } from 'react-router';
import { ArrowRight, CalendarCheck, CircleCheck, GraduationCap, Lock, MessageSquare, Search, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '@/context/AuthProvider';
import { homePath } from '@/routes/guards';
import { Logo } from '@/components/Logo';
import { DemoFooter } from '@/components/layout/DemoFooter';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useTitle } from '@/hooks/useTitle';

const STEPS = [
  { icon: Search, title: 'Find a mentor', body: 'Search verified graduates by pathway, domain and skill. Suggestions explain why each mentor fits.' },
  { icon: MessageSquare, title: 'Ask a specific question', body: 'Say what decision you face and what you have tried. Mentors reply within 7 days or the request expires.' },
  { icon: CalendarCheck, title: 'Meet when both agree', body: 'Talk in a private thread, then book a call only when both of you confirm the time.' },
];

const PROMISES = [
  { icon: ShieldCheck, title: 'Verified people only', body: 'An admin checks every student and every mentor before they can send or receive requests.' },
  { icon: Lock, title: 'Contact details stay private', body: 'Phone numbers and emails are never shown. The thread and meeting links are the only channels.' },
  { icon: UserRound, title: 'Fair to mentors', body: 'Mentors set their own capacity, and students can hold at most 3 pending requests at a time.' },
];

export function LandingPage() {
  useTitle('');
  const { user } = useAuth();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-card">
        <div className="container flex min-h-16 flex-wrap items-center justify-between gap-3 py-2">
          <Logo />
          <nav aria-label="Account" className="flex items-center gap-2">
            {user ? (
              <Button asChild>
                <Link to={homePath(user)}>
                  Go to your dashboard <ArrowRight />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost">
                  <Link to="/login">Log in</Link>
                </Button>
                <Button asChild>
                  <Link to="/register">Create account</Link>
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main id="main" className="flex-1">
        <section className="bg-ink text-primary-foreground">
          <div className="container flex flex-col gap-8 py-16 sm:py-24">
            <div className="flex max-w-3xl flex-col gap-6">
              <h1 className="text-4xl font-bold leading-tight sm:text-5xl">Career guidance from people who have walked the path.</h1>
              <p className="text-lg leading-relaxed text-ink-muted sm:text-xl">
                IIT Madras BS students near graduation, matched with alumni who made the same decisions: jobs, higher studies,
                startups and research.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg" className="bg-primary-foreground text-ink hover:bg-primary-soft">
                <Link to="/register">
                  <GraduationCap /> I'm a student
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-ink-muted bg-transparent text-primary-foreground hover:bg-subtle">
                <Link to="/apply">
                  <UserRound /> I'm a graduate and want to mentor
                </Link>
              </Button>
            </div>
            <ul className="flex flex-wrap gap-x-8 gap-y-3 text-base">
              {['Every mentor is a verified graduate', 'Your contact details are never shared', 'Sessions happen only when both agree'].map((p) => (
                <li key={p} className="flex items-center gap-2.5">
                  <CircleCheck className="size-5 text-primary-tint" aria-hidden="true" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="container flex flex-col gap-8 py-16">
          <h2 className="text-[28px] font-bold">How it works</h2>
          <ol className="grid gap-4 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <Card className="flex h-full flex-col gap-3 p-6">
                  <span className="flex items-center gap-3">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
                      <step.icon className="size-5" aria-hidden="true" />
                    </span>
                    <span className="text-sm font-semibold text-muted-foreground">Step {i + 1}</span>
                  </span>
                  <h3 className="text-lg font-bold">{step.title}</h3>
                  <p className="text-[15px] leading-relaxed text-subtle">{step.body}</p>
                </Card>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-t bg-card">
          <div className="container grid gap-8 py-16 md:grid-cols-3">
            {PROMISES.map((p) => (
              <div key={p.title} className="flex flex-col gap-2">
                <p.icon className="size-6 text-primary" aria-hidden="true" />
                <h3 className="text-lg font-bold">{p.title}</h3>
                <p className="text-[15px] leading-relaxed text-subtle">{p.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
      <DemoFooter />
    </div>
  );
}
