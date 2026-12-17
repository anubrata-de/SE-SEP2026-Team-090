import { AiButton, useAiEnabled, useAiTask } from '@/components/Ai';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Languages, Lock, MessageSquare, Send } from 'lucide-react';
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
  const messages = useQuery({ queryKey: ['messages', mentorship.id], queryFn: () => api.listMessages(mentorship.id) });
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
                  <li key={m.id} className={cn('group flex max-w-[85%] flex-col gap-1', mine ? 'items-end self-end' : 'items-start')}>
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
                    {!mine && <TranslateLink text={m.body} />}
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
            <MessageHelp mentorship={mentorship} viewerId={viewerId} empty={count === 0} body={body} setBody={setBody} />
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

/** AI help for the next message: replies to pick from, a welcome for a new mentorship, and a polish with a tone check. */
function MessageHelp({
  mentorship,
  viewerId,
  empty,
  body,
  setBody,
}: {
  mentorship: Mentorship;
  viewerId: number;
  empty: boolean;
  body: string;
  setBody: (text: string) => void;
}) {
  const [replies, setReplies] = useState<string[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const isMentor = mentorship.mentor.id === viewerId;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {isMentor && empty ? (
          <AiButton task="welcome-message" input={() => ({ mentorship_id: mentorship.id })} onResult={(out) => setBody(out.text)}>
            Draft a welcome
          </AiButton>
        ) : (
          <AiButton task="smart-replies" input={() => ({ mentorship_id: mentorship.id })} onResult={(out) => setReplies(out.replies)}>
            Suggest replies
          </AiButton>
        )}
        {body.trim() && (
          <AiButton
            task="polish"
            input={() => ({ text: body, kind: 'MESSAGE' })}
            onResult={(out) => {
              setBody(out.text);
              setWarning(out.warning);
            }}
          >
            Polish my message
          </AiButton>
        )}
      </div>
      {warning && (
        <p role="alert" className="flex items-center gap-1.5 rounded-md bg-warning-soft px-3 py-2 text-sm font-medium text-warning">
          <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
          {warning}
        </p>
      )}
      {replies.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Suggested replies">
          {replies.map((reply) => (
            <button
              key={reply}
              type="button"
              className="rounded-full border border-ai/40 bg-ai/5 px-3 py-1 text-left text-sm hover:bg-ai/10"
              onClick={() => {
                setBody(reply);
                setReplies([]);
              }}
            >
              {reply}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const LANGUAGES = ['English', 'Hindi', 'Tamil', 'Telugu', 'Bengali', 'Marathi', 'Kannada', 'Malayalam'];

/** Shows someone else's message in another language, under it. */
function TranslateLink({ text }: { text: string }) {
  const enabled = useAiEnabled();
  const [language, setLanguage] = useState('');
  const [translated, setTranslated] = useState('');
  const run = useAiTask('translate', (out) => setTranslated(out.text));
  if (!enabled) return null;
  return (
    <div className="flex flex-col gap-1 text-xs">
      {/* Shown on hover or focus where there's a mouse, so the thread stays calm; always shown on touch screens. */}
      <label
        className={cn(
          'flex items-center gap-1 text-muted-foreground transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100',
          language && '[@media(hover:hover)]:opacity-100',
        )}
      >
        <Languages className="size-3.5" aria-hidden="true" />
        <span className="sr-only">Translate into</span>
        <select
          aria-label="Translate into"
          className="rounded bg-transparent text-xs"
          value={language}
          disabled={run.isPending}
          onChange={(e) => {
            setLanguage(e.target.value);
            if (e.target.value) run.mutate({ text, language: e.target.value });
          }}
        >
          <option value="">Translate…</option>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </label>
      {translated && <p className="whitespace-pre-wrap rounded-lg bg-ai/5 px-3 py-2 text-sm">{translated}</p>}
    </div>
  );
}
