import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { HeartHandshake } from 'lucide-react';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { MentorshipRow } from '@/components/MentorshipRow';
import { PageHeader } from '@/components/PageHeader';
import { QueryView } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RULES } from '@/constants/rules';
import { useTitle } from '@/hooks/useTitle';

export function MentorshipsPage() {
  useTitle('Mentorships');
  const me = useMe();
  const query = useQuery({ queryKey: ['mentorships', {}], queryFn: () => api.listMentorships() });
  const isStudent = me.role === 'STUDENT';
  return (
    <>
      <PageHeader
        title="Mentorships"
        description={
          isStudent
            ? `You can have up to ${RULES.ongoingLimit} ongoing mentorships. One-off calls don't count towards that.`
            : 'Active and paused mentorships count towards your capacity.'
        }
      />
      <QueryView query={query}>
        {(items) => {
          const current = items.filter((m) => m.status === 'ACTIVE' || m.status === 'PAUSED' || m.status === 'SUSPENDED');
          const past = items.filter((m) => m.status === 'COMPLETED' || m.status === 'ENDED');
          return (
            <Tabs defaultValue="current">
              <TabsList aria-label="Filter mentorships">
                <TabsTrigger value="current">Current · {current.length}</TabsTrigger>
                <TabsTrigger value="past">Past · {past.length}</TabsTrigger>
              </TabsList>
              {[
                { value: 'current', list: current },
                { value: 'past', list: past },
              ].map((tab) => (
                <TabsContent key={tab.value} value={tab.value}>
                  {tab.list.length ? (
                    <div className="flex flex-col gap-3">
                      {tab.list.map((m) => (
                        <MentorshipRow key={m.id} mentorship={m} viewerId={me.id} />
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={HeartHandshake}
                      title={tab.value === 'current' ? 'No current mentorships' : 'No past mentorships'}
                      description={tab.value === 'current' && isStudent ? 'When a mentor accepts your request, the mentorship starts here.' : undefined}
                      action={
                        tab.value === 'current' && isStudent ? (
                          <Button asChild variant="outline">
                            <Link to="/mentors">Find a mentor</Link>
                          </Button>
                        ) : undefined
                      }
                    />
                  )}
                </TabsContent>
              ))}
            </Tabs>
          );
        }}
      </QueryView>
    </>
  );
}
