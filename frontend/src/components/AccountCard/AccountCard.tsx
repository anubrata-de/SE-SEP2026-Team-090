import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Save, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api';
import { useAuth, useMe } from '@/context/AuthProvider';
import { ConfirmButton } from '@/components/ConfirmButton';
import { Field } from '@/components/Field';
import { Spinner } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { useAction } from '@/cachingClient/query';

/** Name, read-only email, and account deactivation (R10). */
export function AccountCard() {
  const me = useMe();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(me.name);
  const save = useAction(() => api.updateMe({ name: name.trim() }), { success: 'Name saved' });
  const deactivate = useAction(() => api.deactivateMe(), {
    onSuccess: () => {
      setUser(null);
      toast.success('Your account is deactivated');
      navigate('/');
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length >= 2 && name.trim() !== me.name) save.mutate();
  };
  const isStudent = me.role === 'STUDENT';
  return (
    <Card>
      <CardHeader>
        <CardTitle>Account</CardTitle>
        <CardDescription>Your email is never shown to {isStudent ? 'mentors' : 'students'} or other users.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <form onSubmit={submit} className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]">
          <Field id="account-name" label="Name" error={name.trim().length < 2 ? 'Enter your name.' : null}>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Field id="account-email" label="Email">
            <Input value={me.email} readOnly disabled />
          </Field>
          <Button type="submit" variant="outline" disabled={save.isPending || name.trim() === me.name || name.trim().length < 2}>
            {save.isPending ? <Spinner /> : <Save />} Save name
          </Button>
        </form>
        <Separator />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex max-w-xl flex-col gap-1">
            <p className="font-semibold">Deactivate account</p>
            <p className="text-sm text-muted-foreground">
              Cancels your pending requests and ends your mentorships. Message history stays read-only for the other person.
            </p>
          </div>
          <ConfirmButton
            variant="outline"
            className="border-destructive text-destructive-text hover:bg-destructive-soft"
            title="Deactivate your account?"
            description="Your pending requests are cancelled and your mentorships end. You can't undo this here."
            confirmLabel="Deactivate"
            destructive
            pending={deactivate.isPending}
            onConfirm={() => deactivate.mutate()}
          >
            <UserX /> Deactivate
          </ConfirmButton>
        </div>
      </CardContent>
    </Card>
  );
}
