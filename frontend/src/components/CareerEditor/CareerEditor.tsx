import { useState } from 'react';
import { Briefcase, GraduationCap, Pencil, Plus, Trash2 } from 'lucide-react';
import { Field } from '@/components/Field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CAREER_EARLIEST_YEAR, CAREER_MAX_ENTRIES, sortCareer } from '@/utils/career';
import type { CareerEntry, CareerKind } from '@/types';
import { CareerStep } from '@/components/CareerTimeline';

const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: THIS_YEAR - CAREER_EARLIEST_YEAR + 1 }, (_, i) => THIS_YEAR - i);
const PRESENT = 'present';
const SUMMARY_MAX = 300;

function blank(): CareerEntry {
  return { kind: 'WORK', title: '', organisation: '', start_year: THIS_YEAR, end_year: null, summary: '' };
}

function StepDialog({
  open,
  initial,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  initial: CareerEntry;
  onOpenChange: (open: boolean) => void;
  onSave: (entry: CareerEntry) => void;
}) {
  const [entry, setEntry] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof CareerEntry>(key: K, value: CareerEntry[K]) => setEntry((e) => ({ ...e, [key]: value }));
  const work = entry.kind === 'WORK';

  const save = () => {
    const next: Record<string, string> = {};
    if (entry.title.trim().length < 2) next.title = work ? 'Add the role.' : 'Add the programme.';
    if (entry.organisation.trim().length < 2) next.organisation = work ? 'Add the organisation.' : 'Add the university.';
    if (entry.end_year !== null && entry.end_year < entry.start_year) next.end = 'The end year must be the start year or later.';
    setErrors(next);
    if (Object.keys(next).length) return;
    onSave({ ...entry, title: entry.title.trim(), organisation: entry.organisation.trim(), summary: entry.summary.trim() });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial.title ? 'Edit this step' : 'Add a step'}</DialogTitle>
          <DialogDescription>Students see your path newest first, like the experience section of a CV.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <RadioGroup
            value={entry.kind}
            onValueChange={(v) => set('kind', v as CareerKind)}
            aria-label="Kind of step"
            className="flex flex-wrap gap-x-6 gap-y-2"
          >
            <Label htmlFor="step-work" className="flex items-center gap-2.5 text-[15px] font-medium">
              <RadioGroupItem id="step-work" value="WORK" /> Work
            </Label>
            <Label htmlFor="step-study" className="flex items-center gap-2.5 text-[15px] font-medium">
              <RadioGroupItem id="step-study" value="STUDY" /> Study
            </Label>
          </RadioGroup>
          <Field id="step-title" label={work ? 'Role' : 'Programme'} error={errors.title}>
            <Input
              value={entry.title}
              maxLength={80}
              placeholder={work ? 'e.g. Data analyst' : 'e.g. MS Data Science'}
              onChange={(e) => set('title', e.target.value)}
            />
          </Field>
          <Field id="step-org" label={work ? 'Organisation' : 'University'} error={errors.organisation} hint="A description is enough, e.g. “E-commerce company”.">
            <Input value={entry.organisation} maxLength={80} onChange={(e) => set('organisation', e.target.value)} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="step-start">From</Label>
              <Select value={String(entry.start_year)} onValueChange={(v) => set('start_year', Number(v))}>
                <SelectTrigger id="step-start">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {YEARS.map((y) => (
                    <SelectItem key={y} value={String(y)}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="step-end">To</Label>
              <Select
                value={entry.end_year === null ? PRESENT : String(entry.end_year)}
                onValueChange={(v) => set('end_year', v === PRESENT ? null : Number(v))}
              >
                <SelectTrigger id="step-end" aria-describedby={errors.end ? 'step-end-error' : undefined} aria-invalid={errors.end ? true : undefined}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PRESENT}>Present</SelectItem>
                  {YEARS.map((y) => (
                    <SelectItem key={y} value={String(y)}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.end && (
                <p id="step-end-error" className="text-sm font-medium text-destructive-text">
                  {errors.end}
                </p>
              )}
            </div>
          </div>
          <Field id="step-summary" label="What you did" optional hint={`${entry.summary.length} of ${SUMMARY_MAX} characters`}>
            <Textarea rows={3} maxLength={SUMMARY_MAX} value={entry.summary} onChange={(e) => set('summary', e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save}>{initial.title ? 'Update step' : 'Add step'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const MENTOR_HINT = 'Jobs and study since you started the BS, newest first. Your verified BS graduation is added at the end automatically.';

/**
 * Edits a career timeline inside a profile form: a mentor's career path, or a student's experience so far.
 * Changes are kept until the form is saved.
 */
export function CareerEditor({
  value,
  onChange,
  legend = 'Career path',
  hint = MENTOR_HINT,
}: {
  value: CareerEntry[];
  onChange: (next: CareerEntry[]) => void;
  legend?: string;
  hint?: string;
}) {
  // null: closed. -1: adding. Otherwise the index being edited.
  const [editing, setEditing] = useState<number | null>(null);
  const full = value.length >= CAREER_MAX_ENTRIES;

  const save = (entry: CareerEntry) => {
    const next = editing === null || editing < 0 ? [...value, entry] : value.map((e, i) => (i === editing ? entry : e));
    onChange(sortCareer(next));
    setEditing(null);
  };

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-sm font-semibold">{legend}</legend>
      <p className="text-sm text-muted-foreground">{hint}</p>
      {value.length ? (
        <ol className="flex flex-col divide-y rounded-2xl shadow-neu-inset-sm">
          {value.map((entry, i) => {
            const Icon = entry.kind === 'WORK' ? Briefcase : GraduationCap;
            return (
              <li key={`${entry.title}-${entry.start_year}-${i}`} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <Icon className="mt-1 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <CareerStep entry={entry} />
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(i)} aria-label={`Edit ${entry.title}`}>
                    <Pencil /> Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                    aria-label={`Remove ${entry.title}`}
                  >
                    <Trash2 /> Remove
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="rounded-2xl px-4 py-3 shadow-neu-inset-sm text-[15px] text-muted-foreground">No steps yet. Add what you do now.</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={() => setEditing(-1)} disabled={full} className="w-fit">
          <Plus /> Add a step
        </Button>
        {full && <span className="text-sm text-muted-foreground">You can add up to {CAREER_MAX_ENTRIES} steps.</span>}
      </div>
      {editing !== null && (
        <StepDialog
          key={editing}
          open
          initial={editing >= 0 ? (value[editing] as CareerEntry) : blank()}
          onOpenChange={(open) => !open && setEditing(null)}
          onSave={save}
        />
      )}
    </fieldset>
  );
}
