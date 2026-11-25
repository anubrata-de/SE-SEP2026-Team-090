// Who may sign in, and the role each email structure maps to. These mirror the
// backend's defaults (backend/app/config.py). The backend decides; the mock API
// copies these rules and the sign-in pages use them for hints.

/** Google Workspace domains (the token's `hd` claim) that may sign in, with their subdomains. */
export const IITM_GOOGLE_DOMAINS: readonly string[] = ['study.iitm.ac.in', 'alumni.iitm.ac.in'];

export function isIitmDomain(domain: string | null | undefined): boolean {
  return !!domain && IITM_GOOGLE_DOMAINS.some((allowed) => domain === allowed || domain.endsWith(`.${allowed}`));
}

/** Students: roll number (year, f or ds, 6 or 7 digits) at a programme subdomain of study.iitm.ac.in. */
export const STUDENT_EMAIL = /^\d{2}(f|ds)\d{6,7}@[a-z]{2}\.study\.iitm\.ac\.in$/i;
/** Mentors: their IITM alumni address. */
export const MENTOR_EMAIL = /^[a-z0-9][a-z0-9._-]*@alumni\.iitm\.ac\.in$/i;
/** Admins: a staff address, and on the admin allowlist. */
export const ADMIN_EMAIL = /^[a-z0-9][a-z0-9._-]*@study\.iitm\.ac\.in$/i;

export const STUDENT_EMAIL_EXAMPLE = '23f1000123@ds.study.iitm.ac.in';
export const MENTOR_EMAIL_EXAMPLE = 'jane.doe@alumni.iitm.ac.in';
export const ADMIN_EMAIL_EXAMPLE = 'mentoring.admin@study.iitm.ac.in';
