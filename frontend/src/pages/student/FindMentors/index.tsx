import { AiButton, AiNote, useAiEnabled } from '@/components/Ai';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search, SearchX, Sparkles, UserRoundSearch, X } from 'lucide-react';
import { api } from '@/api';
import { Panel, PanelEmpty, PanelLoading } from '@/components/Dashboard';
import { QueryView } from '@/components/QueryState';
import { MentorCard } from '@/pages/student/components/MentorCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useTitle } from '@/hooks/useTitle';
import { cn } from '@/utils/cn';
import type { MentorSearchParams, Tag } from '@/types';

const ANY = 'any';
const PAGE_SIZE = 12; // fills whole rows of two, three or four cards

type Filters = Omit<MentorSearchParams, 'page_size'>;

/**
 * The filters live in the history entry, not the URL: the address stays /mentors, while a refresh or
 * coming back from a mentor's profile still finds them. Changing one keeps the scroll position, so only
 * the cards change.
 */
function useFilters() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const chosen = (state as { filters?: Filters } | null)?.filters ?? {};
  const filters: MentorSearchParams = { sort: 'best', page: 1, ...chosen, page_size: PAGE_SIZE };
  const save = (next: Filters) => navigate('/mentors', { replace: true, preventScrollReset: true, state: { filters: next } });
  // Any change but a page change starts again from page 1.
  const update = (patch: Filters) => save({ ...chosen, page: 1, ...patch });
  const active = Boolean(filters.q || filters.pathway || filters.domain || filters.skill || filters.mode);
  return { filters, update, active, clear: () => save({}) };
}

