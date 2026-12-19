import type {
  AuditEntityType,
  CareerEntry,
  DeclineReason,
  Mode,
  ModesOffered,
  MissedBy,
  NotificationType,
  RequestStatus,
  Role,
  SessionStatus,
  Settings,
  StudentLevel,
  TagType,
  VerificationStatus,
  AccountStatus,
  MentorshipStatus,
} from '@/types';
import { DAY_MS, clock } from '@/mocks/clock';
import { DB_VERSION, nextId, type Db, type MentorshipRow, type RequestRow, type SessionRow } from '@/mocks/db';
import { mockGoogleSub } from '@/mocks/google';
import { CASE_MENTORS, PROGRESS_CASES, type CaseSession } from '@/mocks/progressCases';

// All people below are generated. Names are random combinations; no record
// describes a real person.

// Everyone signs in with an IITM Google account (no passwords). Students have
// roll-number emails at ds.study.iitm.ac.in; mentors use @alumni.iitm.ac.in; the admin a staff @study.iitm.ac.in address.

/** The mock's admin allowlist, like the backend's ADMIN_EMAILS. */
export const MOCK_ADMIN_EMAILS: readonly string[] = ['mentoring.admin@study.iitm.ac.in'];

const AARAV_EMAIL = '22f1000101@ds.study.iitm.ac.in';
const NEHA_EMAIL = '23f1000207@ds.study.iitm.ac.in';

export const DEMO_ACCOUNTS = [
  { key: 'student', label: 'Student', name: 'Aarav Sen', email: AARAV_EMAIL },
  { key: 'mentor', label: 'Mentor', name: 'Meera Iyer', email: 'meera.iyer@alumni.iitm.ac.in' },
  { key: 'other-mentor', label: 'Mentor', name: 'Vikram Rao', email: 'vikram.rao@alumni.iitm.ac.in' },
  { key: 'admin', label: 'Admin', name: 'Program Admin', email: 'mentoring.admin@study.iitm.ac.in' },
  // Neha starts out waiting for verification and Tarun rejected, but an admin can change that, so they're
  // labelled by role only, like everyone else.
  { key: 'pending', label: 'Student', name: 'Neha Bose', email: NEHA_EMAIL },
  { key: 'rejected', label: 'Mentor', name: 'Tarun Bhat', email: 'tarun.bhat@alumni.iitm.ac.in' },
] as const;

export const DEFAULT_SETTINGS: Settings = {
  pending_request_limit: 3, // D-01
  request_expiry_days: 7, // D-02
  reminder_first_day: 3, // D-02
  reminder_second_day: 6, // D-02
  rerequest_cooldown_days: 30, // D-03
  default_capacity: 2, // D-04
  max_capacity: 5, // D-04
  ongoing_mentorship_limit: 2, // D-05
  question_min_chars: 50, // D-06
  question_max_chars: 600, // D-06
  feedback_window_days: 14, // D-07
  rating_min_count: 3, // D-07
  inactivity_nudge_days: 30, // D-08
  stale_flag_days: 60, // D-08
  auto_verify_students: false, // D-17
};

const FIRST_NAMES = [
  'Aditya', 'Diya', 'Varun', 'Pooja', 'Rahul', 'Shreya', 'Siddharth', 'Nisha', 'Manav', 'Anjali',
  'Isha', 'Kriti', 'Aman', 'Lavanya', 'Dhruv', 'Mitali', 'Pranav', 'Swati', 'Zoya', 'Gautam',
  'Ritika', 'Abhinav', 'Aisha', 'Sakshi', 'Vivek', 'Nandini', 'Ayaan', 'Rhea', 'Samar', 'Juhi',
  'Devika', 'Rajat', 'Irfan', 'Leela', 'Kiran', 'Meghna', 'Arnav', 'Pallavi', 'Rishi', 'Tanya',
  'Uday', 'Vani', 'Yamini', 'Akash', 'Bina', 'Chirag', 'Esha', 'Faisal', 'Gita', 'Hemant',
];

const LAST_NAMES = [
  'Reddy', 'Chatterjee', 'Agarwal', 'Patil', 'Saxena', 'Krishnan', 'Fernandes', 'Khan', 'Hegde',
  'Naidu', 'Ghosh', 'Dutta', 'Mukherjee', 'Pandey', 'Bhatt', 'Kamath', 'Shetty', 'Sinha', 'Arora',
  'Bajaj', 'Rathore', 'Varma', 'Prasad', 'Lal', 'Sethi', 'Goel', 'Ahuja', 'Rajan', 'Murthy', 'Basu',
];

const QUESTIONS: Record<string, string[]> = {
  Job: [
    'How did you prepare for data analyst interviews while still studying, and what would you focus on in the last semester?',
    'I have two offers: a large services company and a small product startup. How would you weigh learning against stability in the first job?',
    'Which projects on my resume would actually matter to a hiring manager for an entry-level analytics role?',
  ],
  'Higher studies': [
    "Should I apply for a master's in Germany this cycle or work for a year first to strengthen my profile?",
    "I'm choosing between MS programmes in Germany and the Netherlands. What mattered most to you when you shortlisted universities?",
    'How did you fund your master’s abroad, and which scholarships were realistic for a BS graduate from an online programme?',
  ],
  Startup: [
    'I want to build a small analytics product with two friends after graduating. How should I think about funding the first year?',
    'How did you decide when to leave your job and work on the startup full time, and what savings did you need?',
  ],
  Research: [
    'How do I approach a professor for a research assistant role when I have no publications yet?',
    'Is a research internship before a PhD application worth delaying graduation by a term?',
  ],
};

const TRIED: string[] = [
  'Read the admission pages of six universities and spoke to two seniors.',
  'Compared tuition and course lists for eight programmes and joined two webinars.',
  'Practised SQL and case questions online for a month and did two mock interviews.',
  'Wrote a one-page plan and costed the first six months with my co-founders.',
  'Emailed two professors and read their recent papers.',
];

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface StudentSpec {
  name: string;
  email?: string;
  verification?: VerificationStatus;
  account?: AccountStatus;
  createdDaysAgo?: number;
  rejection?: string;
  level?: StudentLevel;
  graduation?: string;
  summary?: string;
  tags?: string[];
}

interface MentorSpec {
  name: string;
  email?: string;
  verification?: VerificationStatus;
  account?: AccountStatus;
  createdDaysAgo?: number;
  rejection?: string;
  hidden?: boolean;
  year: number;
  role: string;
  org: string;
  experience: string;
  modes?: ModesOffered;
  capacity?: number;
  accepting?: boolean;
  tags?: string[];
  /** Defaults to one current step: the role and organisation above, since graduating. */
  career?: CareerEntry[];
}

const work = (title: string, organisation: string, start: number, end: number | null, summary = ''): CareerEntry => ({
  kind: 'WORK', title, organisation, start_year: start, end_year: end, summary,
});
const study = (title: string, organisation: string, start: number, end: number | null, summary = ''): CareerEntry => ({
  kind: 'STUDY', title, organisation, start_year: start, end_year: end, summary,
});

