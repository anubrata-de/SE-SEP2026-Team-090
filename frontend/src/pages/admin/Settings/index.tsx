import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw, Save } from 'lucide-react';
import { api, isApiError } from '@/api';
import { PageHeader } from '@/components/PageHeader';
import { AiUsageCard, RulesAdvice } from '@/pages/admin/Settings/AiCards';
import { QueryView, Spinner } from '@/components/QueryState';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import type { Settings } from '@/types';

interface SettingField {
  key: keyof Settings;
  label: string;
  decision: string;
  /** A number's unit, shown after its box. */
  unit?: string;
  /** An on/off switch, with what it does shown under it. */
  kind?: 'switch';
  hint?: string;
}

const GROUPS: { title: string; fields: SettingField[] }[] = [
  {
    title: 'Requests',
    fields: [
      { key: 'pending_request_limit', label: 'Pending requests per student', unit: 'requests', decision: 'D-01' },
      { key: 'request_expiry_days', label: 'Request expires after', unit: 'days', decision: 'D-02' },
      { key: 'reminder_first_day', label: 'First reminder to the mentor', unit: 'day', decision: 'D-02' },
      { key: 'reminder_second_day', label: 'Second reminder to the mentor', unit: 'day', decision: 'D-02' },
      { key: 'rerequest_cooldown_days', label: 'Wait before re-requesting a mentor', unit: 'days', decision: 'D-03' },
    ],
  },
  {
    title: 'Capacity and limits',
    fields: [
      { key: 'default_capacity', label: 'Default mentor capacity', unit: 'mentees', decision: 'D-04' },
      { key: 'max_capacity', label: 'Maximum mentor capacity', unit: 'mentees', decision: 'D-04' },
      { key: 'ongoing_mentorship_limit', label: 'Ongoing mentorships per student', unit: 'mentorships', decision: 'D-05' },
    ],
  },
  {
    title: 'Request form',
    fields: [
      { key: 'question_min_chars', label: 'Shortest question', unit: 'characters', decision: 'D-06' },
      { key: 'question_max_chars', label: 'Longest question', unit: 'characters', decision: 'D-06' },
    ],
  },
  {
    title: 'Feedback and activity',
    fields: [
      { key: 'feedback_window_days', label: 'Feedback open for', unit: 'days', decision: 'D-07' },
      { key: 'rating_min_count', label: 'Ratings before a mentor sees an average', unit: 'ratings', decision: 'D-07' },
      { key: 'inactivity_nudge_days', label: 'Nudge both after no activity for', unit: 'days', decision: 'D-08' },
      { key: 'stale_flag_days', label: 'Flag as stale after', unit: 'days', decision: 'D-08' },
    ],
  },
  {
    title: 'Verification',
    fields: [
      {
        key: 'auto_verify_students',
        kind: 'switch',
        label: 'Verify new students automatically',
        decision: 'D-17',
        hint: "A new student is verified as soon as their profile is filled in, without waiting in the queue. Students already waiting, students you've rejected, and every mentor still need you.",
      },
    ],
  },
];

const LABELS: Record<string, string> = Object.fromEntries(GROUPS.flatMap((g) => g.fields.map((f) => [f.key, f.label])));

function asText(settings: Settings): Record<string, string> {
  return Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, String(v)]));
}

function SettingsForm({ settings }: { settings: Settings }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setValues(asText(settings));
  }, [settings]);
  const changed = (Object.keys(settings) as (keyof Settings)[]).filter((k) => values[k] !== undefined && values[k] !== String(settings[k]));
  const save = useAction(
    () =>
      api.updateSettings(
        Object.fromEntries(changed.map((k) => [k, typeof settings[k] === 'boolean' ? values[k] === 'true' : Number(values[k])])) as Partial<Settings>,
      ),
    { success: `Saved ${changed.length} setting${changed.length === 1 ? '' : 's'}`, toastError: false },
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    save.mutate(undefined, { onError: (err) => setError(isApiError(err) ? err.message : 'Could not save.') });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
      {error && (
        <Alert variant="destructive" role="alert">
          {error}
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {GROUPS.map((group) => (
          <Card key={group.title}>
            <CardHeader>
              <CardTitle className="text-lg">{group.title}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {group.fields.map((f) => (
                <div key={f.key} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1">
                  <Label htmlFor={f.key} className="flex flex-wrap items-center gap-2 font-medium leading-snug">
                    {f.label}
                    <Badge variant="tag" className="text-xs">
                      {f.decision}
                    </Badge>
                  </Label>
                  {f.kind === 'switch' ? (
                    <>
                      <Switch
                        id={f.key}
                        checked={values[f.key] === 'true'}
                        onCheckedChange={(checked) => setValues((v) => ({ ...v, [f.key]: String(checked) }))}
                        aria-describedby={`${f.key}-hint`}
                      />
                      <span id={`${f.key}-hint`} className="col-span-2 text-sm text-muted-foreground">
                        {f.hint}
                      </span>
                    </>
                  ) : (
                    <span className="flex items-center gap-2">
                      <Input
                        id={f.key}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        className="h-10 w-24 text-right tabular-nums"
                        value={values[f.key] ?? ''}
                        onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                      />
                      <span className="w-24 text-sm text-muted-foreground">{f.unit}</span>
                    </span>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-card px-6 py-4 shadow-neu-md">
        <span className="text-[15px] text-muted-foreground">
          {changed.length ? `${changed.length} unsaved change${changed.length === 1 ? '' : 's'}` : 'No unsaved changes'}
        </span>
        <span className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={!changed.length}
            onClick={() => setValues(asText(settings))}
          >
            <RotateCcw /> Discard
          </Button>
          <Button type="submit" disabled={!changed.length || save.isPending}>
            {save.isPending ? <Spinner /> : <Save />} Save changes
          </Button>
        </span>
      </div>
    </form>
  );
}

/** R14, D-09: every number in the rules is an admin-editable setting, as is the D-17 switch. */
export function AdminSettingsPage() {
  useTitle('Settings');
  const query = useQuery({ queryKey: ['settings'], queryFn: () => api.getSettings() });
  return (
    <>
      <PageHeader
        title="Rule settings"
        description="Every number in the mentoring rules, and whether new students are verified automatically. Changes apply straight away and are recorded in the audit log. The badges show the decision each value comes from."
      />
      <QueryView query={query}>{(s) => <SettingsForm settings={s} />}</QueryView>
      <RulesAdvice labels={LABELS} />
      <AiUsageCard />
    </>
  );
}
