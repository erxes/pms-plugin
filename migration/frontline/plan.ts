/**
 * What transform.ts writes and load.ts reads: out/<workspace>/frontline-plan.json. Every record
 * keeps its 3.x id as `key`, which the state file maps to the 4.0 id; a reference to another
 * record is that record's key. Inputs are already in the shape the frontline procedure takes.
 */
import { z } from 'zod';

const Key = z.string().min(1);
const Input = z.record(z.string(), z.unknown());

export const FALLBACK_CHANNEL = 'fallback';

export const Plan = z.object({
  workspace: z.string(),
  snapshot: z.string(),
  createdAt: z.string(),
  /** 3.x user id → email, matched to a 4.0 member by load.ts. */
  users: z.record(z.string(), z.string()),
  channels: z.array(
    z.object({
      key: Key,
      name: z.string(),
      description: z.string().optional(),
      members: z.array(z.object({ userKey: Key, role: z.enum(['admin', 'member']) })),
    }),
  ),
  tags: z.array(
    z.object({
      key: Key,
      type: z.enum(['conversation', 'form', 'ticket']),
      name: z.string(),
      colorCode: z.string().optional(),
    }),
  ),
  templates: z.array(
    z.object({ key: Key, channelKey: Key, name: z.string(), content: z.string() }),
  ),
  topics: z.array(z.object({ key: Key, input: Input })),
  categories: z.array(
    z.object({ key: Key, topicKey: Key, parentKey: Key.optional(), input: Input }),
  ),
  articles: z.array(z.object({ key: Key, categoryKey: Key, input: Input })),
  forms: z.array(
    z.object({
      key: Key,
      channelKey: Key,
      input: Input,
      archived: z.boolean(),
      fields: z.array(
        z.object({
          key: Key,
          label: z.string(),
          input: Input,
          logicAction: z.enum(['show', 'hide']).optional(),
          logics: z.array(z.object({ fieldKey: Key, operator: z.string(), value: z.string() })),
        }),
      ),
    }),
  ),
  helpCenters: z.array(z.object({ key: Key, topicKey: Key, formKeys: z.array(Key), input: Input })),
  pipelines: z.array(
    z.object({
      key: Key,
      channelKey: Key,
      name: z.string(),
      statuses: z.array(
        z.object({ key: Key, name: z.string(), type: z.int(), color: z.string().optional() }),
      ),
    }),
  ),
  tickets: z.array(
    z.object({
      key: Key,
      pipelineKey: Key,
      statusKey: Key.optional(),
      input: Input,
      subscriberKeys: z.array(Key),
      /** An email or a phone, matched to a core customer. */
      customer: z.string().optional(),
      archived: z.boolean(),
    }),
  ),
  submissions: z.array(
    z.object({
      key: Key,
      formKey: Key,
      customer: z.string().optional(),
      submittedAt: z.string(),
      answers: z.array(z.object({ fieldKey: Key, text: z.string() })),
    }),
  ),
  /** Connected accounts that need their owner's sign-in again: kind and name only. */
  reconnect: z.array(z.object({ kind: z.string(), name: z.string() })),
  /** What was left out, by reason, as counts. */
  skipped: z.record(z.string(), z.int()),
});

export type Plan = z.infer<typeof Plan>;
