import { z } from 'zod';

type Translate = (key: string, defaultValue: string) => string;

/** MTO's connection code, which is never shown again once saved. */
export const codeSchema = (t: Translate) =>
  z.object({
    code: z
      .string()
      .trim()
      .regex(/^mto1_\S+\.\S+$/, t('mto-code-whole', 'Paste the whole code MTO gave you'))
      .max(4000, t('too-long', 'Too long')),
  });

export type CodeValues = z.infer<ReturnType<typeof codeSchema>>;
