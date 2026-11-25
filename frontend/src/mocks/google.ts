// Mock Google sign-in. There is no Google in mock mode: the "Continue with Google"
// dialog builds a credential from an email and a name, and the mock treats it as a
// verified Google account whose Workspace domain (`hd`) is the email's domain.
// The backend checks a real Google ID token instead (backend/app/security/google.py).

import { clock } from '@/mocks/clock';

const CREDENTIAL_PREFIX = 'mock-google:';
const SIGNUP_PREFIX = 'mock-signup:';
const SIGNUP_TTL_MS = 10 * 60 * 1000;

export interface MockGoogleAccount {
  email: string;
  name?: string;
  picture?: string | null;
}

export interface MockGoogleIdentity {
  sub: string;
  email: string;
  hosted_domain: string | null;
  name: string;
  picture: string | null;
}

export interface MockSignupClaims {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
  role: 'STUDENT' | 'MENTOR';
  expires_at: number;
}

export const mockGoogleSub = (email: string) => `mock|${email.trim().toLowerCase()}`;

export function mockGoogleCredential(account: MockGoogleAccount): string {
  return CREDENTIAL_PREFIX + encodeURIComponent(JSON.stringify(account));
}

function decode(value: string, prefix: string): Record<string, unknown> | null {
  if (!value.startsWith(prefix)) return null;
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(value.slice(prefix.length)));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The identity in a mock credential, or null when it isn't one. */
export function readMockGoogleCredential(credential: unknown): MockGoogleIdentity | null {
  const raw = typeof credential === 'string' ? decode(credential, CREDENTIAL_PREFIX) : null;
  const email = typeof raw?.email === 'string' ? raw.email.trim().toLowerCase() : '';
  const [local = '', domain = ''] = email.split('@');
  if (!local || !domain) return null;
  const name = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : local;
  return {
    sub: mockGoogleSub(email),
    email,
    hosted_domain: domain,
    name,
    picture: typeof raw?.picture === 'string' && raw.picture ? raw.picture : null,
  };
}

export function makeMockSignupToken(identity: MockGoogleIdentity, role: 'STUDENT' | 'MENTOR'): string {
  const claims: MockSignupClaims = {
    sub: identity.sub,
    email: identity.email,
    name: identity.name,
    picture: identity.picture,
    role,
    expires_at: clock.now().getTime() + SIGNUP_TTL_MS,
  };
  return SIGNUP_PREFIX + encodeURIComponent(JSON.stringify(claims));
}

/** The claims in a sign-up token, or null when it is malformed or expired. */
export function readMockSignupToken(token: unknown): MockSignupClaims | null {
  const raw = typeof token === 'string' ? decode(token, SIGNUP_PREFIX) : null;
  if (
    !raw ||
    typeof raw.sub !== 'string' ||
    typeof raw.email !== 'string' ||
    typeof raw.name !== 'string' ||
    (raw.role !== 'STUDENT' && raw.role !== 'MENTOR') ||
    typeof raw.expires_at !== 'number' ||
    raw.expires_at < clock.now().getTime()
  ) {
    return null;
  }
  return {
    sub: raw.sub,
    email: raw.email,
    name: raw.name,
    picture: typeof raw.picture === 'string' ? raw.picture : null,
    role: raw.role,
    expires_at: raw.expires_at,
  };
}
