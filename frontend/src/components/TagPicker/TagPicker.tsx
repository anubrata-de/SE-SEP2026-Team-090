import { useId } from 'react';
import { Check } from 'lucide-react';
import type { Tag } from '@/types';
import { cn } from '@/utils/cn';

interface TagPickerProps {
  legend: string;
  hint?: string;
  tags: Tag[];
  value: number[];
  onChange: (next: number[]) => void;
  /** Shown under the chips and announced with the group. */
  error?: string;
}

/** Toggle chips for picking tags. Everyone picks from one shared list, so matching stays consistent. */
export function TagPicker({ legend, hint, tags, value, onChange, error }: TagPickerProps) {
  const errorId = useId();
  const selected = new Set(value);
  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      {hint && <p className="-mt-1 mb-1 text-sm text-muted-foreground">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {tags.map((tag) => {
          const on = selected.has(tag.id);
          return (
            <button
              key={tag.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(tag.id)}
              className={cn(
                'inline-flex h-10 items-center gap-1.5 rounded-full bg-background px-4 text-[15px] transition-[color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                on
                  ? 'font-semibold text-primary shadow-neu-inset-xs'
                  : 'font-medium text-foreground shadow-neu-xs hover:text-primary',
              )}
            >
              {on && <Check className="size-4" aria-hidden="true" />}
              {tag.name}
            </button>
          );
        })}
      </div>
      {error && (
        <p id={errorId} className="text-sm font-medium text-destructive-text">
          {error}
        </p>
      )}
    </fieldset>
  );
}
