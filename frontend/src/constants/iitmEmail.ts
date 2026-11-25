// Who may sign in, and the role each email structure maps to. These mirror the
// backend's defaults (backend/app/config.py). The backend decides; the mock API
// copies these rules and the sign-in pages use them for hints.

/** Google Workspace domains (the token's `hd` claim) that may sign in. */
export const IITM_GOOGLE_DOMAINS: readonly string[] = ['ds.study.iitm.ac.in', 'study.iitm.ac.in'];

/** Students: roll-number address. */
export const STUDENT_EMAIL = /^\d{2}[a-z]{1,2}\d{7}@ds\.study\.iitm\.ac\.in$/i;
/** Mentors: name-based IITM address. */
export const MENTOR_EMAIL = /^[a-z][a-z0-9._-]*@(ds\.)?study\.iitm\.ac\.in$/i;

export const STUDENT_EMAIL_EXAMPLE = '23f1000123@ds.study.iitm.ac.in';
export const MENTOR_EMAIL_EXAMPLE = 'jane.doe@study.iitm.ac.in';
