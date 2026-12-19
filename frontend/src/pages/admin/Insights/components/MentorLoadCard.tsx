import { useEffect, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { LoadingBlock, QueryView } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import { DataGrid } from '@/components/DataGrid';
import { AVAILABILITY } from '@/constants/labels';
import type { MentorLoadInsight, MentorLoadRow } from '@/types';

/** Rows shown when nothing sits beside the card (below lg). */
const DEFAULT_ROWS = 6;
/** Tailwind's lg breakpoint: from here the card sits beside the column of other insight cards. */
const SIDE_BY_SIDE = '(min-width: 1024px)';
const DESCRIPTION = "Active and paused mentorships against each mentor's capacity (R3).";

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const onChange = () => setMatches(list.matches);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

function LoadTable({ rows }: { rows: MentorLoadRow[] }) {
  return (
    <div className="overflow-hidden rounded-2xl shadow-neu-inset-sm">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Mentor</TableHead>
            <TableHead scope="col">Places used</TableHead>
            <TableHead scope="col">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.mentor.id}>
              <TableCell className="font-medium">{r.mentor.name}</TableCell>
              <TableCell className="tabular-nums">
                {r.places_used} of {r.capacity}
              </TableCell>
              <TableCell>
                <StatusBadge kind="availability" status={r.availability} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const LoadStatus = ({ data }: ICellRendererParams<MentorLoadRow>) => (data ? <StatusBadge kind="availability" status={data.availability} /> : null);
const LOAD_COLUMNS: ColDef<MentorLoadRow>[] = [
  { colId: 'name', headerName: 'Mentor', valueGetter: ({ data }) => data?.mentor.name, lockVisible: true, cellClass: 'font-medium', filter: 'agTextColumnFilter' },
  {
    colId: 'places',
    headerName: 'Places used',
    valueGetter: ({ data }) => data?.places_used,
    valueFormatter: ({ data }) => (data ? `${data.places_used} of ${data.capacity}` : ''),
    filter: 'agNumberColumnFilter',
    cellClass: 'tabular-nums',
  },
  { colId: 'capacity', headerName: 'Capacity', field: 'capacity', hide: true, filter: 'agNumberColumnFilter', cellClass: 'tabular-nums' },
  {
    colId: 'status',
    headerName: 'Status',
    valueGetter: ({ data }) => data && AVAILABILITY[data.availability].label,
    cellRenderer: LoadStatus,
    filter: 'agTextColumnFilter',
  },
];

/**
 * Each mentor's places used against their capacity. From lg up the card takes the height its column has
 * left, which the taller column beside it sets, and shows as many whole rows as fit; below lg it shows six.
 * "Show all" opens every row in a dialog.
 */
export function MentorLoadCard({ query }: { query: UseQueryResult<MentorLoadInsight> }) {
  const sideBySide = useMediaQuery(SIDE_BY_SIDE);
  // State rather than a ref, so measuring starts once the table's container appears (after loading).
  const [room, setRoom] = useState<HTMLDivElement | null>(null);
  const [fit, setFit] = useState(DEFAULT_ROWS);
  const [open, setOpen] = useState(false);
  const total = query.data?.rows.length ?? 0;

  useEffect(() => {
    const el = room;
    if (!sideBySide || !el) return undefined;
    const measure = () => {
      const rowHeight = el.querySelector<HTMLElement>('tbody tr')?.offsetHeight;
      if (!rowHeight) return;
      const headHeight = el.querySelector<HTMLElement>('thead')!.offsetHeight;
      setFit(Math.max(1, Math.floor((el.clientHeight - headHeight) / rowHeight)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [sideBySide, room, total]);

  const shown = sideBySide ? fit : DEFAULT_ROWS;

  return (
    // From lg the card is out of the flow: its rows never add height, and it fills whatever its column has left.
    // The minimum height fits about six rows.
    <div className="relative lg:min-h-[36rem] lg:flex-1">
      <Card className="flex flex-col lg:absolute lg:inset-0">
        <CardHeader>
          <CardTitle>Mentor load</CardTitle>
          <CardDescription>{DESCRIPTION}</CardDescription>
        </CardHeader>
        <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
          <QueryView query={query} loading={<LoadingBlock rows={1} />}>
            {(data) => (
              <>
                <div ref={setRoom} className="min-h-0 lg:flex-1 lg:overflow-hidden">
                  <LoadTable rows={data.rows.slice(0, shown)} />
                </div>
                <Dialog open={open} onOpenChange={setOpen}>
                  {data.rows.length > shown && (
                    <DialogTrigger asChild>
                      <Button variant="link" size="sm" className="w-fit">
                        {`Show all ${data.rows.length} mentors`}
                      </Button>
                    </DialogTrigger>
                  )}
                  <DialogContent className="max-w-3xl">
                    <DialogHeader>
                      <DialogTitle>Mentor load</DialogTitle>
                      <DialogDescription>{DESCRIPTION}</DialogDescription>
                    </DialogHeader>
                    <DataGrid
                      rows={data.rows}
                      columns={LOAD_COLUMNS}
                      label="Mentor load"
                      noun="mentors"
                      getRowId={(r) => String(r.mentor.id)}
                      storageKey="insights-mentor-load"
                    />
                  </DialogContent>
                </Dialog>
                <p className="text-sm text-muted-foreground">Full mentors stay searchable but are left out of suggestions.</p>
              </>
            )}
          </QueryView>
        </CardContent>
      </Card>
    </div>
  );
}
