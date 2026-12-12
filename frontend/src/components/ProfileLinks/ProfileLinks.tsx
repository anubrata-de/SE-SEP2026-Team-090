import type { ComponentType, SVGProps } from 'react';
import { FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { ProfileLinks as Links } from '@/types';
import { GitHubIcon, LinkedInIcon } from './brandIcons';

const KINDS: { key: keyof Links; label: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { key: 'linkedin_url', label: 'LinkedIn', Icon: LinkedInIcon },
  { key: 'github_url', label: 'GitHub', Icon: GitHubIcon },
  { key: 'cv_url', label: 'CV', Icon: FileText },
];

/** A profile's LinkedIn, GitHub and CV links as icon buttons. Renders nothing when there are none. */
export function ProfileLinks({ links, name }: { links: Partial<Links>; name: string }) {
  const shown = KINDS.filter(({ key }) => links[key]);
  if (!shown.length) return null;
  return (
    <ul aria-label={`${name}'s links`} className="flex flex-wrap gap-2">
      {shown.map(({ key, label, Icon }) => (
        <li key={key}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button asChild variant="outline" size="icon">
                <a href={links[key] ?? undefined} target="_blank" rel="noopener noreferrer" aria-label={`${name}'s ${label} (opens in a new tab)`}>
                  <Icon className="size-5" />
                </a>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}
