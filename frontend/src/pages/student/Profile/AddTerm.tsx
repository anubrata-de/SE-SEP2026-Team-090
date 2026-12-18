import { useEffect, useId, useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Check, Plus } from 'lucide-react';
import { api, errorMessage } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/utils/cn';
import type { Tag } from '@/types';

export const addTermKey = ['add-student-term'];

/** How long typing pauses before suggestions are fetched. */
export const TERM_MATCH_DELAY_MS = 200;

type Option = { kind: 'tag'; tag: Tag } | { kind: 'add'; term: string };

function useSettled(value: string, delay: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/**
 * A box for an interest or skill that suggests existing tags while the student types, best first, and offers
 * to add the typed text when no tag is that term (docs/TAGS.md). Enter adds the text unless a suggestion is
 * highlighted with the arrow keys; the server reuses an existing tag with the same term either way.
 */
export function AddTerm({ type, selected = [], onSelect }: { type: 'DOMAIN' | 'SKILL'; selected?: number[]; onSelect: (tag: Tag) => void }) {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState<string | null>(null);
  const listId = useId();
  const label = type === 'DOMAIN' ? 'interest' : 'skill';
  const q = useSettled(name.trim(), TERM_MATCH_DELAY_MS);

  const matches = useQuery({
    queryKey: ['term-matches', type, q],
    queryFn: () => api.matchStudentTerm({ type, q }),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const add = useMutation({
    mutationKey: addTermKey,
    mutationFn: () => api.addStudentTerm({ type, name }),
    onSuccess: (tag) => choose(tag),
  });

  const choose = (tag: Tag) => {
    onSelect(tag);
    setPicked(tag.name);
    setName('');
    setOpen(false);
    setActive(-1);
  };
  const submit = () => {
    if (name.trim() && !add.isPending) add.mutate();
  };

  const data = name.trim() && q ? matches.data : undefined;
  const options: Option[] = data
    ? [...data.suggestions.map((tag) => ({ kind: 'tag' as const, tag })), ...(data.can_add && data.term ? [{ kind: 'add' as const, term: data.term }] : [])]
    : [];
  const showList = open && options.length > 0;
  const optionId = (i: number) => `${listId}-option-${i}`;
  const pick = (option: Option) => (option.kind === 'tag' ? choose(option.tag) : submit());

  return (
    <div className="flex flex-col gap-1">
      <div className="relative flex max-w-sm items-center gap-2">
        <Input
          role="combobox"
          aria-label={`New ${label}`}
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
          placeholder={`New ${label}`}
          autoComplete="off"
          maxLength={160}
          value={name}
          disabled={add.isPending}
          onChange={(e) => {
            setName(e.target.value);
            setOpen(true);
            setActive(-1);
            setPicked(null);
            add.reset();
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              if (options.length) setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % options.length : (i <= 0 ? options.length : i) - 1));
            } else if (e.key === 'Escape') {
              setOpen(false);
              setActive(-1);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              const option = showList && active >= 0 ? options[active] : undefined;
              if (option) pick(option);
              else submit();
            }
          }}
        />
        <Button type="button" variant="outline" aria-label={`Add ${label}`} disabled={!name.trim() || add.isPending} onClick={submit}>
          <Plus /> Add
        </Button>
        {showList && (
          <ul
            id={listId}
            role="listbox"
            aria-label={`Matching ${label === 'interest' ? 'interests' : 'skills'}`}
            className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-xl border bg-card py-1 shadow-neu"
          >
            {options.map((option, i) => {
              const isSelected = option.kind === 'tag' && selected.includes(option.tag.id);
              return (
                <li
                  key={option.kind === 'tag' ? option.tag.id : 'add'}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 px-3 py-2 text-[15px]',
                    i === active ? 'bg-primary-soft text-primary' : 'hover:bg-muted',
                    option.kind === 'add' && 'border-t',
                  )}
                  // Keeps focus in the box, so blurring doesn't close the list before the click lands.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(option)}
                >
                  {option.kind === 'tag' ? (
                    <>
                      <span className="flex-1">{option.tag.name}</span>
                      {isSelected && (
                        <span className="flex items-center gap-1 text-sm text-muted-foreground">
                          <Check className="size-4" aria-hidden="true" /> Selected
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <Plus className="size-4" aria-hidden="true" />
                      <span>
                        Add “{option.term}”
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {add.isError && <p role="alert" className="text-sm text-destructive-text">{errorMessage(add.error)}</p>}
      {picked && <p role="status" className="text-sm text-muted-foreground">{picked} selected</p>}
    </div>
  );
}
