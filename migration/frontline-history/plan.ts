/** The plan transform.ts writes and load.ts reads: refs are 3.x ids. */
import { z } from 'zod';

const File = z.object({ url: z.string(), name: z.string(), type: z.string().optional() });

export const Message = z.object({
  /** The 3.x message _id, which 4.0 keeps. */
  id: z.string(),
  from: z.enum(['customer', 'team']),
  /** The 3.x member who wrote it; null for a bot. */
  userRef: z.string().nullable(),
  content: z.string(),
  html: z.string().optional(),
  attachments: z.array(File),
  internal: z.boolean(),
  createdAt: z.string(),
});

export type Message = z.infer<typeof Message>;

export const Conversation = z.object({
  /** The 3.x conversation _id, which 4.0 keeps. */
  ref: z.string(),
  /** The 3.x integration kind, or null when its integration was deleted. */
  kind: z.string().nullable(),
  integrationName: z.string().nullable(),
  channelRef: z.string().nullable(),
  customerRef: z.string(),
  assigneeRef: z.string().nullable(),
  status: z.enum(['new', 'open', 'resolved']),
  createdAt: z.string(),
  resolvedAt: z.string().nullable(),
  messages: z.array(Message).min(1),
});

export type Conversation = z.infer<typeof Conversation>;

export const Customer = z.object({
  ref: z.string(),
  // A plan built before names were exported has none.
  firstName: z.string().nullable().default(null),
  lastName: z.string().nullable().default(null),
  state: z.enum(['lead', 'customer']).default('lead'),
  emails: z.array(z.string()),
  phones: z.array(z.string()),
});

export type Customer = z.infer<typeof Customer>;

/** Core needs a name, email or phone to make a customer. */
export const identifiable = (customer: Customer) =>
  Boolean(
    customer.firstName || customer.lastName || customer.emails.length || customer.phones.length,
  );

export const Plan = z.object({
  workspace: z.string(),
  source: z.string(),
  builtAt: z.string(),
  channels: z.array(z.object({ ref: z.string(), name: z.string() })),
  users: z.array(z.object({ ref: z.string(), email: z.string().nullable() })),
  customers: z.array(Customer),
  conversations: z.array(Conversation),
  skipped: z.record(z.string(), z.number()),
});

export type Plan = z.infer<typeof Plan>;
