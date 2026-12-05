import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The soft-UI shadows from tailwind.config.ts. Without this, tailwind-merge reads `shadow-neu-sm`
// as a shadow colour, so a later `shadow-none` or `shadow-md` would not replace it.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      shadow: [
        {
          shadow: ['neu', 'neu-xs', 'neu-sm', 'neu-md', 'neu-lg', 'neu-xl', 'neu-inset', 'neu-inset-xs', 'neu-inset-sm', 'neu-modal'],
        },
      ],
    },
  },
});

/** Merge Tailwind classes, letting later utilities win (shadcn/ui helper). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
