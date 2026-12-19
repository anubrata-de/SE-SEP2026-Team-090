import { CircleDashed, Minus, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { BAND_LABEL, BAND_TONE } from '@/constants/tone';
import type { PerformanceBand } from '@/types';

const BAND_ICON: Record<PerformanceBand, LucideIcon> = { HIGH: TrendingUp, LOW: TrendingDown, STEADY: Minus, NEW: CircleDashed };

export function BandBadge({ band }: { band: PerformanceBand }) {
  const Icon = BAND_ICON[band];
  return (
    <Badge variant={BAND_TONE[band]}>
      <Icon aria-hidden="true" />
      {BAND_LABEL[band]}
    </Badge>
  );
}

/** The band as its icon alone, with the name on hover. */
export function BandMark({ band }: { band: PerformanceBand }) {
  const Icon = BAND_ICON[band];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={BAND_LABEL[band]} className="inline-flex">
          <Badge variant={BAND_TONE[band]} className="px-2">
            <Icon aria-hidden="true" />
          </Badge>
        </span>
      </TooltipTrigger>
      <TooltipContent>{BAND_LABEL[band]}</TooltipContent>
    </Tooltip>
  );
}
