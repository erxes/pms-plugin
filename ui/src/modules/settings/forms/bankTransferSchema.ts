import { z } from 'zod';

type Translate = (key: string, defaultValue: string) => string;

/** The Bank transfer card's form: while it is on, the bank, account number and recipient are required. */
export const bankTransferSchema = (t: Translate) => {
  const tooLong = t('too-long', 'Too long');

  return z
    .object({
      on: z.boolean(),
      bankCode: z.string(),
      accountNumber: z
        .string()
        .trim()
        .max(30, tooLong)
        .regex(/^\d*$/, t('digits-only', 'Digits only')),
      recipient: z.string().trim().max(200, tooLong),
    })
    .superRefine((value, context) => {
      if (!value.on) return;

      for (const field of ['bankCode', 'accountNumber', 'recipient'] as const) {
        if (!value[field]) {
          context.addIssue({
            code: 'custom',
            path: [field],
            message: t('required-when-on', 'Required while bank transfer is on'),
          });
        }
      }
    });
};

export type BankTransferValues = z.infer<ReturnType<typeof bankTransferSchema>>;
