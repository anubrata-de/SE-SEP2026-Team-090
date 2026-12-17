import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import { Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { useAiEnabled, useAiTask } from '@/components/Ai/useAi';
import type { AiInput, AiOutput, AiTask } from '@/types';
import { cn } from '@/utils/cn';

/** A small "✨ …" button that runs an AI task and hands its draft back. Hidden while AI is off. */
export function AiButton<K extends AiTask>({
  task,
  input,
  onResult,
  children,
  className,
}: {
  task: K;
  /** Read when clicked, so it carries what the person has typed so far. */
  input: () => AiInput<K>;
  onResult: (output: AiOutput<K>) => void;
  children: ReactNode;
  className?: string;
}) {
  const enabled = useAiEnabled();
  const run = useAiTask(task, onResult);
  if (!enabled) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn('gap-1.5 text-ai', className)}
      onClick={() => run.mutate(input())}
      disabled={run.isPending}
    >
      {run.isPending ? <Spinner /> : <Sparkles className="size-4" aria-hidden="true" />}
      {children}
    </Button>
  );
}

/** Says a text came from AI and needs a person's check. */
export function AiNote({ children = 'AI draft: read and edit it before you use it.' }: { children?: ReactNode }) {
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground">
      <Sparkles className="size-3 text-ai" aria-hidden="true" />
      {children}
    </p>
  );
}
