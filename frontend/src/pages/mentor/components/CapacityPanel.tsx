import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useAction } from '@/cachingClient/query';
import { RULES } from '@/constants/rules';
import { cn } from '@/utils/cn';
import type { AvailabilityInput } from '@/types';

/** D-04: capacity 1-5 (default 2) and the accepting-requests switch, editable from the mentor's own pages. */
export function CapacityPanel({ className }: { className?: string }) {
  const profile = useQuery({ queryKey: ['mentor-profile'], queryFn: () => api.getMentorProfile() });
  const save = useAction((input: AvailabilityInput) => api.updateAvailability(input), {
    success: (p, input) =>
      input.accepting_requests !== undefined
        ? p.accepting_requests
          ? 'You are accepting new requests'
          : 'New requests paused'
        : `Capacity set to ${p.capacity}`,
  });
  const p = profile.data;
  const used = p?.places_used ?? 0;
  const full = p ? used >= p.capacity : false;

  return (
    <Card className={className} id="capacity">
      <CardHeader>
        <CardTitle className="text-lg">Your capacity</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {!p ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            <div className="flex flex-col gap-2.5">
              <span className="text-[15px]">
                <strong className="text-xl">{used}</strong> of {p.capacity} places used
              </span>
              <div className="flex gap-1.5" role="img" aria-label={`${used} of ${p.capacity} places used`}>
                {Array.from({ length: Math.max(p.capacity, used) }, (_, i) => (
                  <span key={i} className={cn('h-3 flex-1 rounded-full', i < used ? (full ? 'bg-warning' : 'bg-primary') : 'bg-background shadow-neu-inset-xs')} />
                ))}
              </div>
              <span className="text-sm text-muted-foreground">Active and paused mentorships both count.</span>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="capacity-select">Maximum mentees</Label>
              <Select
                value={String(p.capacity)}
                onValueChange={(v) => save.mutate({ capacity: Number(v) })}
                disabled={save.isPending}
              >
                <SelectTrigger id="capacity-select" aria-describedby="capacity-hint">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: RULES.maxCapacity }, (_, i) => String(i + 1)).map((n) => (
                    <SelectItem key={n} value={n}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span id="capacity-hint" className="text-sm text-muted-foreground">
                Between 1 and {RULES.maxCapacity}. The default is {RULES.defaultCapacity}.
                {p.capacity < used && ' You are above this, so no new mentees until one finishes.'}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="accepting-switch" className="text-[15px]">
                  Accepting new requests
                </Label>
                <Switch
                  id="accepting-switch"
                  checked={p.accepting_requests}
                  disabled={save.isPending}
                  onCheckedChange={(checked) => save.mutate({ accepting_requests: checked })}
                  aria-describedby="accepting-hint"
                />
              </div>
              <span id="accepting-hint" className="text-sm text-muted-foreground">
                Turn this off to pause new requests. Students still see your profile, marked as not accepting.
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
