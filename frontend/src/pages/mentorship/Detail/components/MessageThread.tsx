import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lock, MessageSquare, Send } from 'lucide-react';
import { api } from '@/api';
import { EmptyState } from '@/components/EmptyState';
import { LoadingBlock, QueryView, Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/utils/format';
import { useAction } from '@/cachingClient/query';
import { cn } from '@/utils/cn';
import type { Mentorship } from '@/types';

/** Why the composer is off, or null when the viewer can post. */
function closedReason(m: Mentorship): string | null {
  if (m.blocked_by_me) return 'You blocked this person. Unblock them to send messages.';
  if (m.status === 'SUSPENDED') return 'Messaging is paused while an admin reviews this mentorship.';
  if (m.status === 'COMPLETED' || m.status === 'ENDED') return 'This mentorship is closed. The thread stays readable but takes no new messages.';
  return null;
}

/** US-06: an asynchronous thread (not live chat), the only channel besides session links (R7). */
export function MessageThread({ mentorship, viewerId }: { mentorship: Mentorship; viewerId: number }) {
  const messages = useQuery({ queryKey: ['messages', mentorship.id], queryFn: () => api.listMessages(mentorship.id), refetchInterval: 30_000 });
  const [body, setBody] = useState('');
  const send = useAction((text: string) => api.postMessage(mentorship.id, text), { onSuccess: () => setBody('') });
  const listRef = useRef<HTMLOListElement>(null);
  const count = messages.data?.length ?? 0;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  const reason = closedReason(mentorship);
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (body.trim() && !reason) send.mutate(body.trim());
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
  };

  return (
    <Card className="flex flex-col" aria-labelledby="messages-heading">
      <div className="flex flex-col gap-1 border-b px-5 py-4 sm:px-6">
        <h2 id="messages-heading" className="text-xl font-bold">
          Messages
        </h2>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Lock className="size-3.5" aria-hidden="true" />
          Contact details are never shared. Admins can see that messages exist, never what they say.
        </p>
      </div>
      <QueryView query={messages} loading={<LoadingBlock rows={2} className="p-5" />}>
        {(items) =>
          items.length ? (
            <ol ref={listRef} className="flex max-h-[520px] flex-col gap-4 overflow-y-auto px-5 py-5 sm:px-6" aria-live="polite">
              {items.map((m) => {
                const mine = m.sender.id === viewerId;
                return (
                  <li key={m.id} className={cn('flex max-w-[85%] flex-col gap-1', mine ? 'items-end self-end' : 'items-start')}>
                    <span className="text-[13px] text-muted-foreground">
                      <strong className="font-semibold text-foreground">{mine ? 'You' : m.sender.name}</strong> · {formatDateTime(m.created_at)}
                    </span>
                    <p
                      className={cn(
                        'whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed',
                        mine ? 'rounded-tr-md bg-primary text-primary-foreground shadow-neu-xs' : 'rounded-tl-md bg-background text-foreground shadow-neu-xs',
                      )}
                    >
                      {m.body}
                    </p>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="p-5">
              <EmptyState icon={MessageSquare} title="No messages yet" description="Say hello and share what you want to get out of the mentorship." />
            </div>
          )
        }
      </QueryView>
      <form onSubmit={submit} className="flex flex-col gap-2 border-t px-5 py-4 sm:px-6">
        <Label htmlFor="message">Write a message</Label>
        {reason ? (
          <p className="rounded-2xl px-4 py-3 shadow-neu-inset-sm text-[15px] text-subtle">{reason}</p>
        ) : (
          <>
            <Textarea
              id="message"
              rows={3}
              maxLength={2000}
              placeholder="Ask a follow-up question"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={onKeyDown}
              aria-describedby="message-hint"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span id="message-hint" className="text-sm text-muted-foreground">
                Ctrl or Cmd + Enter to send
              </span>
              <Button type="submit" disabled={!body.trim() || send.isPending}>
                {send.isPending ? <Spinner /> : <Send />}
                Send
              </Button>
            </div>
          </>
        )}
      </form>
    </Card>
  );
}
