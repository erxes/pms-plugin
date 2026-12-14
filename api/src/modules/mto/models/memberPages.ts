import { z } from 'zod';

export const LANGUAGES = ['mn', 'en'] as const;

export type Language = (typeof LANGUAGES)[number];

const Value = z.union([z.string(), z.boolean()]);

const Condition = z.object({
  key: z.string(),
  value: Value,
  also: z.object({ key: z.string(), value: Value }).optional(),
});

const Field = z.object({
  key: z.string(),
  kind: z.string(),
  label: z.string(),
  required: z.boolean(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).nullish(),
  radio: z.boolean().optional(),
  acknowledgment: z.boolean().nullish(),
  location: z.string().optional(),
  locationPrefix: z.string().optional(),
  legacyKey: z.string().optional(),
  showWhen: Condition.optional(),
  hideWhen: Condition.optional(),
  otherOf: z.string().optional(),
});

const Form = z.object({
  tabs: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      groups: z.array(
        z.object({
          key: z.string(),
          title: z.string(),
          repeat: z.boolean(),
          fields: z.array(Field),
        }),
      ),
    }),
  ),
});

const Answers = z.record(z.string(), z.json());

const Payment = z.object({
  kind: z.enum(['joining', 'renewal']),
  expiresAt: z.string(),
  paymentUrl: z.url({ protocol: /^https?$/ }).nullable(),
  qrImage: z.string().startsWith('data:image/png;base64,').nullable(),
});

const Review = z.object({
  status: z.enum([
    'admin_pending',
    'ceo_pending',
    'payment_pending',
    'active',
    'expired',
    'materials_ended',
    'suspended',
    'rejected',
  ]),
  paymentStatus: z.enum(['unpaid', 'manual_verified', 'paid']),
  joiningFee: z.number().nullable(),
  renewalFee: z.number().nullable(),
  membershipValidUntil: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  renewalForm: z.enum(['due', 'sent']).nullable(),
  payment: Payment.nullable(),
});

export const RegistrationPage = z.object({
  registration: z.object({
    id: z.string(),
    membershipTypeId: z.string(),
    companyName: z.string().nullable(),
    status: z.enum(['draft', 'submitted']),
    createdAt: z.string(),
    answers: Answers.nullable(),
    branchIds: z.array(z.string()),
    renewalAnswers: Answers.nullable(),
    renewalSubmittedAt: z.string().nullable(),
    fileNames: z.record(z.string(), z.string()),
  }),
  review: Review.nullable(),
  form: Form.nullable(),
  renewalForm: Form.nullable(),
  branches: z.array(z.object({ id: z.string(), name: z.string() })),
  locations: z.object({
    capital: z.string(),
    aimags: z.array(z.string()),
    districts: z.record(z.string(), z.array(z.string())),
  }),
  fee: z.object({ joining: z.number(), annual: z.number(), oneTime: z.boolean() }).nullable(),
  bank: z.object({
    bank: z.string(),
    accountNumber: z.string(),
    iban: z.string(),
    accountName: z.string(),
  }),
});

export const SentRegistration = z.object({
  answers: Answers.refine((answers) => Object.keys(answers).length <= 250, {
    message: 'At most 250 answers',
  }),
  branchIds: z
    .array(z.string().trim().min(1).max(200))
    .max(3)
    .refine((ids) => new Set(ids).size === ids.length, 'Choose distinct branches')
    .optional(),
});

export type SentRegistration = z.infer<typeof SentRegistration>;

export const SentAnswer = z.object({
  registration: z.object({ id: z.string(), status: z.enum(['draft', 'submitted']) }),
});

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export const FILE_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
] as const;

export const UploadAnswer = z.object({ key: z.string(), name: z.string() });

const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'internship', 'temporary'] as const;

const JOB_STATUSES = ['draft', 'published'] as const;

const Text = z.string().trim().max(200);

const Amount = z.number().nonnegative().nullable();

const Lines = z.array(z.string().trim().min(1).max(2000)).max(100);

const JobFields = z.object({
  title: z.string().trim().min(1).max(200),
  status: z.enum(JOB_STATUSES),
  companyName: Text,
  location: Text,
  employmentType: z.enum(EMPLOYMENT_TYPES),
  salaryMin: Amount,
  salaryMax: Amount,
  salaryCurrency: z.string().trim().toUpperCase().max(12),
  salaryNegotiable: z.boolean(),
  deadline: z.iso.date().nullable(),
  summary: z.string().trim().max(2000),
  description: z.string().trim().max(20_000),
  responsibilities: Lines,
  requirements: Lines,
  benefits: Lines,
  contactEmail: z.union([z.literal(''), z.email().max(254)]),
  contactPhone: z.string().trim().max(50),
});

const salaryInOrder = ({ salaryMin, salaryMax }: Partial<z.infer<typeof JobFields>>) =>
  salaryMin === null || salaryMin === undefined || salaryMax === null || salaryMax === undefined
    ? true
    : salaryMin <= salaryMax;

const SALARY = { message: 'Salary from must not be greater than salary to', path: ['salaryMax'] };

export const NewJob = JobFields.partial().required({ title: true }).refine(salaryInOrder, SALARY);

export type NewJob = z.infer<typeof NewJob>;

export const JobChange = JobFields.partial()
  .extend({ id: z.string().trim().min(1).max(200) })
  .refine(salaryInOrder, SALARY);

export type JobChange = Omit<z.infer<typeof JobChange>, 'id'>;

export const Job = JobFields.extend({
  id: z.string(),
  companyName: z.string(),
  location: z.string(),
  salaryCurrency: z.string(),
  deadline: z.string().nullable(),
  summary: z.string(),
  description: z.string(),
  responsibilities: z.array(z.string()),
  requirements: z.array(z.string()),
  benefits: z.array(z.string()),
  contactEmail: z.string(),
  contactPhone: z.string(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const Jobs = z.object({
  items: z.array(Job.extend({ applicationCount: z.number().int().nonnegative() })),
});

export const RemovedJob = z.object({ id: z.string() });

export const JobApplications = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      jobOfferId: z.string(),
      name: z.string(),
      email: z.string(),
      phone: z.string(),
      message: z.string(),
      createdAt: z.string(),
      files: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          url: z.url({ protocol: /^https?$/ }).nullable(),
        }),
      ),
    }),
  ),
});
