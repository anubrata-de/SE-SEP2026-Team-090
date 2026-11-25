/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USE_MOCKS?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_MOCK_DELAY_MS?: string;
  /** OAuth client ID (Web application) for "Sign in with Google". Not a secret. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** "true": sign in to a local backend without Google (DEV_FAKE_GOOGLE). `npm run dev` only. */
  readonly VITE_DEV_SIGN_IN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
