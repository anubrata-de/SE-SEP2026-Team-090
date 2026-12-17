import { useState } from 'react';
import { MessageCircleQuestion, Send } from 'lucide-react';
import { Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { AiNote } from '@/components/Ai/AiButton';
import { useAiEnabled, useAiTask } from '@/components/Ai/useAi';
import type { ChatTurn } from '@/types';

const TURNS_SENT = 8; // The backend reads the last 8 turns.

/** "Ask Mentor Connect": questions about using the site, and students' career questions. On every page. */
export function AssistantPanel() {
  const enabled = useAiEnabled();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const ask = useAiTask('assistant', (answer) => setTurns((now) => [...now, { role: 'assistant', content: answer.text }]));
  if (!enabled) return null;

  const send = () => {
    const question = draft.trim();
    if (!question || ask.isPending) return;
    const next = [...turns, { role: 'user' as const, content: question }];
    setTurns(next);
    setDraft('');
    ask.mutate({ messages: next.slice(-TURNS_SENT) });
  };

  return (
    <>
      <Button
        type="button"
        aria-label="Ask Mentor Connect"
        className="fixed bottom-4 right-4 z-40 size-11 rounded-full bg-ai p-0 text-white shadow-lg hover:bg-ai/90 sm:bottom-5 sm:right-5 sm:size-12"
        onClick={() => setOpen(true)}
      >
        <MessageCircleQuestion className="size-6" aria-hidden="true" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Ask Mentor Connect</DialogTitle>
            <DialogDescription>How the site works, and for students, general career questions.</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto" aria-live="polite">
            {turns.length === 0 && <p className="text-sm text-muted-foreground">Try: “How do I send a good request?”</p>}
            {turns.map((turn, i) => (
              <p
                key={i}
                className={turn.role === 'user' ? 'self-end rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground' : 'self-start whitespace-pre-line rounded-lg bg-ai/10 px-3 py-2 text-sm'}
              >
                {turn.content}
              </p>
            ))}
            {ask.isPending && <Spinner />}
          </div>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <Textarea aria-label="Question for Mentor Connect" rows={2} maxLength={1000} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <Button type="submit" aria-label="Send question" disabled={!draft.trim() || ask.isPending}>
              <Send className="size-4" aria-hidden="true" />
            </Button>
          </form>
          <AiNote>Answers come from AI and can be wrong. Ask a mentor to confirm anything important.</AiNote>
        </DialogContent>
      </Dialog>
    </>
  );
}
