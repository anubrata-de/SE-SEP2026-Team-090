import { Toaster as Sonner, type ToasterProps } from 'sonner';

/** shadcn/ui toaster: themed Sonner toasts for success, error and info feedback. */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="bottom-right"
      closeButton
      richColors
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            'group toast group-[.toaster]:rounded-xl group-[.toaster]:border-border group-[.toaster]:font-sans group-[.toaster]:shadow-lg',
          title: 'group-[.toast]:text-[15px] group-[.toast]:font-semibold',
          description: 'group-[.toast]:text-sm',
          actionButton: 'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton: 'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