function TagSelect({ id, label, tags, value, onChange }: { id: string; label: string; tags: Tag[]; value?: number; onChange: (id: number | undefined) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Select value={value ? String(value) : ANY} onValueChange={(v) => onChange(v === ANY ? undefined : Number(v))}>
        <SelectTrigger id={id} className="h-10">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>Any {label.toLowerCase()}</SelectItem>
          {tags.map((t) => (
            <SelectItem key={t.id} value={String(t.id)}>
              {t.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function FindMentorsPage() {
  useTitle('Find a mentor');
  const { filters, update, active, clear } = useFilters();
  const [q, setQ] = useState(filters.q ?? '');
  useEffect(() => setQ(filters.q ?? ''), [filters.q]);

  const tags = useQuery({ queryKey: ['tags'], queryFn: () => api.listTags() });
  const suggestions = useQuery({ queryKey: ['suggestions'], queryFn: () => api.getMentorSuggestions() });
  const mentors = useQuery({
    queryKey: ['mentors', filters],
    queryFn: () => api.listMentors(filters),
    placeholderData: keepPreviousData,
  });

  const byType = (type: Tag['type']) => tags.data?.filter((t) => t.type === type) ?? [];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    update({ q: q.trim() || undefined });
  };
  const results = useRef<HTMLDivElement>(null);
  const goToPage = (page: number) => {
    update({ page });
    // The page buttons sit below the cards: show the new ones from the top.
    results.current?.scrollIntoView({ block: 'start' });
  };
  const totalPages = mentors.data ? Math.max(1, Math.ceil(mentors.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="-mt-2 flex flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-[26px] font-bold leading-tight sm:text-[28px]">Find a mentor</h1>
        <p className="text-[15px] text-muted-foreground">
          Every mentor is a verified IITM BS graduate. Full or paused mentors can't take requests until they have room.
        </p>
      </div>

      <Card className="flex flex-col gap-3.5 border border-button-edge/40 p-4 shadow-neu-sm sm:px-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-[minmax(0,1.8fr)_repeat(3,minmax(0,1fr))]">
          <form role="search" onSubmit={submit} className="col-span-2 flex flex-col gap-1.5 sm:col-span-3 xl:col-span-1">
            <Label htmlFor="q" className="text-xs">
              Search
            </Label>
            <div className="flex gap-2">
              <Input
                id="q"
                type="search"
                placeholder="Role, company type, country or name"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="h-10"
              />
              <Button type="submit" aria-label="Search" size="icon" className="size-10 shrink-0">
                <Search />
              </Button>
            </div>
          </form>
          <TagSelect id="domain" label="Domain" tags={byType('DOMAIN')} value={filters.domain} onChange={(v) => update({ domain: v })} />
          <TagSelect id="skill" label="Skill" tags={byType('SKILL')} value={filters.skill} onChange={(v) => update({ skill: v })} />
          <div className="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-1">
            <Label htmlFor="mode" className="text-xs">
              Mode
            </Label>
            <Select value={filters.mode ?? ANY} onValueChange={(v) => update({ mode: v === ANY ? undefined : (v as Filters['mode']) })}>
              <SelectTrigger id="mode" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>One-off call or ongoing</SelectItem>
                <SelectItem value="ONE_OFF">One-off call</SelectItem>
                <SelectItem value="ONGOING">Ongoing mentorship</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* The clear button shares the pathway row, so turning a filter on doesn't push the cards down. */}
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
          <div role="group" aria-labelledby="pathway-label" className="flex flex-wrap items-center gap-2">
            <span id="pathway-label" className="mr-1 text-xs font-semibold">
              Pathway
            </span>
            {tags.isPending
              ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-9 w-24 rounded-full" />)
              : byType('PATHWAY').map((t) => {
                  const on = filters.pathway === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => update({ pathway: on ? undefined : t.id })}
                      className={cn(
                        'h-9 rounded-full bg-background px-3.5 text-sm transition-[color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                        on ? 'font-semibold text-primary shadow-neu-inset-xs' : 'font-medium shadow-neu-xs hover:text-primary',
                      )}
                    >
                      {t.name}
                    </button>
                  );
                })}
          </div>
          {active && (
            <Button variant="ghost" size="sm" onClick={clear} className="ml-auto">
              <X /> Clear filters
            </Button>
          )}
        </div>
        <AiSearch onSearch={(patch) => update(patch)} />
      </Card>

      {!active && (
        <Panel title="Suggested for you" icon={Sparkles} tone="default">
          <QueryView query={suggestions} loading={<PanelLoading />}>
            {(items) =>
              items.length ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {items.map((m) => (
                    <MentorCard key={m.id} mentor={m} suggestion />
                  ))}
                </div>
              ) : (
                <PanelEmpty
                  icon={Sparkles}
                  action={
                    <Button asChild variant="outline" size="sm">
                      <Link to="/student/profile">Update your profile</Link>
                    </Button>
                  }
                >
                  <strong className="block text-foreground">No suggestions yet</strong>
                  Suggestions come from the pathways, domains and skills on your profile, and leave out mentors who are full.
                </PanelEmpty>
              )
            }
          </QueryView>
        </Panel>
      )}

      <div ref={results} className="scroll-mt-28">
        <Panel
          title={active ? 'Results' : 'All mentors'}
          icon={UserRoundSearch}
          tone="default"
          count={mentors.data?.total}
          action={
            <div className="flex items-center gap-2">
              <Label htmlFor="sort" className="sr-only font-normal text-muted-foreground sm:not-sr-only">
                Sort
              </Label>
              <Select value={filters.sort ?? 'best'} onValueChange={(v) => update({ sort: v as Filters['sort'] })}>
                <SelectTrigger id="sort" className="h-9 w-[140px] text-sm sm:w-[168px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="best">Best match</SelectItem>
                  <SelectItem value="free">Available first</SelectItem>
                  <SelectItem value="recent">Recently graduated</SelectItem>
                </SelectContent>
              </Select>
            </div>
          }
        >
          <span className="sr-only" aria-live="polite">
            {mentors.data && `${mentors.data.total} match${mentors.data.total === 1 ? '' : 'es'}`}
          </span>
          <QueryView query={mentors} loading={<PanelLoading rows={4} />}>
            {(page) =>
              page.items.length ? (
                <>
                  <div className={cn('grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4', mentors.isFetching && 'opacity-70')}>
                    {page.items.map((m) => (
                      <MentorCard key={m.id} mentor={m} />
                    ))}
                  </div>
                  {totalPages > 1 && (
                    <nav aria-label="Pages" className="flex items-center justify-center gap-2 pt-2">
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-9"
                        aria-label="Previous page"
                        disabled={page.page <= 1}
                        onClick={() => goToPage(page.page - 1)}
                      >
                        <ChevronLeft />
                      </Button>
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                        <Button
                          key={n}
                          variant={n === page.page ? 'default' : 'outline'}
                          size="icon"
                          className="size-9"
                          aria-current={n === page.page ? 'page' : undefined}
                          aria-label={`Page ${n}`}
                          onClick={() => goToPage(n)}
                        >
                          {n}
                        </Button>
                      ))}
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-9"
                        aria-label="Next page"
                        disabled={page.page >= totalPages}
                        onClick={() => goToPage(page.page + 1)}
                      >
                        <ChevronRight />
                      </Button>
                    </nav>
                  )}
                </>
              ) : (
                <PanelEmpty
                  icon={SearchX}
                  action={
                    <Button variant="outline" size="sm" onClick={clear}>
                      Clear filters
                    </Button>
                  }
                >
                  <strong className="block text-foreground">No mentors match</strong>
                  Try fewer filters, or a broader search.
                </PanelEmpty>
              )
            }
          </QueryView>
        </Panel>
      </div>
    </div>
  );
}

/** "Describe who you need": the AI turns it into the filters above, using only tags that exist. */
function AiSearch({ onSearch }: { onSearch: (patch: Filters) => void }) {
  const enabled = useAiEnabled();
  const [describe, setDescribe] = useState('');
  const [explanation, setExplanation] = useState('');
  if (!enabled) return null;
  return (
    <div className="flex flex-col gap-1.5 border-t border-button-edge/40 pt-3">
      <Label htmlFor="ai-describe" className="text-xs">
        Or describe who you need, in your own words
      </Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="ai-describe"
          placeholder="e.g. someone who moved from analytics into product at a startup"
          value={describe}
          maxLength={200}
          onChange={(e) => setDescribe(e.target.value)}
          className="h-10 min-w-0 flex-1"
        />
        <AiButton
          task="mentor-search"
          className="h-10"
          input={() => ({ query: describe.trim() })}
          onResult={(found) => {
            setExplanation(found.explanation);
            onSearch({
              q: found.q ?? undefined,
              pathway: found.pathway ?? undefined,
              domain: found.domain ?? undefined,
              skill: found.skill ?? undefined,
              mode: found.mode ?? undefined,
              sort: found.sort,
            });
          }}
        >
          Find with AI
        </AiButton>
      </div>
      {explanation && <AiNote>{explanation}</AiNote>}
    </div>
  );
}
