import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, CircleX, PlugZap, Sparkles } from 'lucide-react';
import { api } from '@/api';
import { AiList, AiPanel, useAiTask } from '@/components/Ai';
import { QueryView, Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ProviderCheck } from '@/types';

/** AI suggestions for the rule numbers, each with a reason. The admin decides; nothing changes by itself. */
export function RulesAdvice({ labels }: { labels: Record<string, string> }) {
  return (
    <AiPanel
      task="admin/rules-advice"
      input={() => ({})}
      label="Suggest changes from the numbers"
      title="Suggested changes"
      render={(out) => (
        <AiList
          items={out.advice.map((a) => (
            <>
              <strong>{labels[a.key] ?? a.key}</strong>: {a.current} → {a.suggested}. {a.reason}
            </>
          ))}
          empty="The numbers don't point to any change right now."
        />
      )}
    />
  );
}

/** Whether AI is on, which providers it uses, how much it has been used this week, and a live connection test. */
export function AiUsageCard() {
  const usage = useQuery({ queryKey: ['ai-usage'], queryFn: () => api.getAiUsage() });
  const [checks, setChecks] = useState<ProviderCheck[] | null>(null);
  const test = useAiTask('admin/test', (out) => setChecks(out.results));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-5 text-ai" aria-hidden="true" /> AI help
        </CardTitle>
        <CardDescription>
          Free-tier AI with a backup provider. Prompts never include email addresses, and admin features see counts only, never messages or notes.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <QueryView query={usage}>
          {(u) => (
            <div className="flex flex-col gap-4 text-[15px]">
              <p>
                {u.enabled ? (
                  <>
                    <strong className="text-success">On.</strong> Each person can use it {u.daily_limit} times a day.
                  </>
                ) : (
                  <>
                    <strong className="text-warning">Off.</strong> Add an AI key on the server to turn it on.
                  </>
                )}
              </p>
              {u.providers.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {u.providers.map((p, i) => (
                    <li key={p.name} className="text-sm">
                      {i === 0 ? 'Main' : 'Backup'}: {p.name} · {p.model}
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <h3 className="mb-1 text-sm font-semibold">Uses in the last {u.days.length} days</h3>
                  {u.days.some((d) => d.calls) ? (
                    <ul className="text-sm tabular-nums">
                      {u.days.filter((d) => d.calls).map((d) => (
                        <li key={d.date}>
                          {d.date}: {d.calls}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">Not used yet.</p>
                  )}
                </div>
                <div>
                  <h3 className="mb-1 text-sm font-semibold">Most used, last 30 days</h3>
                  {u.features.length ? (
                    <ul className="text-sm tabular-nums">
                      {u.features.map((f) => (
                        <li key={f.feature}>
                          {f.feature}: {f.calls}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">Not used yet.</p>
                  )}
                </div>
              </div>
              {u.enabled && (
                <div className="flex flex-col gap-2">
                  <Button variant="outline" className="w-fit" onClick={() => test.mutate({})} disabled={test.isPending}>
                    {test.isPending ? <Spinner /> : <PlugZap />} Test connection
                  </Button>
                  {checks && (
                    <ul className="flex flex-col gap-1 text-sm" aria-label="Connection test">
                      {checks.map((c) => (
                        <li key={c.name} className="flex items-center gap-1.5">
                          {c.ok ? <CircleCheck className="size-4 text-success" aria-hidden="true" /> : <CircleX className="size-4 text-destructive-text" aria-hidden="true" />}
                          {c.name} ({c.model}): {c.ok ? `answered in ${c.ms} ms` : `failed: ${c.error}`}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </QueryView>
      </CardContent>
    </Card>
  );
}
