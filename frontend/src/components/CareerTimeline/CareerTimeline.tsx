import type { ReactNode } from 'react';
import { BadgeCheck, Briefcase, GraduationCap } from 'lucide-react';
import type { CareerEntry } from '@/types';
import { cn } from '@/utils/cn';

/** "2024 – Present · 2 yrs". Years only, so durations round to whole years. */
export function careerDates(entry: CareerEntry, thisYear = new Date().getFullYear()): string {
  const end = entry.end_year ?? thisYear;
  const span = end - entry.start_year;
  const length = span <= 0 ? 'Under a year' : `${span} yr${span === 1 ? '' : 's'}`;
  const range = entry.end_year === entry.start_year ? String(entry.start_year) : `${entry.start_year} – ${entry.end_year ?? 'Present'}`;
  return `${range} · ${length}`;
}

function Node({ icon, last, children }: { icon: ReactNode; last?: boolean; children: ReactNode }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last && <span aria-hidden="true" className="absolute left-5 top-11 h-[calc(100%-2.75rem)] w-px bg-border" />}
      <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-background text-subtle shadow-neu-sm">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">{children}</div>
    </li>
  );
}

/** One career step, as it reads on the timeline. Shared with the profile editor's preview. */
export function CareerStep({ entry }: { entry: CareerEntry }) {
  return (
    <>
      <span className="font-semibold leading-snug">{entry.title}</span>
      <span className="text-[15px] text-subtle">{entry.organisation}</span>
      <span className={cn('text-sm', entry.end_year === null ? 'font-medium text-success' : 'text-muted-foreground')}>{careerDates(entry)}</span>
      {entry.summary && <p className="mt-1 text-[15px] leading-relaxed text-subtle">{entry.summary}</p>}
    </>
  );
}

const ICON = { WORK: Briefcase, STUDY: GraduationCap } as const;

/**
 * A mentor's career path, newest first, in the style of a LinkedIn experience
 * section. The BS graduation closes the timeline: it's the one step admins verified (D-10).
 */
export function CareerTimeline({
  entries,
  graduationYear,
  label = 'Career path',
}: {
  entries: CareerEntry[];
  /** A mentor's verified BS graduation, which closes the timeline. Students have none yet. */
  graduationYear?: number;
  label?: string;
}) {
  return (
    <ol aria-label={label} className="flex flex-col">
      {entries.map((entry, i) => {
        const Icon = ICON[entry.kind];
        return (
          <Node key={`${entry.title}-${entry.start_year}-${i}`} icon={<Icon className="size-5" aria-hidden="true" />}>
            <span className="sr-only">{entry.kind === 'WORK' ? 'Work: ' : 'Study: '}</span>
            <CareerStep entry={entry} />
          </Node>
        );
      })}
      {graduationYear !== undefined && (
      <Node last icon={<GraduationCap className="size-5" aria-hidden="true" />}>
        <span className="font-semibold leading-snug">BS degree</span>
        <span className="text-[15px] text-subtle">Graduated {graduationYear}</span>
        <span className="flex items-center gap-1.5 text-sm font-medium text-success">
          <BadgeCheck className="size-4" aria-hidden="true" /> Graduation verified by an admin
        </span>
      </Node>
      )}
    </ol>
  );
}
