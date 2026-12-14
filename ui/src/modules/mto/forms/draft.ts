import { storedFamily } from 'erxes-ui';
import { z } from 'zod';

const SavedDraft = z.object({
  answers: z.record(z.string(), z.json()),
  branchIds: z.array(z.string()),
  step: z.number().int().min(0),
  furthest: z.number().int().min(0),
});

export type SavedDraft = z.infer<typeof SavedDraft>;

export const registrationDraftState = storedFamily({
  key: 'pms:mto-registration-draft',
  schema: SavedDraft.nullable(),
  initial: null,
});
