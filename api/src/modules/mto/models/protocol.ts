import { z } from 'zod';
import { MTO_STATUSES } from '#/db/schema/mto.ts';

/**
 * MTO's network protocol, v1 (`docs/network.md` in the MTO plugin, its
 * `api/src/modules/ingest/protocol.ts`). A copy: MTO, PMS and TMS change it together.
 */
const Member = z.object({
  source: z.enum(['pms', 'tms']),
  sourceOrgId: z.string().trim().min(1).max(100),
  name: z.string().trim().max(200).default(''),
});

export const ConnectBody = z.object({ member: Member });

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const Country = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/)
    .default(''),
  name: z.string().trim().min(1).max(100),
  count: z.number().int().min(0).max(10_000_000),
});

const MonthCounts = z.object({
  month: z.string().regex(MONTH),
  countries: z.array(Country).max(300),
});

export type MonthCounts = z.infer<typeof MonthCounts>;

export const Stats = z
  .object({
    sentAt: z.iso.datetime({ offset: true }),
    months: z.array(MonthCounts).max(60),
  })
  .refine(({ months }) => new Set(months.map(({ month }) => month)).size === months.length, {
    message: 'Each month appears once',
    path: ['months'],
  });

export type Stats = z.infer<typeof Stats>;

const NetworkInfo = z.object({ name: z.string(), memberName: z.string() });

const Status = z.enum(MTO_STATUSES);

export const ConnectAnswer = z.object({ network: NetworkInfo, status: Status });

export const StatsAnswer = z.object({ status: Status, rows: z.number() });

export const StatusAnswer = z.object({
  network: NetworkInfo,
  status: Status,
  lastSentAt: z.string().nullable(),
  /** The organisation MTO made the code for on erxes.io; null or absent for one staff made. */
  expectedOrgId: z.string().nullable().optional(),
});

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The website's registration form for the member, opened in a frame: https, or http on this machine. */
const FormUrl = z
  .url({ protocol: /^https?$/ })
  .max(4000)
  .refine((url) => {
    const { protocol, hostname } = new URL(url);

    return protocol === 'https:' || LOOPBACK.has(hostname);
  }, 'The form address must use https');

export const FormSessionAnswer = z.object({
  url: FormUrl,
  /** Seconds the session in `url` stays valid: two hours. */
  expiresIn: z.number().int().positive(),
});

/** The pages MTO opens in a frame: the registration form, and those only an active member sees. */
export const MTO_PAGES = [
  'registration',
  'guides',
  'teachers',
  'drivers',
  'chefs',
  'jobs',
  'news',
] as const;

export const FormSessionBody = z.object({ page: z.enum(MTO_PAGES) });

export const MembershipAnswer = z.object({
  active: z.boolean(),
  /** MTO's staff status of the company's registration (`active`, `pending`, `expired`); null with none. */
  status: z.string().max(100).nullable(),
  validUntil: z.string().max(100).nullable(),
});
