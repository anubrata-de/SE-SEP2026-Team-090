import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { CareerTimeline } from '@/components/CareerTimeline';
import { ProfileLinks } from '@/components/ProfileLinks';
import { QueryView } from '@/components/QueryState';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { LEVEL_LABEL } from '@/constants/labels';

/**
 * The limited student profile a mentor may see: students who requested them, and their own mentees,
 * whatever state the mentorship is in (permission matrix). Never any contact details.
 */
export function StudentDialog({ studentId, open, onOpenChange }: { studentId: number; open: boolean; onOpenChange: (o: boolean) => void }) {
  const query = useQuery({ queryKey: ['student', studentId], queryFn: () => api.getStudent(studentId), enabled: open });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <QueryView query={query}>
          {(s) => (
            <>
              <DialogHeader>
                <DialogTitle>{s.name}</DialogTitle>
                <DialogDescription>
                  {LEVEL_LABEL[s.level]} · graduating {s.expected_graduation}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-4">
                <ProfileLinks links={s} name={s.name} />
                {s.summary && <p className="leading-relaxed text-subtle">{s.summary}</p>}
                {s.career.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <h3 className="text-sm font-semibold">Experience</h3>
                    <CareerTimeline entries={s.career} label="Experience" />
                  </div>
                )}
                {[...s.pathways, ...s.domains, ...s.skills].length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {[...s.pathways, ...s.domains, ...s.skills].map((t) => (
                      <Badge key={t.id} variant={t.type === 'PATHWAY' ? 'default' : 'tag'}>
                        {t.name}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No interests added yet.</p>
                )}
                <p className="text-sm text-muted-foreground">Contact details are never shown. Reply through the request or the mentorship thread.</p>
              </div>
            </>
          )}
        </QueryView>
      </DialogContent>
    </Dialog>
  );
}
