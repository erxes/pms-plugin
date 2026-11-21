import { z } from 'zod';

export const PriceSnapshot = z.object({
  ratePlanId: z.string(),
  ratePlanCode: z.string(),
  ratePlanName: z.string(),
  mealPlan: z.string(),
  nights: z.array(z.object({ date: z.string(), rateId: z.string(), price: z.int(), tax: z.int() })),
  roomTotal: z.int(),
  discount: z.int(),
  taxPercent: z.number(),
  taxIncluded: z.boolean(),
  tax: z.int(),
  total: z.int(),
  quotedAt: z.string(),
});
