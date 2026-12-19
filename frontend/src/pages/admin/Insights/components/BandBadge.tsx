import { CircleDashed, Minus, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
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
