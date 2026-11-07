import { Check } from 'lucide-react';
import type { Tag } from '@/types';
import { cn } from '@/lib/utils';

interface TagPickerProps {
  legend: string;
  hint?: string;
  tags: Tag[];
  value: number[];
  onChange: (next: number[]) => void;
}

/** Toggle chips for admin-managed tags (no free text, so matching stays consistent). */
export function TagPicker({ legend, hint, tags, value, onChange }: TagPickerProps) {
  const selected = new Set(value);
  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };
  return (
    <fieldset className="flex flex-col gap-2">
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
                'inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                on
                  ? 'border-primary bg-primary font-semibold text-primary-foreground hover:bg-primary-hover'
                  : 'border-input bg-card font-medium text-foreground hover:bg-muted',
              )}
            >
              {on && <Check className="size-4" aria-hidden="true" />}
              {tag.name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
