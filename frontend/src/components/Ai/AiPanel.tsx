import { useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { AiButton, AiNote } from '@/components/Ai/AiButton';
import { useAiEnabled } from '@/components/Ai/useAi';
import type { AiInput, AiOutput, AiTask } from '@/types';
import { cn } from '@/utils/cn';

/** An AI button whose answer opens in a box below it, to read and close. For help that isn't a draft to edit. */
export function AiPanel<K extends AiTask>({
  task,
  input,
  label,
  title,
  render,
  className,
}: {
  task: K;
  input: () => AiInput<K>;
  label: string;
  title: string;
  render: (output: AiOutput<K>) => ReactNode;
  className?: string;
}) {
  const [output, setOutput] = useState<AiOutput<K> | null>(null);
  const enabled = useAiEnabled();
  if (!enabled) return null;
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div>
        <AiButton task={task} input={input} onResult={setOutput}>
          {label}
        </AiButton>
      </div>
      {output !== null && (
        <section aria-label={title} className="rounded-lg border border-ai/30 bg-ai/5 p-3 text-sm">
          <div className="mb-1 flex items-start justify-between gap-2">
            <h3 className="font-semibold">{title}</h3>
            <button type="button" aria-label={`Close ${title}`} className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => setOutput(null)}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div className="whitespace-pre-line">{render(output)}</div>
          <div className="mt-2">
            <AiNote>From AI: check it before you rely on it.</AiNote>
          </div>
        </section>
      )}
    </div>
  );
}

/** A plain list of AI suggestions. */
export function AiList({ items, empty = 'Nothing to suggest.' }: { items: ReactNode[]; empty?: string }) {
  if (!items.length) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
