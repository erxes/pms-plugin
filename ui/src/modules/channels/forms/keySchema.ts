import { z } from 'zod';
import { ENVIRONMENTS } from '@/channels/constants/channelOptions.ts';

type Translate = (key: string, defaultValue: string) => string;

/** The Channex key form: which Channex the key is for, and the key, which is never shown again. */
export const keySchema = (t: Translate) =>
  z.object({
    environment: z.enum(ENVIRONMENTS),
    key: z
      .string()
      .trim()
      .min(8, t('channex-key-short', 'Paste the whole key'))
      .max(2000, t('too-long', 'Too long')),
  });

export type KeyValues = z.infer<ReturnType<typeof keySchema>>;
