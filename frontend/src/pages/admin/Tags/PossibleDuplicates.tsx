import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { ConfirmButton } from '@/components/ConfirmButton';
import { QueryView } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DUPLICATE_SIGNAL_LABEL, TAG_TYPE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import type { PossibleDuplicate, TagUsage } from '@/types';

const profiles = (n: number) => (n === 1 ? '1 profile' : `${n} profiles`);

function mergeDescription(from: TagUsage, into: TagUsage): string {
  const moved = from.uses ? `The ${profiles(from.uses)} with ${from.name} ${from.uses === 1 ? 'gets' : 'get'} ${into.name} instead` : `No profile has ${from.name}`;
  const requests = from.type === 'PATHWAY' ? ` Requests about ${from.name} will name ${into.name}.` : '';
  return `${moved}, and ${from.name} is switched off.${requests} Anyone who types “${from.name}” later gets ${into.name}.`;
}

function TagName({ tag }: { tag: TagUsage }) {
  return (
    <span>
      <span className="font-medium">{tag.name}</span> <span className="text-muted-foreground">({profiles(tag.uses)})</span>
    </span>
  );
}

function DuplicateRow({ pair }: { pair: PossibleDuplicate }) {
  const [first, second] = pair.tags;
  const merge = useAction(({ from, into }: { from: TagUsage; into: TagUsage }) => api.mergeTag(from.id, into.id), {
    success: (result) => `Merged ${result.merged.name} into ${result.kept.name}`,
  });
  const dismiss = useAction(() => api.dismissTagDuplicate([first.id, second.id]), {
    success: `${first.name} and ${second.name} stay separate`,
  });
  const busy = merge.isPending || dismiss.isPending;
  // Keeping the more used tag comes first.
  const choices: [from: TagUsage, into: TagUsage][] = [
    [second, first],
    [first, second],
  ];
  return (
    <li className="flex flex-col gap-3 border-b py-3 last:border-0 md:flex-row md:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-[15px]">
          <TagName tag={first} /> and <TagName tag={second} />
        </p>
        <p className="text-sm text-muted-foreground">
          {TAG_TYPE_LABEL[first.type]} · {DUPLICATE_SIGNAL_LABEL[pair.signal]}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {choices.map(([from, into]) => (
          <ConfirmButton
            key={into.id}
            size="sm"
            variant={into === first ? 'default' : 'outline'}
            title={`Merge ${from.name} into ${into.name}?`}
            description={mergeDescription(from, into)}
            confirmLabel="Merge"
            cancelLabel="Cancel"
            disabled={busy}
            pending={merge.isPending && merge.variables?.into.id === into.id}
            onConfirm={() => merge.mutate({ from: from, into: into })}
          >
            Keep {into.name}
          </ConfirmButton>
        ))}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => dismiss.mutate()}>
          Not the same
        </Button>
      </div>
    </li>
  );
}

/** Pairs of tags that may name the same thing, for the admin to merge or keep apart (docs/TAGS.md). */
export function PossibleDuplicates() {
  const query = useQuery({ queryKey: ['admin-tag-duplicates'], queryFn: () => api.listTagDuplicates() });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          Possible duplicates
          {query.data?.length ? <span className="text-base font-medium text-muted-foreground"> · {query.data.length}</span> : null}
        </CardTitle>
        <CardDescription>
          Tags that may name the same thing, strongest first. Nothing changes until you choose: keep one and merge the
          other into it, or mark them as not the same.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <QueryView query={query}>
          {(pairs) =>
            pairs.length ? (
              <ul aria-label="Possible duplicates">
                {pairs.map((pair) => (
                  <DuplicateRow key={`${pair.tags[0].id}-${pair.tags[1].id}`} pair={pair} />
                ))}
              </ul>
            ) : (
              <p className="text-[15px] text-muted-foreground">No possible duplicates right now.</p>
            )
          }
        </QueryView>
      </CardContent>
    </Card>
  );
}
