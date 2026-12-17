import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Pencil, Plus, X } from 'lucide-react';
import { api } from '@/api';
import { AiList, AiPanel } from '@/components/Ai';
import { PageHeader } from '@/components/PageHeader';
import { QueryView, Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { TAG_TYPE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import { cn } from '@/utils/cn';
import { TAG_TYPES, type Tag, type TagType } from '@/types';

function TagRow({ tag }: { tag: Tag }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(tag.name);
  const rename = useAction(() => api.updateTag(tag.id, { name: name.trim() }), { success: 'Tag renamed', onSuccess: () => setEditing(false) });
  const toggle = useAction((active: boolean) => api.updateTag(tag.id, { active }), {
    success: (t) => (t.active ? `${t.name} is available again` : `${t.name} can no longer be picked`),
  });
  return (
    <li className="flex items-center gap-2 border-b py-2 last:border-0">
      {editing ? (
        <form
          className="flex flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length >= 2) rename.mutate();
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-9" aria-label={`Rename ${tag.name}`} autoFocus />
          <Button type="submit" size="sm" aria-label="Save name" disabled={rename.isPending}>
            {rename.isPending ? <Spinner /> : <Check />}
          </Button>
          <Button type="button" size="sm" variant="ghost" aria-label="Cancel" onClick={() => (setEditing(false), setName(tag.name))}>
            <X />
          </Button>
        </form>
      ) : (
        <>
          <span className={cn('flex-1 text-[15px]', !tag.active && 'text-muted-foreground line-through')}>{tag.name}</span>
          <Button size="sm" variant="ghost" aria-label={`Rename ${tag.name}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
          <Switch checked={tag.active} onCheckedChange={(v) => toggle.mutate(v)} aria-label={`${tag.name} available`} disabled={toggle.isPending} />
        </>
      )}
    </li>
  );
}

function TagColumn({ type, tags }: { type: TagType; tags: Tag[] }) {
  const [name, setName] = useState('');
  const create = useAction(() => api.createTag({ type, name: name.trim() }), { success: (t) => `Added ${t.name}`, onSuccess: () => setName('') });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length >= 2) create.mutate();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          {TAG_TYPE_LABEL[type]} <span className="text-base font-medium text-muted-foreground">· {tags.filter((t) => t.active).length} active</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form onSubmit={submit} className="flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={`New ${TAG_TYPE_LABEL[type].toLowerCase().replace(/s$/, '')}`} aria-label={`New ${type.toLowerCase()} tag`} maxLength={40} />
          <Button type="submit" variant="outline" disabled={name.trim().length < 2 || create.isPending}>
            {create.isPending ? <Spinner /> : <Plus />} Add
          </Button>
        </form>
        <ul>
          {tags.map((t) => (
            <TagRow key={t.id} tag={t} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function AdminTagsPage() {
  useTitle('Tags');
  const query = useQuery({ queryKey: ['admin-tags'], queryFn: () => api.listAdminTags() });
  return (
    <>
      <PageHeader
        title="Tags"
        description="The fixed lists students and mentors pick from, so “ML” and “Machine learning” never become different skills. A switched-off tag stays on existing profiles but can't be picked again."
      />
      <AiPanel
        task="admin/tag-suggestions"
        input={() => ({})}
        label="Find duplicate or unused tags"
        title="Tag clean-up ideas"
        render={(out) => (
          <div className="flex flex-col gap-2">
            <AiList
              items={[
                ...out.merge.map((m) => `Merge ${m.names.join(' + ')}: ${m.reason}`),
                ...out.retire.map((r) => `Switch off ${r.name}: ${r.reason}`),
                ...out.related.map((r) => `${r.a} and ${r.b} are related: ${r.reason}`),
              ]}
              empty="The tag lists look tidy."
            />
          </div>
        )}
      />
      <QueryView query={query}>
        {(tags) => (
          <div className="grid items-start gap-6 lg:grid-cols-3">
            {TAG_TYPES.map((type) => (
              <TagColumn key={type} type={type} tags={tags.filter((t) => t.type === type)} />
            ))}
          </div>
        )}
      </QueryView>
    </>
  );
}
