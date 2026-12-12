import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, FlaskConical } from 'lucide-react';
import { DEV_SIGN_IN, USE_MOCKS } from '@/api';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/utils/cn';
import { MockGoogleButton } from '@/pages/auth/components/MockGoogleButton';

export type GoogleButtonText = 'signin_with' | 'signup_with' | 'continue_with';

export interface GoogleSignInButtonProps {
  /** Called with Google's ID token, or a mock credential in mock mode. */
  onCredential: (credential: string) => void;
  text?: GoogleButtonText;
  busy?: boolean;
}

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

/**
 * "Sign in with Google". In mock mode, and with the dev sign-in, a stand-in that opens an account
 * chooser. With the dev sign-in and a client ID, both: Google's button for a real IITM account,
 * and the chooser for made-up ones.
 */
export function GoogleSignInButton(props: GoogleSignInButtonProps) {
  if (USE_MOCKS || (DEV_SIGN_IN && !CLIENT_ID)) return <MockGoogleButton {...props} />;
  if (!DEV_SIGN_IN) return <GoogleIdentityButton {...props} />;
  return (
    <div className="flex flex-col gap-2">
      <GoogleIdentityButton {...props} />
      <MockGoogleButton {...props} label="Dev sign-in, without Google" icon={<FlaskConical />} />
    </div>
  );
}

const SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

let scriptLoading: Promise<void> | null = null;
let initialized = false;
// Google Identity Services takes one callback per page; it forwards to the button on screen.
let onGoogleCredential: ((credential: string) => void) | null = null;

function loadGoogleIdentity(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  scriptLoading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoading = null; // Let a later mount try again.
      script.remove();
      reject(new Error('Google sign-in failed to load'));
    };
    document.head.appendChild(script);
  });
  return scriptLoading;
}

function ErrorAlert({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive" role="alert">
      <CircleAlert aria-hidden="true" />
      <span>{children}</span>
    </Alert>
  );
}

function GoogleIdentityButton({ onCredential, text = 'continue_with', busy }: GoogleSignInButtonProps) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    onGoogleCredential = onCredential;
    return () => {
      if (onGoogleCredential === onCredential) onGoogleCredential = null;
    };
  }, [onCredential]);

  useEffect(() => {
    if (!CLIENT_ID) return undefined;
    let cancelled = false;
    loadGoogleIdentity().then(
      () => {
        const gis = window.google?.accounts.id;
        const parent = container.current;
        if (cancelled || !gis || !parent) return;
        if (!initialized) {
          gis.initialize({
            client_id: CLIENT_ID,
            callback: (response) => onGoogleCredential?.(response.credential),
            ux_mode: 'popup',
            auto_select: false,
            cancel_on_tap_outside: true,
          });
          initialized = true;
        }
        parent.replaceChildren();
        gis.renderButton(parent, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill', // Rounded, like the app's own buttons.
          text,
          logo_alignment: 'left',
          width: Math.max(200, Math.min(400, parent.offsetWidth)), // Google allows 200 to 400 px.
        });
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [text]);

  if (!CLIENT_ID) return <ErrorAlert>Google sign-in isn't set up. Add VITE_GOOGLE_CLIENT_ID to frontend/.env.local.</ErrorAlert>;
  if (failed) return <ErrorAlert>Couldn't load Google sign-in. Check your connection, then reload the page.</ErrorAlert>;
  return (
    <div
      ref={container}
      aria-busy={busy || undefined}
      className={cn('flex min-h-11 w-full justify-center', busy && 'pointer-events-none opacity-60')}
    />
  );
}
