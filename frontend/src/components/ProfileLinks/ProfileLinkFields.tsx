import { Field } from '@/components/Field';
import { Input } from '@/components/ui/input';
import type { ProfileLinks as Links } from '@/types';
import { ProfileLinks } from './ProfileLinks';

export type LinkValues = { [K in keyof Links]: string };

export const linkValues = (links: Partial<Links>): LinkValues => ({
  linkedin_url: links.linkedin_url ?? '',
  github_url: links.github_url ?? '',
  cv_url: links.cv_url ?? '',
});

const FIELDS: { key: keyof Links; label: string; placeholder: string }[] = [
  { key: 'linkedin_url', label: 'LinkedIn', placeholder: 'https://www.linkedin.com/in/your-name' },
  { key: 'github_url', label: 'GitHub', placeholder: 'https://github.com/your-name' },
  { key: 'cv_url', label: 'CV', placeholder: 'https://drive.google.com/file/d/…' },
];

/** The three optional profile links, with a preview of the icons others will see. */
export function ProfileLinkFields({
  value,
  onChange,
  errors = {},
  name,
}: {
  value: LinkValues;
  onChange: (next: LinkValues) => void;
  errors?: Partial<Record<keyof Links, string>>;
  name: string;
}) {
  const preview = Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, v.trim().startsWith('https://') ? v.trim() : null]),
  ) as Partial<Links>;
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-1 text-sm font-semibold">Links</legend>
      <p className="text-sm text-muted-foreground">Optional. Paste full https:// links; others see them as icons on your profile.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {FIELDS.map(({ key, label, placeholder }) => (
          <Field key={key} id={key} label={label} optional error={errors[key]}>
            <Input type="url" inputMode="url" placeholder={placeholder} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
          </Field>
        ))}
      </div>
      <div className="flex min-h-10 items-center gap-3">
        <span className="text-sm text-muted-foreground">Preview:</span>
        <ProfileLinks links={preview} name={name} />
      </div>
    </fieldset>
  );
}
