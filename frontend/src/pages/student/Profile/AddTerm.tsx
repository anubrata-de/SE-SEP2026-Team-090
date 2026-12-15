import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, errorMessage } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Tag } from '@/types';

export const addTermKey = ['add-student-term'];

export function AddTerm({ type, onSelect }: { type: 'DOMAIN' | 'SKILL'; onSelect: (tag: Tag) => void }) {
  const [name, setName] = useState('');
  const label = type === 'DOMAIN' ? 'interest' : 'skill';
  const add = useMutation({
    mutationKey: addTermKey,
    mutationFn: () => api.addStudentTerm({ type, name }),
    onSuccess: (tag) => {
      onSelect(tag);
      setName('');
    },
  });
  const submit = () => {
    if (name.trim() && !add.isPending) add.mutate();
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex max-w-sm items-center gap-2">
        <Input aria-label={`New ${label}`} placeholder={`New ${label}`} maxLength={160} value={name} disabled={add.isPending}
          onChange={(e) => { setName(e.target.value); add.reset(); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          }} />
        <Button type="button" variant="outline" aria-label={`Add ${label}`} disabled={!name.trim() || add.isPending} onClick={submit}>
          <Plus /> Add
        </Button>
      </div>
      {add.isError && <p role="alert" className="text-sm text-destructive-text">{errorMessage(add.error)}</p>}
      {add.isSuccess && <p role="status" className="text-sm text-muted-foreground">{add.data.name} selected</p>}
    </div>
  );
}
