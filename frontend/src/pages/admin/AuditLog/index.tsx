import { AiPanel } from '@/components/Ai';
import { useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronLeft, ChevronRight, Lock, ScrollText } from 'lucide-react';
import { api } from '@/api';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { QueryView } from '@/components/QueryState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDate, formatTime } from '@/utils/format';
import { useTitle } from '@/hooks/useTitle';
import type { AuditEntityType } from '@/types';

const ANY = 'any';
const PAGE_SIZE = 25;
const ENTITY_LABEL: Record<AuditEntityType, string> = {
  USER: 'User',
  MENTORING_REQUEST: 'Request',
  MENTORSHIP: 'Mentorship',
  SESSION: 'Session',
  REPORT: 'Report',
  TAG: 'Tag',
  SETTING: 'Setting',
};

/** R11: one row per status change; nobody can edit or delete them. */
export function AdminAuditLogPage() {
  useTitle('Audit log');
  const [entity, setEntity] = useState<string>(ANY);
  const [idInput, setIdInput] = useState('');
  const [entityId, setEntityId] = useState<number | undefined>();
  const [page, setPage] = useState(1);
  const params = { entity_type: entity === ANY ? undefined : (entity as AuditEntityType), entity_id: entityId, page, page_size: PAGE_SIZE };
  const query = useQuery({ queryKey: ['audit', params], queryFn: () => api.getAuditLog(params), placeholderData: keepPreviousData });
  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;
  const applyId = (e: FormEvent) => {
    e.preventDefault();
    setEntityId(idInput ? Number(idInput) : undefined);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        description={
          <span className="flex items-center gap-1.5">
            <Lock className="size-4" aria-hidden="true" /> Read-only. Every status change writes one row, and nobody can edit or delete rows.
          </span>
        }
      />
      <Card className="flex flex-wrap items-end gap-4 p-5">
        <div className="flex w-[200px] flex-col gap-2">
          <Label htmlFor="audit-entity">Record type</Label>
          <Select value={entity} onValueChange={(v) => (setEntity(v), setPage(1))}>
            <SelectTrigger id="audit-entity">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>All records</SelectItem>
              {(Object.keys(ENTITY_LABEL) as AuditEntityType[]).map((t) => (
                <SelectItem key={t} value={t}>
                  {ENTITY_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <form onSubmit={applyId} className="flex flex-col gap-2">
          <Label htmlFor="audit-id">Record id</Label>
          <div className="flex gap-2">
            <Input id="audit-id" type="number" min={1} className="w-28" value={idInput} onChange={(e) => setIdInput(e.target.value)} />
            <Button type="submit" variant="outline">
              Filter
            </Button>
          </div>
        </form>
      </Card>
      {entity !== ANY && entityId !== undefined && (
        <AiPanel
          key={`${entity}-${entityId}`}
          task="admin/audit-explain"
          input={() => ({ entity_type: entity as AuditEntityType, entity_id: entityId })}
          label={`Explain what happened to ${ENTITY_LABEL[entity as AuditEntityType].toLowerCase()} #${entityId}`}
          title="What happened"
          render={(out) => <p className="whitespace-pre-wrap">{out.text}</p>}
        />
      )}
      <QueryView query={query}>
        {(data) =>
          data.items.length === 0 ? (
            <EmptyState icon={ScrollText} title="No matching rows" />
          ) : (
            <Card className="overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">When</TableHead>
                    <TableHead scope="col">Actor</TableHead>
                    <TableHead scope="col">Record</TableHead>
                    <TableHead scope="col">Action</TableHead>
                    <TableHead scope="col">Change</TableHead>
                    <TableHead scope="col">Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDate(row.created_at)}
                        <span className="block text-muted-foreground">{formatTime(row.created_at)}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{row.actor ? row.actor.name : <Badge variant="dashed">SYSTEM</Badge>}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {ENTITY_LABEL[row.entity_type]} #{row.entity_id}
                      </TableCell>
                      <TableCell className="font-mono text-[13px]">{row.action}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {row.from_status || row.to_status ? (
                          <span className="flex items-center gap-1.5 font-mono text-[13px]">
                            {row.from_status ?? '—'}
                            <ArrowRight className="size-3.5 text-muted-foreground" aria-label="to" />
                            {row.to_status ?? '—'}
                          </span>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell className="max-w-[280px] text-sm text-subtle">{row.reason ?? ''}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-sm text-muted-foreground">
                <span>
                  {data.total} rows · page {data.page} of {pages}
                </span>
                <span className="flex gap-2">
                  <Button variant="outline" size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    <ChevronLeft />
                  </Button>
                  <Button variant="outline" size="sm" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                    <ChevronRight />
                  </Button>
                </span>
              </div>
            </Card>
          )
        }
      </QueryView>
    </>
  );
}
