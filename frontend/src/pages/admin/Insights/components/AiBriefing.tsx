import { useState } from "react";
import { Sparkles } from "lucide-react";
import { AiButton, AiNote, useAiEnabled } from "@/components/Ai";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { InsightsPeriod } from "@/types";

/** A short plain-language reading of the numbers, or an answer to a question about them. Counts only, no names. */
export function AiBriefing({ period }: { period: InsightsPeriod }) {
  const enabled = useAiEnabled();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  if (!enabled) return null;
  return (
    <Card className="border border-ai/25">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-5 text-ai" aria-hidden="true" /> AI briefing
        </CardTitle>
        <CardDescription>
          Reads the counts on this page for the chosen period. It never sees
          names, messages or notes.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <AiButton
            task="admin/briefing"
            input={() => ({ period, question: null })}
            onResult={(out) => setAnswer(out.text)}
          >
            What should I look at?
          </AiButton>
          <form
            className="flex min-w-[240px] flex-1 items-end gap-2"
            onSubmit={(e) => e.preventDefault()}
          >
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="briefing-question" className="text-xs">
                Or ask about the numbers
              </Label>
              <Input
                id="briefing-question"
                value={question}
                maxLength={300}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. Why is the acceptance rate low?"
              />
            </div>
            <AiButton
              task="admin/briefing"
              input={() => ({ period, question: question.trim() || null })}
              onResult={(out) => setAnswer(out.text)}
            >
              Ask
            </AiButton>
          </form>
        </div>
        {answer && (
          <section
            aria-label="Briefing"
            className="rounded-lg bg-ai/5 p-3 text-[15px]"
          >
            <p className="whitespace-pre-line">{answer}</p>
            <div className="mt-2">
              <AiNote>
                From AI, based on counts only. Check the charts before acting.
              </AiNote>
            </div>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