export function createSeed(): Db {
  const rand = mulberry32(90);
  const now = clock.now();
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)] as T;
  const sample = <T,>(items: readonly T[], count: number): T[] => {
    const pool = [...items];
    const out: T[] = [];
    while (out.length < count && pool.length) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0] as T);
    return out;
  };
  const ago = (days: number, hours = 0) =>
    new Date(now.getTime() - days * DAY_MS - hours * 3_600_000).toISOString();
  const at = (days: number, hour: number, minute = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(hour, minute, 0, 0);
    return d.toISOString();
  };
  const plusDays = (iso: string, days: number) =>
    new Date(new Date(iso).getTime() + days * DAY_MS).toISOString();

  const db: Db = {
    version: DB_VERSION,
    seq: {},
    current_user_id: null,
    users: [],
    student_profiles: [],
    mentor_profiles: [],
    tags: [],
    tag_merges: [],
    tag_dismissals: [],
    requests: [],
    mentorships: [],
    messages: [],
    sessions: [],
    feedback: [],
    reports: [],
    blocks: [],
    notifications: [],
    audit: [],
    sign_ins: [],
    settings: { ...DEFAULT_SETTINGS },
  };

  // ---- Tags ---------------------------------------------------------------
  const TAGS: Record<TagType, string[]> = {
    PATHWAY: ['Job', 'Higher studies', 'Startup', 'Research'],
    DOMAIN: [
      'Data science', 'Software engineering', 'Analytics', 'Finance', 'Product management',
      'Quantitative finance', 'Entrepreneurship', 'AI research', 'Public policy',
    ],
    SKILL: [
      'Statistics', 'Machine learning', 'Python', 'SQL', 'Deep learning', 'System design',
      'Interview prep', 'University applications', 'Resume review', 'Fundraising',
      'Research writing', 'Data visualization',
    ],
  };
  for (const type of Object.keys(TAGS) as TagType[]) {
    for (const name of TAGS[type]) db.tags.push({ id: nextId(db, 'tags'), type, name, active: true });
  }
  db.tags.push({ id: nextId(db, 'tags'), type: 'DOMAIN', name: 'Blockchain', active: false });
  const tagId = (name: string) => {
    const tag = db.tags.find((t) => t.name === name);
    if (!tag) throw new Error(`Unknown seed tag ${name}`);
    return tag.id;
  };

  // ---- Audit and notifications ---------------------------------------------
  const audit = (
    actor: number | null,
    entity_type: AuditEntityType,
    entity_id: number,
    action: string,
    from: string | null,
    to: string | null,
    created_at: string,
    reason: string | null = null,
  ) => {
    db.audit.push({
      id: nextId(db, 'audit'),
      actor_id: actor,
      entity_type,
      entity_id,
      action,
      from_status: from,
      to_status: to,
      reason,
      created_at,
    });
  };
  const notify = (
    user_id: number,
    type: NotificationType,
    title: string,
    body: string,
    link: string | null,
    created_at: string,
    read = true,
  ) => {
    db.notifications.push({
      id: nextId(db, 'notifications'),
      user_id,
      type,
      title,
      body,
      link,
      created_at,
      read_at: read ? plusDays(created_at, 0.1) : null,
    });
  };

  // ---- Users ----------------------------------------------------------------
  const adminId = nextId(db, 'users');
  const adminEmail = MOCK_ADMIN_EMAILS[0] ?? 'mentoring.admin@study.iitm.ac.in';
  db.users.push({
    id: adminId,
    email: adminEmail,
    google_sub: mockGoogleSub(adminEmail),
    avatar_url: null,
    name: 'Program Admin',
    role: 'ADMIN',
    account_status: 'ACTIVE',
    verification_status: 'VERIFIED',
    rejection_reason: null,
    rejected_at: null,
    profile_edited_at: null,
    submitted_at: ago(200),
    resubmitted: false,
    verified_at: ago(200),
    hidden: false,
    created_at: ago(200),
  });

  const usedNames = new Set<string>();
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.');
  // Made-up handles ending in "-demo", so the demo people's links don't point at real people's profiles.
  const profileLinks = (name: string) => {
    const handle = `${slug(name).replace(/\./g, '-')}-demo`;
    return { linkedin_url: `https://www.linkedin.com/in/${handle}`, github_url: `https://github.com/${handle}`, cv_url: null };
  };

  const addUser = (
    role: Role,
    spec: {
      name: string;
      email?: string;
      verification?: VerificationStatus;
      account?: AccountStatus;
      createdDaysAgo?: number;
      rejection?: string;
      hidden?: boolean;
    },
  ) => {
    usedNames.add(spec.name);
    const id = nextId(db, 'users');
    const created = ago(spec.createdDaysAgo ?? 60 + Math.floor(rand() * 60));
    const verification = spec.verification ?? 'VERIFIED';
    // Generated roll numbers use the 2xxxxxx range, so they never clash with the demo accounts' 1xxxxxx.
    const email =
      spec.email ??
      (role === 'STUDENT' ? `${21 + (id % 4)}f${2000000 + id}@ds.study.iitm.ac.in` : `${slug(spec.name)}@alumni.iitm.ac.in`);
    db.users.push({
      id,
      email,
      google_sub: mockGoogleSub(email),
      avatar_url: null,
      name: spec.name,
      role,
      account_status: spec.account ?? 'ACTIVE',
      verification_status: verification,
      rejection_reason: verification === 'REJECTED' ? (spec.rejection ?? 'Details could not be confirmed') : null,
      rejected_at: verification === 'REJECTED' ? plusDays(created, 1) : null,
      profile_edited_at: created,
      submitted_at: created,
      resubmitted: false,
      verified_at: verification === 'VERIFIED' ? plusDays(created, 1) : null,
      hidden: spec.hidden ?? false,
      created_at: created,
    });
    audit(id, 'USER', id, 'REGISTER', null, 'PENDING', created);
    if (verification === 'VERIFIED') audit(adminId, 'USER', id, 'VERIFY', 'PENDING', 'VERIFIED', plusDays(created, 1));
    if (verification === 'REJECTED')
      audit(adminId, 'USER', id, 'REJECT', 'PENDING', 'REJECTED', plusDays(created, 1), spec.rejection ?? null);
    if (spec.account === 'SUSPENDED') audit(adminId, 'USER', id, 'SUSPEND', 'ACTIVE', 'SUSPENDED', ago(9));
    if (spec.account === 'DEACTIVATED') audit(id, 'USER', id, 'DEACTIVATE', 'ACTIVE', 'DEACTIVATED', ago(31));
    return id;
  };

  const addStudent = (spec: StudentSpec) => {
    const id = addUser('STUDENT', spec);
    db.student_profiles.push({
      user_id: id,
      level: spec.level ?? 'DEGREE',
      expected_graduation: spec.graduation ?? pick(['2026', '2026', '2027']),
      summary: spec.summary ?? '',
      career: [],
      ...profileLinks(spec.name),
      tag_ids: (spec.tags ?? []).map(tagId),
    });
    return id;
  };

  const addMentor = (spec: MentorSpec) => {
    const id = addUser('MENTOR', spec);
    db.mentor_profiles.push({
      user_id: id,
      graduation_year: spec.year,
      current_role: spec.role,
      organisation: spec.org,
      experience: spec.experience,
      career: spec.career ?? [
        (/\b(student|ms|msc|phd)\b/i.test(spec.role) ? study : work)(spec.role, spec.org, spec.year, null),
      ],
      modes_offered: spec.modes ?? 'BOTH',
      capacity: spec.capacity ?? 2,
      accepting_requests: spec.accepting ?? true,
      ...profileLinks(spec.name),
      tag_ids: (spec.tags ?? []).map(tagId),
    });
    return id;
  };

  // Named mentors, following the canvas storyline.
  const meera = addMentor({
    name: 'Meera Iyer', year: 2023, role: 'Machine learning engineer', org: 'Health-tech company',
    experience: "Did an MS in Data Science in Germany after the BS, then moved into ML engineering. Happy to talk through shortlisting universities, statements of purpose and whether to work first.",
    capacity: 2, tags: ['Higher studies', 'Job', 'Data science', 'Statistics', 'Machine learning', 'University applications', 'Interview prep'],
    career: [
      work('Machine learning engineer', 'Health-tech company', 2025, null, 'Build and monitor models that flag at-risk patients for follow-up.'),
      study('MS Data Science', 'University in Germany', 2023, 2025, 'Thesis on forecasting hospital demand. Worked part-time as a research assistant.'),
      work('Data science intern', 'Analytics startup', 2022, 2023, 'Final-year internship alongside the BS.'),
    ],
  });
  const rohan = addMentor({
    name: 'Rohan Das', year: 2023, role: 'MSc Statistics student', org: 'University in India',
    experience: 'Worked a year as an analyst before starting an MSc in Statistics. Can help with entrance exams, research interests and funding in India.',
    modes: 'ONGOING', capacity: 2, tags: ['Higher studies', 'Research', 'Data science', 'Statistics', 'Python'],
    career: [
      study('MSc Statistics', 'University in India', 2024, null, 'Second year, focusing on survey methods.'),
      work('Data analyst', 'Market research firm', 2023, 2024, 'Cleaned and analysed consumer survey data before going back to study.'),
    ],
  });
  const kavya = addMentor({
    name: 'Kavya Nair', year: 2024, role: 'Data analyst', org: 'E-commerce company',
    experience: 'Got my first analyst role in the final term of the BS. I can help with SQL interview rounds, case questions and building a portfolio.',
    capacity: 3, tags: ['Job', 'Analytics', 'Data science', 'SQL', 'Interview prep', 'Data visualization', 'Resume review'],
    career: [
      work('Data analyst', 'E-commerce company', 2024, null, 'Own the weekly sales and returns dashboards for two categories.'),
      work('Analytics intern', 'Retail startup', 2023, 2024, 'Got the offer from this internship in the final term of the BS.'),
    ],
  });
  const sana = addMentor({
    name: 'Sana Kapoor', year: 2024, role: 'MS Data Science student', org: 'University in Germany',
    experience: "Worked a year as a data analyst before applying for a master's. Happy to talk through shortlisting universities, funding, and whether to work first.",
    capacity: 2, tags: ['Higher studies', 'Job', 'Data science', 'Statistics', 'Machine learning', 'University applications'],
    career: [
      study('MS Data Science', 'University in Germany', 2025, null),
      work('Data analyst', 'Logistics company', 2024, 2025, 'Worked a year to save for the master\'s and decide on a specialisation.'),
    ],
  });
  const ananya = addMentor({
    name: 'Ananya Pillai', year: 2025, role: 'Research assistant', org: 'University research lab',
    experience: 'Joined a research lab straight after the BS. Can help with approaching professors, reading papers and writing a research statement.',
    capacity: 3, tags: ['Research', 'Data science', 'AI research', 'Machine learning', 'Research writing', 'Deep learning'],
    career: [
      work('Research assistant', 'University research lab', 2025, null, 'Machine learning for low-resource languages. Co-author on one workshop paper.'),
    ],
  });
  const vikram = addMentor({
    name: 'Vikram Rao', year: 2024, role: 'Data engineer', org: 'E-commerce company',
    experience: 'Data engineer working on pipelines and warehousing. Can help with backend and data engineering interviews, and system design basics.',
    capacity: 4, tags: ['Job', 'Higher studies', 'Software engineering', 'Data science', 'Python', 'SQL', 'System design'],
    career: [
      work('Data engineer', 'E-commerce company', 2025, null, 'Batch and streaming pipelines for the orders warehouse.'),
      work('Junior backend developer', 'SaaS company', 2024, 2025),
    ],
  });
  const sneha = addMentor({
    name: 'Sneha Kulkarni', year: 2023, role: 'PhD student, statistics', org: 'University in the US',
    experience: 'PhD applications, GRE and choosing advisors. Taking a break from new mentees this term.',
    modes: 'ONGOING', capacity: 2, accepting: false, tags: ['Research', 'Higher studies', 'Statistics', 'Research writing'],
    career: [
      study('PhD, Statistics', 'University in the US', 2024, null),
      work('Research intern', 'Public health institute', 2023, 2024),
    ],
  });
  const imran = addMentor({
    name: 'Imran Qureshi', year: 2025, role: 'MS Computer Science student', org: 'University in Canada',
    experience: 'Applied to MS programmes in Canada and the US in my final term. Happy to review shortlists and timelines.',
    capacity: 2, tags: ['Higher studies', 'Software engineering', 'System design', 'University applications'],
    career: [study('MS Computer Science', 'University in Canada', 2025, null, 'Distributed systems track.')],
  });
  const arjun = addMentor({
    name: 'Arjun Menon', year: 2022, role: 'Co-founder', org: 'Ed-tech startup',
    experience: 'Started a small ed-tech company with two batchmates. I can talk about validating ideas and early hiring, less so about funding.',
    modes: 'ONE_OFF', capacity: 2, tags: ['Startup', 'Entrepreneurship', 'Fundraising'],
    career: [
      work('Co-founder', 'Ed-tech startup', 2023, null, 'Practice tests for school students. Team of six.'),
      work('Product analyst', 'Ed-tech company', 2022, 2023),
    ],
  });
  const priya = addMentor({
    name: 'Priya Sharma', year: 2023, role: 'Business analyst', org: 'Consulting firm',
    experience: 'Business analyst in consulting. Can help with case interviews and moving from analytics into consulting.',
    capacity: 2, tags: ['Job', 'Analytics', 'SQL', 'Interview prep'],
    career: [
      work('Business analyst', 'Consulting firm', 2024, null),
      work('Data analyst', 'Insurance company', 2023, 2024),
    ],
  });
  const nikhil = addMentor({
    name: 'Nikhil Joshi', year: 2024, role: 'Research fellow', org: 'Public policy lab',
    experience: 'Research fellow working on data for public policy. Can help with research jobs outside academia.',
    capacity: 2, tags: ['Research', 'Public policy', 'Statistics', 'Research writing'],
  });
  const farhan = addMentor({
    name: 'Farhan Ali', year: 2022, role: 'Software engineer', org: 'Product company', account: 'DEACTIVATED',
    experience: 'Software engineering roles.', capacity: 2, tags: ['Job', 'Software engineering'],
  });
  const kunal = addMentor({
    name: 'Kunal Chopra', year: 2023, role: 'Product analyst', org: 'Fintech company',
    experience: 'Product analytics in fintech.', capacity: 2, tags: ['Job', 'Finance', 'Analytics', 'SQL'],
  });
  addMentor({
    name: 'Bhavna Desai', year: 2024, role: 'Data scientist', org: 'Logistics company', hidden: true,
    experience: 'Data science in logistics.', capacity: 2, tags: ['Job', 'Data science', 'Python'],
  });
  addMentor({
    name: 'Kabir Shah', year: 2025, role: 'Data analyst', org: 'Retail company', verification: 'PENDING', createdDaysAgo: 2,
    experience: 'Analyst in retail. Offering one-off calls about first jobs.', modes: 'ONE_OFF', capacity: 2,
    tags: ['Job', 'Analytics', 'SQL'],
  });
  addMentor({
    name: 'Riya Thomas', year: 2024, role: 'MS student', org: 'University in Ireland', verification: 'PENDING', createdDaysAgo: 1,
    experience: 'Studying for an MS abroad.', capacity: 2, tags: ['Higher studies', 'AI research'],
  });
  // Just applied: no pathway or domain yet, so not in the verification queue.
  addMentor({
    name: 'Harsh Mehta', year: 2023, role: 'Backend engineer', org: 'SaaS company', verification: 'PENDING', createdDaysAgo: 0.4,
    experience: 'Backend engineering.', capacity: 1,
  });
  addMentor({
    name: 'Tarun Bhat', year: 2025, role: 'Analytics consultant', org: 'Consulting firm', verification: 'REJECTED',
    createdDaysAgo: 6, rejection: "Couldn't confirm graduation: the graduation year doesn't match our records",
    experience: 'Analytics consulting.', capacity: 2, tags: ['Job', 'Analytics'],
  });

  // Generated verified mentors (domains avoid the unmet-demand topics on purpose).
  const mentorRoles = [
    ['Software engineer', 'Product company'], ['Data scientist', 'Bank'], ['ML engineer', 'Startup'],
    ['MS student', 'University in Germany'], ['Business analyst', 'Consulting firm'], ['Quant developer', 'Trading firm'],
    ['PhD student', 'University in the UK'], ['Analytics manager', 'Retail company'], ['Founder', 'SaaS startup'],
    ['Backend engineer', 'Fintech company'], ['Data analyst', 'Media company'], ['Research engineer', 'AI lab'],
  ] as const;
  const genericMentorDomains = ['Data science', 'Software engineering', 'Analytics', 'Finance', 'Entrepreneurship', 'AI research'];
  const generatedMentors: number[] = [];
  const freshName = () => {
    for (;;) {
      const name = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
      if (!usedNames.has(name)) return name;
    }
  };
  for (const [role, org] of mentorRoles) {
    const pathways = sample(TAGS.PATHWAY, 1 + Math.floor(rand() * 2));
    generatedMentors.push(
      addMentor({
        name: freshName(),
        year: 2021 + Math.floor(rand() * 5),
        role,
        org,
        experience: `${role} at a ${org.toLowerCase()}. Happy to share how I got here and what I'd do differently.`,
        modes: pick(['BOTH', 'BOTH', 'ONE_OFF', 'ONGOING'] as const),
        capacity: 1 + Math.floor(rand() * 4),
        accepting: rand() > 0.15,
        tags: [...pathways, ...sample(genericMentorDomains, 1 + Math.floor(rand() * 2)), ...sample(TAGS.SKILL, 2 + Math.floor(rand() * 3))],
      }),
    );
  }

  // Named students.
  const aarav = addStudent({
    name: 'Aarav Sen', email: AARAV_EMAIL, createdDaysAgo: 40, graduation: '2026',
    summary: "Final-year Degree student deciding between a master's in Germany and a data role in India.",
    tags: ['Higher studies', 'Data science', 'Statistics', 'Machine learning', 'Python', 'University applications'],
  });
  const tanvi = addStudent({ name: 'Tanvi Rao', graduation: '2026', tags: ['Higher studies', 'Data science', 'Statistics'] });
  const ishaan = addStudent({ name: 'Ishaan Gupta', graduation: '2026', tags: ['Startup', 'Entrepreneurship', 'Product management'] });
  const isha = addStudent({ name: 'Isha Verma', graduation: '2027', tags: ['Job', 'Finance', 'Quantitative finance'] });
  const om = addStudent({ name: 'Om Pandey', graduation: '2026', tags: ['Job', 'Software engineering'] });
  const yash = addStudent({ name: 'Yash Mishra', account: 'SUSPENDED', graduation: '2027', tags: ['Job', 'Analytics'] });
  addStudent({
    name: 'Neha Bose', email: NEHA_EMAIL, verification: 'PENDING', createdDaysAgo: 3, graduation: '2026', level: 'DEGREE',
    tags: ['Higher studies', 'Data science', 'Statistics'],
  });
  // Signed up but hasn't chosen a pathway or domain yet, so not in the verification queue.
  addStudent({ name: 'Karan Malhotra', verification: 'PENDING', createdDaysAgo: 2, graduation: '2027', level: 'DEGREE' });
  addStudent({
    name: 'Diya Reddy', verification: 'REJECTED', createdDaysAgo: 5, graduation: '2026', level: 'DIPLOMA',
    rejection: 'The roll number and level you gave do not match an enrolled student', tags: ['Job', 'Analytics'],
  });

  // Generated students: 12 more waiting for verification, the rest verified. Ten of the 12 have filled in a
  // pathway and a domain, so they're in the queue; the tags are fixed so the random sequence stays the same.
  const studentDomains = ['Data science', 'Software engineering', 'Analytics', 'Finance', 'Product management', 'Quantitative finance', 'AI research'];
  const generatedStudents: number[] = [];
  for (let i = 0; i < 51; i += 1) {
    const pending = i < 12;
    const id = addStudent({
      name: freshName(),
      verification: pending ? 'PENDING' : 'VERIFIED',
      createdDaysAgo: pending ? rand() * 3 : 30 + rand() * 120,
      level: pick(['DEGREE', 'DEGREE', 'DEGREE', 'DIPLOMA', 'FOUNDATION'] as const),
      tags: pending
        ? i < 10 ? [...TAGS.PATHWAY.slice(i % 4, i % 4 + 1), ...studentDomains.slice(i % 7, i % 7 + 1)] : []
        : [...sample(TAGS.PATHWAY, 1 + Math.floor(rand() * 2)), ...sample(studentDomains, 1 + Math.floor(rand() * 2)), ...sample(TAGS.SKILL, 2 + Math.floor(rand() * 2))],
    });
    if (!pending) generatedStudents.push(id);
  }

  // ---- Requests, mentorships, sessions ---------------------------------------
  const nameOf = (id: number) => db.users.find((u) => u.id === id)?.name ?? 'Someone';
  const firstName = (id: number) => nameOf(id).split(' ')[0] ?? 'Someone';

  const addRequest = (spec: {
    student: number;
    mentor: number;
    decision: string;
    mode: Mode;
    status: RequestStatus;
    createdDaysAgo: number;
    decidedAfterDays?: number;
    question?: string;
    tried?: string;
    decline?: { reason: DeclineReason; note?: string; referred?: number };
  }): RequestRow => {
    const created = ago(spec.createdDaysAgo);
    const expires = plusDays(created, db.settings.request_expiry_days);
    let decided: string | null = null;
    if (spec.status === 'EXPIRED') decided = expires;
    else if (spec.status !== 'PENDING') decided = plusDays(created, spec.decidedAfterDays ?? 1 + rand() * 3);
    const row: RequestRow = {
      id: nextId(db, 'requests'),
      student_id: spec.student,
      mentor_id: spec.mentor,
      decision_tag_id: tagId(spec.decision),
      already_tried: spec.tried ?? pick(TRIED),
      question: spec.question ?? pick(QUESTIONS[spec.decision] ?? QUESTIONS.Job ?? []),
      mode: spec.mode,
      status: spec.status,
      decline_reason: spec.decline?.reason ?? null,
      decline_note: spec.decline?.note ?? null,
      referred_mentor_id: spec.decline?.referred ?? null,
      created_at: created,
      expires_at: expires,
      decided_at: decided,
      reminders_sent: spec.status === 'PENDING' ? (spec.createdDaysAgo >= 6 ? 2 : spec.createdDaysAgo >= 3 ? 1 : 0) : 2,
    };
    db.requests.push(row);
    audit(spec.student, 'MENTORING_REQUEST', row.id, 'CREATE', null, 'PENDING', created);
    if (decided) {
      const actor =
        spec.status === 'ACCEPTED' || spec.status === 'DECLINED'
          ? spec.mentor
          : spec.status === 'WITHDRAWN'
            ? spec.student
            : null;
      const action = { ACCEPTED: 'ACCEPT', DECLINED: 'DECLINE', WITHDRAWN: 'WITHDRAW', EXPIRED: 'EXPIRE', CANCELLED: 'CANCEL', PENDING: 'CREATE' }[spec.status];
      audit(actor, 'MENTORING_REQUEST', row.id, action, 'PENDING', spec.status, decided);
    }
    return row;
  };

  const addMentorship = (
    request: RequestRow,
    status: MentorshipStatus,
    opts: { endedDaysAgo?: number; endReason?: string; lastActivityDaysAgo?: number } = {},
  ): MentorshipRow => {
    const started = request.decided_at ?? request.created_at;
    const row: MentorshipRow = {
      id: nextId(db, 'mentorships'),
      request_id: request.id,
      student_id: request.student_id,
      mentor_id: request.mentor_id,
      mode: request.mode,
      status,
      started_at: started,
      ended_at: opts.endedDaysAgo !== undefined ? ago(opts.endedDaysAgo) : null,
      end_reason: opts.endReason ?? null,
      last_activity_at: opts.lastActivityDaysAgo !== undefined ? ago(opts.lastActivityDaysAgo) : started,
      nudged_at: null,
    };
    db.mentorships.push(row);
    audit(request.mentor_id, 'MENTORSHIP', row.id, 'CREATE', null, 'ACTIVE', started);
    if (status === 'COMPLETED' || status === 'ENDED') {
      audit(request.student_id, 'MENTORSHIP', row.id, status === 'COMPLETED' ? 'COMPLETE' : 'END', 'ACTIVE', status, row.ended_at ?? started, opts.endReason ?? null);
    } else if (status === 'PAUSED') {
      audit(request.student_id, 'MENTORSHIP', row.id, 'PAUSE', 'ACTIVE', 'PAUSED', ago(opts.lastActivityDaysAgo ?? 5));
    } else if (status === 'SUSPENDED') {
      audit(adminId, 'MENTORSHIP', row.id, 'SUSPEND', 'ACTIVE', 'SUSPENDED', ago(1), 'Open safety report');
    }
    return row;
  };

  const addSession = (
    ms: MentorshipRow,
    spec: {
      scheduled: string;
      proposedBy: number;
      status: SessionStatus;
      createdAt: string;
      confirmedAt?: string;
      agenda: string;
      meet?: string;
      notes?: string;
      duration?: number;
      /** Who missed a MISSED session; the student unless told otherwise. Null for one marked before that was asked. */
      missedBy?: MissedBy | null;
    },
  ): SessionRow => {
    const completed = spec.status === 'COMPLETED' ? plusDays(spec.scheduled, 1 / 24) : null;
    const row: SessionRow = {
      id: nextId(db, 'sessions'),
      mentorship_id: ms.id,
      scheduled_at: spec.scheduled,
      duration_min: spec.duration ?? 45,
      meet_link: spec.meet ?? (spec.confirmedAt ? `https://meet.google.com/mck-${ms.id}${db.sessions.length}-demo` : null),
      agenda: spec.agenda,
      shared_notes: spec.notes ?? '',
      status: spec.status,
      proposed_by: spec.proposedBy,
      confirmed_at: spec.confirmedAt ?? null,
      created_at: spec.createdAt,
      completed_at: completed,
      missed_by: spec.status === 'MISSED' ? (spec.missedBy === undefined ? 'STUDENT' : spec.missedBy) : null,
    };
    db.sessions.push(row);
    audit(spec.proposedBy, 'SESSION', row.id, 'PROPOSE', null, 'PROPOSED', spec.createdAt);
    const other = spec.proposedBy === ms.student_id ? ms.mentor_id : ms.student_id;
    if (spec.confirmedAt) audit(other, 'SESSION', row.id, 'CONFIRM', 'PROPOSED', 'SCHEDULED', spec.confirmedAt);
    if (spec.status === 'DECLINED') audit(other, 'SESSION', row.id, 'DECLINE', 'PROPOSED', 'DECLINED', plusDays(spec.createdAt, 1));
    // Only the mentor marks whether a session happened.
    if (spec.status === 'COMPLETED' && completed) audit(ms.mentor_id, 'SESSION', row.id, 'COMPLETE', 'SCHEDULED', 'COMPLETED', completed);
    if (spec.status === 'MISSED') audit(ms.mentor_id, 'SESSION', row.id, 'MISSED', 'SCHEDULED', 'MISSED', plusDays(spec.scheduled, 1));
    return row;
  };

  const addFeedback = (session: SessionRow, givenBy: number, rating: number, comment = '', created?: string) => {
    db.feedback.push({
      id: nextId(db, 'feedback'),
      session_id: session.id,
      given_by: givenBy,
      rating,
      comment,
      created_at: created ?? plusDays(session.completed_at ?? session.scheduled_at, 1 + rand() * 3),
    });
  };

  const addMessage = (ms: MentorshipRow, sender: number, body: string, created: string) => {
    db.messages.push({ id: nextId(db, 'messages'), mentorship_id: ms.id, sender_id: sender, body, created_at: created });
  };

  /** A finished past mentorship with completed sessions and the student's ratings. */
  const pastMentorship = (
    mentor: number,
    student: number,
    mode: Mode,
    status: 'COMPLETED' | 'ENDED',
    startDaysAgo: number,
    ratings: number[],
    mentorRates = true,
  ) => {
    const request = addRequest({
      student, mentor, decision: pick(['Job', 'Higher studies', 'Research'] as const), mode,
      status: 'ACCEPTED', createdDaysAgo: startDaysAgo + 1.5, decidedAfterDays: 0.5 + rand() * 2,
    });
    const ended = startDaysAgo - (ratings.length * 12 + 3);
    const ms = addMentorship(request, status, {
      endedDaysAgo: Math.max(ended, 5),
      endReason: status === 'ENDED' ? 'Got placed and no longer needs regular sessions' : undefined,
      lastActivityDaysAgo: Math.max(ended, 5),
    });
    ratings.forEach((rating, i) => {
      const scheduled = ago(startDaysAgo - 7 - i * 12);
      const s = addSession(ms, {
        scheduled, proposedBy: mentor, status: 'COMPLETED', createdAt: plusDays(scheduled, -4),
        confirmedAt: plusDays(scheduled, -3), agenda: pick(['Shortlisting options', 'Mock interview', 'Reviewing a plan', 'Next steps after results']),
      });
      addFeedback(s, student, rating, rating >= 4 ? 'Clear, practical advice.' : '');
      if (mentorRates) addFeedback(s, mentor, 5);
    });
    return ms;
  };

  // Aarav's requests (canvas: My requests board).
  addRequest({ student: aarav, mentor: rohan, decision: 'Higher studies', mode: 'ONGOING', status: 'PENDING', createdDaysAgo: 3,
    question: "Should I apply for a master's in Germany this cycle or work for a year first? I'm worried a gap year looks bad, but my profile is thin.",
    tried: 'Shortlisted 6 universities and read their admission pages. Talked to two seniors who chose to work first.' });
  addRequest({ student: aarav, mentor: kavya, decision: 'Job', mode: 'ONE_OFF', status: 'PENDING', createdDaysAgo: 1,
    question: 'How did you prepare for data analyst interviews while still studying? I want to keep a job option open while applying abroad.',
    tried: 'Practised SQL problems for a month and did one mock interview with a friend.' });
  const aaravMeeraReq = addRequest({ student: aarav, mentor: meera, decision: 'Higher studies', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 20, decidedAfterDays: 2,
    question: "I'm choosing between MS programmes in Germany. What mattered most to you when you shortlisted universities, and what would you skip?",
    tried: 'Compared tuition and course lists for 8 programmes and joined two university webinars.' });
  addRequest({ student: aarav, mentor: arjun, decision: 'Startup', mode: 'ONE_OFF', status: 'DECLINED', createdDaysAgo: 16, decidedAfterDays: 2,
    question: 'A friend and I want to build a small analytics tool for local shops. Should we try it during the final term or after graduating?',
    decline: { reason: 'OUTSIDE_EXPERIENCE', referred: vikram } });
  const aaravVikramReq = addRequest({ student: aarav, mentor: vikram, decision: 'Job', mode: 'ONE_OFF', status: 'ACCEPTED', createdDaysAgo: 12, decidedAfterDays: 1,
    question: 'What should I prepare for data engineering interviews, and how different are they from data analyst interviews in practice?',
    tried: 'Read two interview guides and built a small ETL project on public data.' });
  addRequest({ student: aarav, mentor: priya, decision: 'Job', mode: 'ONGOING', status: 'EXPIRED', createdDaysAgo: 27 });
  addRequest({ student: aarav, mentor: nikhil, decision: 'Research', mode: 'ONE_OFF', status: 'WITHDRAWN', createdDaysAgo: 29, decidedAfterDays: 3 });
  addRequest({ student: aarav, mentor: farhan, decision: 'Job', mode: 'ONGOING', status: 'CANCELLED', createdDaysAgo: 33, decidedAfterDays: 2 });

  // Mentorship 1: Aarav and Meera, ongoing.
  const m1 = addMentorship(aaravMeeraReq, 'ACTIVE', { lastActivityDaysAgo: 1 });
  addMessage(m1, meera, 'Happy to help, Aarav. Before our first call, could you list the three universities you’re most serious about?', plusDays(m1.started_at, 0.1));
  addMessage(m1, aarav, "Thanks! My top three are all in Germany. I've written down why for each, and I'll bring the list to the call.", plusDays(m1.started_at, 0.6));
  addMessage(m1, meera, "Good call last week. Next time let's go through funding options and the timeline for applications.", ago(4, 2));
  addMessage(m1, aarav, "Sounds good. I've proposed a Saturday morning for the funding conversation, after our call this week.", ago(1));
  const s1 = addSession(m1, {
    scheduled: at(-10, 20), proposedBy: meera, status: 'COMPLETED', createdAt: ago(14), confirmedAt: ago(13),
    agenda: 'Shortlisting universities and whether to work first',
    notes: 'Shortlist: three programmes in Germany. Action for Aarav: draft a statement of purpose outline before the next call.',
  });
  addFeedback(s1, meera, 5, 'Came well prepared with a clear shortlist.');
  addSession(m1, {
    scheduled: at(2, 19, 30), proposedBy: meera, status: 'SCHEDULED', createdAt: ago(5), confirmedAt: ago(4),
    agenda: 'Review the statement of purpose outline and recommendation letters', meet: 'https://meet.google.com/mck-aarav-meera',
  });
  addSession(m1, {
    scheduled: at(8, 11), proposedBy: aarav, status: 'PROPOSED', createdAt: ago(1),
    agenda: 'Funding options and application timeline',
  });

  // Mentorship 2: Aarav and Vikram, one-off; the first proposal was declined.
  const m2 = addMentorship(aaravVikramReq, 'ACTIVE', { lastActivityDaysAgo: 8 });
  addMessage(m2, vikram, 'Happy to do a one-off call about data engineering roles. Propose a time that suits you.', plusDays(m2.started_at, 0.2));
  addMessage(m2, aarav, "Thanks! I've proposed Thursday afternoon.", ago(9));
  addMessage(m2, vikram, 'Afternoons clash with work, sorry. Could you propose an evening after 7 PM instead?', ago(8));
  addSession(m2, {
    scheduled: at(4, 14), proposedBy: aarav, status: 'DECLINED', createdAt: ago(9),
    agenda: 'Data engineering interviews: what to prepare',
  });

  // Meera's two pending requests (canvas: Mentor inbox).
  addRequest({ student: tanvi, mentor: meera, decision: 'Higher studies', mode: 'ONGOING', status: 'PENDING', createdDaysAgo: 2,
    question: "I'm choosing between MS programmes in Germany and the Netherlands. What mattered most to you when you shortlisted universities, and what would you skip?",
    tried: 'Compared tuition and course lists for 8 programmes and joined two university webinars.' });
  addRequest({ student: ishaan, mentor: meera, decision: 'Startup', mode: 'ONE_OFF', status: 'PENDING', createdDaysAgo: 5,
    question: 'I want to build a small analytics product with two friends after graduating. How should I think about funding the first year?',
    tried: 'Wrote a one-page plan and costed the first six months with my co-founders.' });

  // Meera's past mentees: seven student ratings, average 4.6 (D-07).
  const [g0, g1, g2, g3, g4, g5, g6, g7, g8, g9, g10, g11, g12, g13, g14, g15, g16, g17] = generatedStudents as [
    number, number, number, number, number, number, number, number, number,
    number, number, number, number, number, number, number, number, number,
  ];
  pastMentorship(meera, g0, 'ONE_OFF', 'COMPLETED', 70, [5]);
  pastMentorship(meera, g1, 'ONGOING', 'COMPLETED', 120, [5, 4, 5]);
  pastMentorship(meera, g2, 'ONGOING', 'ENDED', 95, [4, 5]);
  pastMentorship(meera, g3, 'ONE_OFF', 'COMPLETED', 45, [4]);

  // Rohan is full (2 of 2); one of his mentorships has gone quiet for 60+ days (D-08).
  const rohan1 = addMentorship(addRequest({ student: g4, mentor: rohan, decision: 'Higher studies', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 40 }), 'ACTIVE', { lastActivityDaysAgo: 6 });
  addSession(rohan1, { scheduled: ago(20), proposedBy: rohan, status: 'COMPLETED', createdAt: ago(25), confirmedAt: ago(24), agenda: 'Entrance exam plan' });
  addSession(rohan1, { scheduled: ago(6), proposedBy: g4, status: 'MISSED', createdAt: ago(10), confirmedAt: ago(9), agenda: 'Mock interview' });
  addMentorship(addRequest({ student: g5, mentor: rohan, decision: 'Research', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 80 }), 'ACTIVE', { lastActivityDaysAgo: 64 });

  // Ananya is full (3 of 3), with ratings from earlier sessions.
  const an1 = addMentorship(addRequest({ student: g6, mentor: ananya, decision: 'Research', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 50 }), 'ACTIVE', { lastActivityDaysAgo: 3 });
  const an1s = addSession(an1, { scheduled: ago(30), proposedBy: ananya, status: 'COMPLETED', createdAt: ago(34), confirmedAt: ago(33), agenda: 'Reading papers efficiently' });
  addFeedback(an1s, g6, 5, 'Very specific advice on how to approach professors.');
  const an1s2 = addSession(an1, { scheduled: ago(12), proposedBy: g6, status: 'COMPLETED', createdAt: ago(16), confirmedAt: ago(15), agenda: 'Research statement draft' });
  addFeedback(an1s2, g6, 4);
  const an2 = addMentorship(addRequest({ student: g7, mentor: ananya, decision: 'Research', mode: 'ONE_OFF', status: 'ACCEPTED', createdDaysAgo: 9 }), 'ACTIVE', { lastActivityDaysAgo: 2 });
  addSession(an2, { scheduled: at(5, 18), proposedBy: g7, status: 'PROPOSED', createdAt: ago(2), agenda: 'Is a research internship worth it?' });
  const an3 = addMentorship(addRequest({ student: g8, mentor: ananya, decision: 'Higher studies', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 30 }), 'ACTIVE', { lastActivityDaysAgo: 4 });
  const an3s = addSession(an3, { scheduled: ago(15), proposedBy: ananya, status: 'COMPLETED', createdAt: ago(19), confirmedAt: ago(18), agenda: 'PhD or industry research?' });
  addFeedback(an3s, g8, 5);

  // Vikram: 2 of 4 places used (Aarav's one-off plus one ongoing mentee).
  const vk = addMentorship(addRequest({ student: g9, mentor: vikram, decision: 'Job', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 35 }), 'ACTIVE', { lastActivityDaysAgo: 5 });
  const vks = addSession(vk, { scheduled: ago(14), proposedBy: vikram, status: 'COMPLETED', createdAt: ago(18), confirmedAt: ago(17), agenda: 'System design basics' });
  addFeedback(vks, g9, 4);
  addFeedback(vks, vikram, 4);
  addSession(vk, { scheduled: ago(3), proposedBy: g9, status: 'CANCELLED', createdAt: ago(8), confirmedAt: ago(7), agenda: 'Resume review' });

  // Imran: 1 of 2. Sana: 1 of 2 with a paused mentorship and only 2 ratings (average hidden).
  addMentorship(addRequest({ student: g10, mentor: imran, decision: 'Higher studies', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 15 }), 'ACTIVE', { lastActivityDaysAgo: 2 });
  const sn = addMentorship(addRequest({ student: g11, mentor: sana, decision: 'Higher studies', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 60 }), 'PAUSED', { lastActivityDaysAgo: 12 });
  const sns = addSession(sn, { scheduled: ago(40), proposedBy: sana, status: 'COMPLETED', createdAt: ago(44), confirmedAt: ago(43), agenda: 'University shortlist' });
  addFeedback(sns, g11, 5);
  const sns2 = addSession(sn, { scheduled: ago(25), proposedBy: g11, status: 'COMPLETED', createdAt: ago(29), confirmedAt: ago(28), agenda: 'Funding' });
  addFeedback(sns2, g11, 4);

  // Kunal's mentorship is suspended while an admin reviews a report.
  const kn = addMentorship(addRequest({ student: isha, mentor: kunal, decision: 'Job', mode: 'ONGOING', status: 'ACCEPTED', createdDaysAgo: 25 }), 'SUSPENDED', { lastActivityDaysAgo: 3 });
  addSession(kn, { scheduled: at(3, 18), proposedBy: kunal, status: 'PROPOSED', createdAt: ago(4), agenda: 'Fintech interview rounds' });

  // A generated mentor with finished mentorships, for the feedback chart.
  const [gm0, gm1, gm2, gm3, gm4, gm5] = generatedMentors as [number, number, number, number, number, number];
  pastMentorship(gm0, g12, 'ONE_OFF', 'COMPLETED', 55, [3]);
  pastMentorship(gm1, g13, 'ONGOING', 'COMPLETED', 100, [5, 4, 2]);
  pastMentorship(gm2, g14, 'ONE_OFF', 'COMPLETED', 33, [1], false);

  // Other request outcomes so every status appears.
  addRequest({ student: g15, mentor: kavya, decision: 'Job', mode: 'ONE_OFF', status: 'PENDING', createdDaysAgo: 4 });
  addRequest({ student: g16, mentor: sana, decision: 'Higher studies', mode: 'ONGOING', status: 'PENDING', createdDaysAgo: 6.5 });
  addRequest({ student: g17, mentor: gm3, decision: 'Job', mode: 'ONE_OFF', status: 'PENDING', createdDaysAgo: 0.5 });
  addRequest({ student: g12, mentor: gm4, decision: 'Job', mode: 'ONGOING', status: 'DECLINED', createdDaysAgo: 18, decline: { reason: 'NO_TIME' } });
  addRequest({ student: g13, mentor: sneha, decision: 'Research', mode: 'ONGOING', status: 'DECLINED', createdDaysAgo: 24, decline: { reason: 'NO_TIME', note: 'Taking a break this term.' } });
  addRequest({ student: g14, mentor: arjun, decision: 'Startup', mode: 'ONE_OFF', status: 'DECLINED', createdDaysAgo: 11, decline: { reason: 'NOT_A_FIT' } });
  addRequest({ student: g15, mentor: priya, decision: 'Job', mode: 'ONGOING', status: 'EXPIRED', createdDaysAgo: 15 });
  addRequest({ student: g16, mentor: gm5, decision: 'Higher studies', mode: 'ONE_OFF', status: 'EXPIRED', createdDaysAgo: 22 });
  addRequest({ student: g17, mentor: nikhil, decision: 'Research', mode: 'ONE_OFF', status: 'EXPIRED', createdDaysAgo: 19 });
  addRequest({ student: g5, mentor: kavya, decision: 'Job', mode: 'ONE_OFF', status: 'WITHDRAWN', createdDaysAgo: 13, decidedAfterDays: 1 });
  addRequest({ student: yash, mentor: priya, decision: 'Job', mode: 'ONE_OFF', status: 'CANCELLED', createdDaysAgo: 12, decidedAfterDays: 3 });
  addRequest({ student: om, mentor: vikram, decision: 'Job', mode: 'ONGOING', status: 'DECLINED', createdDaysAgo: 8, decidedAfterDays: 0.4, decline: { reason: 'NOT_A_FIT' } });

  // Two more low ratings for gm2 (3 in all, average 2.0), so admin insights show a mentor
  // flagged on ratings. Added last so the random draws above stay the same.
  pastMentorship(gm2, g16, 'ONGOING', 'COMPLETED', 80, [2, 3], false);

  // ---- Reports (no message content attached, D-12) -------------------------
  const addReport = (reporter: number, reported: number, mentorship: number | null, reason: string, createdDaysAgo: number, resolved?: { action: 'NONE' | 'WARNING' | 'SUSPENSION'; daysAgo: number }) => {
    const id = nextId(db, 'reports');
    db.reports.push({
      id, reporter_id: reporter, reported_user_id: reported, mentorship_id: mentorship, reason,
      status: resolved ? 'RESOLVED' : 'OPEN', admin_action: resolved?.action ?? null,
      created_at: ago(createdDaysAgo), resolved_at: resolved ? ago(resolved.daysAgo) : null, resolved_by: resolved ? adminId : null,
    });
    audit(reporter, 'REPORT', id, 'CREATE', null, 'OPEN', ago(createdDaysAgo));
    if (resolved) audit(adminId, 'REPORT', id, 'RESOLVE', 'OPEN', 'RESOLVED', ago(resolved.daysAgo), resolved.action);
  };
  addReport(isha, kunal, kn.id, 'Kept pushing me to pay for a private course outside the platform and asked for my phone number twice after I said no.', 2);
  addReport(vikram, om, null, 'Sent repeated messages asking me to refer him for a job after I declined his request.', 1);
  addReport(gm1, yash, null, 'Used abusive language after I declined a request.', 12, { action: 'SUSPENSION', daysAgo: 9 });
  addReport(g12, gm4, null, 'Declined my request without reading it.', 16, { action: 'NONE', daysAgo: 14 });

  // ---- Notifications ---------------------------------------------------------
  notify(aarav, 'ACCOUNT_VERIFIED', 'Your account is verified', 'You can now send mentoring requests.', '/mentors', ago(39));
  notify(aarav, 'REQUEST_ACCEPTED', 'Meera Iyer accepted your request', 'Your mentorship has started. Say hello in the thread.', `/mentorships/${m1.id}`, ago(18));
  notify(aarav, 'REQUEST_DECLINED', 'Arjun Menon declined your request', 'Arjun suggested Vikram Rao instead.', '/student/requests', ago(14));
  notify(aarav, 'REQUEST_ACCEPTED', 'Vikram Rao accepted your request', 'One-off call: propose a time in the mentorship.', `/mentorships/${m2.id}`, ago(11));
  notify(aarav, 'FEEDBACK_OPEN', 'How useful was your session with Meera?', `Feedback closes in ${db.settings.feedback_window_days - 10} days.`, `/mentorships/${m1.id}`, ago(10), false);
  notify(aarav, 'SESSION_DECLINED', 'Vikram declined your proposed session', 'Propose a different time for your one-off call.', `/mentorships/${m2.id}`, ago(8), false);
  notify(meera, 'REQUEST_RECEIVED', 'New request from Ishaan Gupta', 'Startup · One-off call', '/mentor/requests', ago(5), false);
  notify(meera, 'REQUEST_REMINDER', 'Reminder: Ishaan is waiting for a reply', 'The request expires in 2 days.', '/mentor/requests', ago(2), false);
  notify(meera, 'REQUEST_RECEIVED', 'New request from Tanvi Rao', 'Higher studies · Ongoing mentorship', '/mentor/requests', ago(2), false);
  notify(meera, 'SESSION_PROPOSED', `${firstName(aarav)} proposed a session`, 'Confirm it so it counts as booked.', `/mentorships/${m1.id}`, ago(1), false);

  // ---- Sign-ins (D-16) ----------------------------------------------------------
  // The last 45 days, never before someone signed up, so the admin's activity chart has history. Some students sign
  // in most days, some now and then, and some not lately; signing up counted as a sign-in. Suspended accounts can't.
  const signIns: { user_id: number; signed_in_at: string }[] = [];
  const since = ago(45);
  for (const user of db.users) {
    if (user.account_status !== 'ACTIVE') continue;
    if (user.created_at >= since) signIns.push({ user_id: user.id, signed_in_at: user.created_at });
    const habit = user.role === 'STUDENT' ? pick([0, 0.05, 0.12, 0.25, 0.45]) : pick([0.1, 0.2, 0.4]);
    for (let day = 44; day >= 0; day--) {
      if (rand() >= habit) continue;
      const signedInAt = ago(day, rand() * 12);
      if (signedInAt > user.created_at) signIns.push({ user_id: user.id, signed_in_at: signedInAt });
    }
  }
  signIns.sort((a, b) => a.signed_in_at.localeCompare(b.signed_in_at));
  for (const row of signIns) db.sign_ins.push({ id: nextId(db, 'sign_ins'), ...row });

  // ---- Progress Index edge cases (progressCases.ts) --------------------------------
  // Last, so the ids and random draws of everyone above stay the same.
  const caseMentors = CASE_MENTORS.map((mentor) =>
    addMentor({
      ...mentor, createdDaysAgo: 190, capacity: db.settings.max_capacity, accepting: false, hidden: true,
      experience: 'Happy to help with planning the next step after the BS. My places are taken for now.',
    }),
  );
  const addCaseSession = (ms: MentorshipRow, spec: CaseSession) => {
    const { week, outcome, by, rating, given } = spec;
    const booked = outcome === 'BOOKED';
    const scheduled = booked ? at(3, 18) : ago(week * 7);
    const row = addSession(ms, {
      scheduled, proposedBy: by === 'student' ? ms.student_id : ms.mentor_id,
      status: outcome === 'HELD' ? 'COMPLETED' : outcome === 'CANCELLED' ? 'CANCELLED' : booked || outcome === 'UNMARKED' ? 'SCHEDULED' : 'MISSED',
      createdAt: booked ? ago(2) : plusDays(scheduled, -4), confirmedAt: booked ? ago(1) : plusDays(scheduled, -3),
      agenda: 'Progress and next steps',
      missedBy: outcome === 'UNASKED' ? null : outcome === 'MENTOR' || outcome === 'BOTH' ? outcome : 'STUDENT',
    });
    // Rated as it ends, so the rating falls in the session's own week.
    if (given !== undefined) addFeedback(row, ms.student_id, given, '', row.completed_at ?? undefined);
    if (rating !== undefined) addFeedback(row, ms.mentor_id, rating, '', row.completed_at ?? undefined);
  };
  PROGRESS_CASES.forEach((entry, n) => {
    const days = (week: number) => (week === 0 ? 3 : week * 7); // "This week" is three days ago.
    const student = addStudent({
      name: entry.name, email: `24f20009${String(n + 1).padStart(2, '0')}@ds.study.iitm.ac.in`, graduation: '2027', tags: ['Job', 'Analytics', 'SQL'],
      createdDaysAgo: days(Math.max(...entry.mentorships.map((m) => m.start))) + 10,
    });
    const seen = new Set<number>(); // Weeks they did something in, when they also signed in.
    for (const { mentor, status, start, end, sessions, messages } of entry.mentorships) {
      const request = addRequest({
        student, mentor: caseMentors[mentor]!, decision: 'Job', mode: 'ONGOING', status: 'ACCEPTED',
        createdDaysAgo: days(start) + 2, decidedAfterDays: 2,
      });
      const busy = [...sessions.filter((s) => s.outcome !== 'BOOKED').map((s) => s.week), ...messages.flatMap((count, i) => (count ? [start - i] : []))];
      const ms = addMentorship(request, status, { endedDaysAgo: end && end * 7, lastActivityDaysAgo: busy.length ? Math.min(...busy) * 7 : 1 });
      for (const spec of sessions) addCaseSession(ms, spec);
      messages.forEach((count, i) => {
        for (let sent = 0; sent < count; sent += 1) {
          addMessage(ms, student, sent ? 'One more question about that plan.' : "Here's how this week went.", plusDays(ago((start - i) * 7), sent / 1440));
        }
      });
      for (const week of busy) seen.add(week);
    }
    for (const week of seen) {
      if (week * 7 <= 45) db.sign_ins.push({ id: nextId(db, 'sign_ins'), user_id: student, signed_in_at: ago(week * 7) });
    }
  });

  return db;
}
