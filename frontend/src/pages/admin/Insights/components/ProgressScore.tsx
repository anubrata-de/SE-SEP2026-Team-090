import { ArrowDownRight, ArrowRight, ArrowUpRight, type LucideIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { PROGRESS_FLAG_LABEL, TREND_LABEL } from '@/constants/labels';
import { RULES } from '@/constants/rules';
import { BAND_LABEL, TONE } from '@/constants/tone';
import { cn } from '@/utils/cn';
import { HEALTH, percent } from '@/utils/health';
import type { StudentPerformanceRow, Trend } from '@/types';
import { BandBadge } from './BandBadge';

const WEIGHTS = HEALTH.progressWeights;
const { high: HIGH, steady: STEADY, minDue: MIN_DUE, minWeeks: MIN_WEEKS } = HEALTH.progress;

const PARTS = [
  { key: 'attendance', label: 'Attendance', about: 'Agreed sessions they turned up to' },
  { key: 'rating', label: 'Mentor rating', about: 'How their mentors rate them' },
  { key: 'engagement', label: 'Recent activity', about: 'Sessions, messages and feedback lately, against their usual' },
  { key: 'initiative', label: 'Initiative', about: 'Agreed sessions they proposed themselves' },
] as const;

const MISSING: Record<(typeof PARTS)[number]['key'], string> = {
  attendance: 'No session due yet',
  rating: `Needs ${RULES.ratingMinCount} ratings`,
  engagement: `Needs ${MIN_WEEKS} full weeks`,
  initiative: 'No agreed session yet',
};

const TREND_ICON: Record<Trend, LucideIcon> = { UP: ArrowUpRight, FLAT: ArrowRight, DOWN: ArrowDownRight };
const TREND_TONE: Record<Trend, string> = { UP: TONE.success.text, FLAT: 'text-muted-foreground', DOWN: TONE.destructive.text };

/** What the score means, above the table that shows it. */
export function ProgressGuide() {
  return (
    <div className="flex max-w-prose flex-col gap-2 text-[15px]">
      <p>
        <strong className="font-semibold">Progress is a score out of 100 for how a student's mentoring is going.</strong> It adds up attendance (
        {percent(WEIGHTS.attendance)}), mentors' ratings ({percent(WEIGHTS.rating)}), recent activity ({percent(WEIGHTS.engagement)}) and how many
        sessions they propose ({percent(WEIGHTS.initiative)}). Select a score to see how it was worked out.
      </p>
      <p className="text-sm text-muted-foreground">
        High is {HIGH} or more and Steady is {STEADY} to {HIGH - 1}. Needs support is under {STEADY}, or any score with something listed under Needs
        help. The arrow compares their activity with a month ago. The score uses their whole history, whatever the period.
      </p>
    </div>
  );
}

function whyThisBand({ band, progress }: StudentPerformanceRow): string {
  const { index, flags } = progress;
  if (index === null) {
    const none = 'There is no score until an agreed session is due.';
    return flags.length ? `${none} They need support because of what is listed below.` : none;
  }
  if (flags.length) return `${BAND_LABEL.LOW}, whatever the score, because of what is listed below.`;
  if (band === 'HIGH') return `${BAND_LABEL.HIGH}: ${HIGH} or more.`;
  if (band === 'STEADY') return `${BAND_LABEL.STEADY}: ${STEADY} to ${HIGH - 1}.`;
  if (band === 'LOW') return `${BAND_LABEL.LOW}: under ${STEADY}.`;
  return `An early number, not judged yet. That takes ${MIN_DUE} due sessions, or one plus ${RULES.ratingMinCount} mentor ratings or ${MIN_WEEKS} full weeks.`;
}

