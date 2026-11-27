import { fail } from '#/lib/errors.ts';

/** A price shown before checkout may have expired or its rule may have changed. */
export const confirmDue = (due: number, expected: number | undefined) => {
  if (expected !== undefined && due !== expected) {
    throw fail('PRICE_CHANGED', 'The total changed. Review the new amount and confirm it again.', {
      due,
    });
  }
};
