import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AiButton, AiNote } from '@/components/Ai/AiButton';
import { TagsWhy, type TagsWho } from '@/components/TagPicker';
import { TAG_TYPE_LABEL } from '@/constants/labels';
import type { TagSuggestion } from '@/types';

/** Why the tags matter (the tags section's justification), and AI suggestions with a reason for each. */
export function TagAdvisor({ who, text, onAdd }: { who: TagsWho; text: () => string; onAdd: (tagId: number) => void }) {
  const [suggestions, setSuggestions] = useState<TagSuggestion[] | null>(null);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-button-edge/40 p-3 text-sm">
      <TagsWhy who={who} />
      <div>
        <AiButton task="profile-tags" input={() => ({ text: text() })} onResult={(out) => setSuggestions(out.suggestions)}>
          Suggest tags from what I wrote
        </AiButton>
      </div>
      {suggestions !== null && (
        <section aria-label="Suggested tags" className="flex flex-col gap-2">
          {suggestions.length === 0 && <p className="text-muted-foreground">No more tags fit what you wrote.</p>}
          {suggestions.map((s) => (
            <div key={s.tag_id} className="flex items-start justify-between gap-3">
              <span>
                <span className="font-semibold">{s.name}</span> <span className="text-xs text-muted-foreground">({TAG_TYPE_LABEL[s.type]})</span>
                <span className="block text-subtle">{s.why}</span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Add ${s.name}`}
                onClick={() => {
                  onAdd(s.tag_id);
                  setSuggestions((now) => now!.filter((x) => x.tag_id !== s.tag_id));
                }}
              >
                <Plus /> Add
              </Button>
            </div>
          ))}
          <AiNote>Suggested by AI from your own words. Add only the ones that are true for you.</AiNote>
        </section>
      )}
    </div>
  );
}