/** Each part's value, how much it counts and the points it adds. The points add up to the score. */
function Breakdown({ progress }: { progress: StudentPerformanceRow['progress'] }) {
  // A part with no data is left out, and the others count for more to make up 100%.
  const total = PARTS.reduce((sum, { key }) => sum + (progress[key] === null ? 0 : WEIGHTS[key]), 0);
  return (
    <table className="w-full text-[15px]">
      <thead>
        <tr className="border-b border-border text-left text-sm text-muted-foreground">
          <th className="pb-2 font-medium">Part</th>
          <th className="pb-2 pl-3 text-right font-medium">Result</th>
          <th className="pb-2 pl-3 text-right font-medium">Weight</th>
          <th className="pb-2 pl-3 text-right font-medium">Points</th>
        </tr>
      </thead>
      <tbody>
        {PARTS.map(({ key, label, about }) => {
          const value = progress[key];
          return (
            <tr key={key} className="border-b border-border align-top">
              <th scope="row" className="py-2.5 text-left font-normal">
                <span className="block font-medium">{label}</span>
                <span className="block text-sm text-muted-foreground">{about}</span>
              </th>
              {value === null ? (
                <td colSpan={3} className="py-2.5 pl-3 text-right text-sm text-muted-foreground">
                  {MISSING[key]}, so left out
                </td>
              ) : (
                <>
                  <td className="py-2.5 pl-3 text-right tabular-nums">{percent(value)}</td>
                  <td className="py-2.5 pl-3 text-right tabular-nums">{percent(WEIGHTS[key] / total)}</td>
                  <td className="py-2.5 pl-3 text-right font-medium tabular-nums">{((100 * WEIGHTS[key] * value) / total).toFixed(1)}</td>
                </>
              )}
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <th scope="row" colSpan={3} className="pt-2.5 text-left">
            Score, rounded
          </th>
          <td className="pt-2.5 pl-3 text-right tabular-nums">{progress.index}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function ScoreDialog({ row }: { row: StudentPerformanceRow }) {
  const { index, flags } = row.progress;
  // The API puts the reason behind each flag first, in the same order as the flags.
  const facts = row.reasons.slice(flags.length);
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>
          {row.student.name}: {index === null ? 'no score yet' : `${index} out of 100`}
        </DialogTitle>
        <DialogDescription>{whyThisBand(row)}</DialogDescription>
      </DialogHeader>
      {flags.length > 0 && (
        <ul aria-label="Why they need support" className="flex flex-col gap-2 rounded-2xl bg-destructive-soft px-4 py-3 text-[15px]">
          {flags.map((flag, i) => (
            <li key={flag}>
              <span className="block font-semibold text-destructive-text">{PROGRESS_FLAG_LABEL[flag]}</span>
              {row.reasons[i]}
            </li>
          ))}
        </ul>
      )}
      {index !== null && (
        <>
          <Breakdown progress={row.progress} />
          <p className="text-sm text-muted-foreground">
            Attendance and initiative are pulled towards 50% while there are few sessions, so a perfect start isn't 100% yet. A few ratings are pulled
            towards the platform's average in the same way.
          </p>
        </>
      )}
      {facts.length > 0 && (
        <div className="flex flex-col gap-1.5 text-[15px]">
          <h3 className="font-semibold">What we know</h3>
          <ul className="list-disc pl-5">
            {facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </div>
      )}
    </DialogContent>
  );
}

/** A student's score, which opens how it was worked out, with the trend and the band. */
export function ProgressCell({ row }: { row: StudentPerformanceRow }) {
  const { index, trend } = row.progress;
  const Arrow = trend ? TREND_ICON[trend] : null;
  return (
    // Two lines, so the band can't push the score out of the cell. The grid's own line height is for one.
    <div className="flex flex-col items-start gap-1.5 py-3 leading-normal">
      <div className="flex items-center gap-2 whitespace-nowrap">
        <Dialog>
          <DialogTrigger
            aria-label={`${row.student.name}: ${index === null ? 'no score yet' : `${index} out of 100`}. See how it was worked out`}
            className="rounded underline decoration-dotted decoration-muted-foreground underline-offset-4 hover:text-primary hover:decoration-solid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {index === null ? (
              <span className="text-sm text-muted-foreground">No score yet</span>
            ) : (
              <span className="tabular-nums">
                <span className="text-lg font-semibold">{index}</span>
                <span className="text-sm text-muted-foreground">/100</span>
              </span>
            )}
          </DialogTrigger>
          <ScoreDialog row={row} />
        </Dialog>
        {Arrow && trend && <Arrow role="img" aria-label={TREND_LABEL[trend]} className={cn('size-4', TREND_TONE[trend])} />}
      </div>
      <BandBadge band={row.band} />
    </div>
  );
}
