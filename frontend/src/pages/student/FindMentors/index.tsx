import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search, SearchX, Sparkles, X } from 'lucide-react';
import { api } from '@/api';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader, SectionHeader } from '@/components/PageHeader';
import { LoadingBlock, QueryView } from '@/components/QueryState';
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
const PAGE_SIZE = 9;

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
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value ? String(value) : ANY} onValueChange={(v) => onChange(v === ANY ? undefined : Number(v))}>
        <SelectTrigger id={id}>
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
  const results = useRef<HTMLElement>(null);
  const goToPage = (page: number) => {
    update({ page });
    // The page buttons sit below the cards: show the new ones from the top.
    results.current?.scrollIntoView({ block: 'start' });
  };
  const totalPages = mentors.data ? Math.max(1, Math.ceil(mentors.data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader
        title="Find a mentor"
        description="Every mentor is a verified IITM BS graduate. Mentors who are full or paused still appear, but you can't send them a request until they have room."
      />

      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <form role="search" onSubmit={submit} className="flex flex-col gap-2">
          <Label htmlFor="q">Search by role, company type, university country or name</Label>
          <div className="flex gap-2">
            <Input id="q" type="search" placeholder="e.g. data analyst, MS in Germany" value={q} onChange={(e) => setQ(e.target.value)} />
            <Button type="submit" aria-label="Search">
              <Search />
              <span className="hidden sm:inline">Search</span>
            </Button>
          </div>
        </form>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">Pathway</legend>
          <div className="flex flex-wrap gap-2">
            {tags.isPending
              ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10 w-28 rounded-full" />)
              : byType('PATHWAY').map((t) => {
                  const on = filters.pathway === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => update({ pathway: on ? undefined : t.id })}
                      className={cn(
                        'h-10 rounded-full bg-background px-4 text-[15px] transition-[color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                        on ? 'font-semibold text-primary shadow-neu-inset-xs' : 'font-medium shadow-neu-xs hover:text-primary',
                      )}
                    >
                      {t.name}
                    </button>
                  );
                })}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <TagSelect id="domain" label="Domain" tags={byType('DOMAIN')} value={filters.domain} onChange={(v) => update({ domain: v })} />
          <TagSelect id="skill" label="Skill" tags={byType('SKILL')} value={filters.skill} onChange={(v) => update({ skill: v })} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="mode">Mode</Label>
            <Select value={filters.mode ?? ANY} onValueChange={(v) => update({ mode: v === ANY ? undefined : (v as Filters['mode']) })}>
              <SelectTrigger id="mode">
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
        {active && (
          <Button variant="ghost" size="sm" onClick={clear} className="w-fit">
            <X /> Clear filters
          </Button>
        )}
      </Card>

      {!active && (
        <section className="flex flex-col gap-4" aria-labelledby="suggested-heading">
          <SectionHeader title={<span id="suggested-heading">Suggested for you</span>} />
          <QueryView query={suggestions} loading={<LoadingBlock rows={1} />}>
            {(items) =>
              items.length ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {items.map((m) => (
                    <MentorCard key={m.id} mentor={m} suggestion />
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={Sparkles}
                  title="No suggestions yet"
                  description="Suggestions come from the pathways, domains and skills on your profile, and leave out mentors who are full."
                  action={
                    <Button asChild variant="outline">
                      <Link to="/student/profile">Update your profile</Link>
                    </Button>
                  }
                />
              )
            }
          </QueryView>
        </section>
      )}

      <section ref={results} className="flex scroll-mt-32 flex-col gap-4" aria-labelledby="all-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="all-heading" className="text-xl font-bold">
            {active ? 'Results' : 'All mentors'}
            {mentors.data && (
              <span className="ml-1.5 text-base font-medium text-muted-foreground" aria-live="polite">
                · {mentors.data.total} match{mentors.data.total === 1 ? '' : 'es'}
              </span>
            )}
          </h2>
          <div className="flex items-center gap-2">
            <Label htmlFor="sort" className="font-normal text-muted-foreground">
              Sort
            </Label>
            <Select value={filters.sort ?? 'best'} onValueChange={(v) => update({ sort: v as Filters['sort'] })}>
              <SelectTrigger id="sort" className="h-10 w-[190px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="best">Best match</SelectItem>
                <SelectItem value="free">Available first</SelectItem>
                <SelectItem value="recent">Recently graduated</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <QueryView query={mentors} loading={<LoadingBlock rows={2} />}>
          {(page) =>
            page.items.length ? (
              <>
                <div className={cn('grid gap-4 md:grid-cols-2 lg:grid-cols-3', mentors.isFetching && 'opacity-70')}>
                  {page.items.map((m) => (
                    <MentorCard key={m.id} mentor={m} />
                  ))}
                </div>
                {totalPages > 1 && (
                  <nav aria-label="Pages" className="flex items-center justify-center gap-2 pt-2">
                    <Button
                      variant="outline"
                      size="icon"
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
              <EmptyState
                icon={SearchX}
                title="No mentors match"
                description="Try fewer filters, or a broader search."
                action={
                  <Button variant="outline" onClick={clear}>
                    Clear filters
                  </Button>
                }
              />
            )
          }
        </QueryView>
      </section>
    </>
  );
}
