import { CircleDashed, Minus, TrendingDown, TrendingUp, TriangleAlert, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PROGRESS_FLAG_LABEL } from '@/constants/labels';
import { BAND_LABEL, BAND_TONE } from '@/constants/tone';
import type { PerformanceBand, ProgressFlag } from '@/types';

const BAND_ICON: Record<PerformanceBand, LucideIcon> = { HIGH: TrendingUp, LOW: TrendingDown, STEADY: Minus, NEW: CircleDashed };

/** A flagged student needs support whatever their score, so they get a warning rather than the icon of a low score. */
function BandIcon({ band, flagged }: { band: PerformanceBand; flagged: boolean }) {
  const Icon = BAND_ICON[band];
  return flagged ? <TriangleAlert aria-hidden="true" /> : <Icon aria-hidden="true" />;
}

export function BandBadge({ band, flagged = false }: { band: PerformanceBand; flagged?: boolean }) {
  return (
    <Badge variant={BAND_TONE[band]}>
      <BandIcon band={band} flagged={flagged} />
      {BAND_LABEL[band]}
    </Badge>
  );
}

/** The band as its icon alone, with the name on hover, and what was flagged if that's why. */
export function BandMark({ band, flags }: { band: PerformanceBand; flags: ProgressFlag[] }) {
  const name = flags.length ? `${BAND_LABEL[band]}: ${flags.map((flag) => PROGRESS_FLAG_LABEL[flag].toLowerCase()).join(', ')}` : BAND_LABEL[band];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={name} className="inline-flex">
          <Badge variant={BAND_TONE[band]} className="px-2">
            <BandIcon band={band} flagged={flags.length > 0} />
          </Badge>
        </span>
      </TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  );
}
