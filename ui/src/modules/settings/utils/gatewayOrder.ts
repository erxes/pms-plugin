import type { PaymentGateway } from '@/settings/types/settings.ts';

/**
 * The property's gateways in its order. Ticking adds one at the end and unticking takes it out;
 * only moving changes the order of the others.
 */
export const toggledGateway = (ids: string[], id: string, on: boolean) => {
  const rest = ids.filter((one) => one !== id);

  return on ? [...rest, id] : rest;
};

/** Checking another account of the same provider replaces the previous one. */
export const toggledNoReceiptGateway = (
  ids: string[],
  gateway: PaymentGateway,
  on: boolean,
  gateways: PaymentGateway[],
) => {
  const rest = ids.filter(
    (id) => !gateways.some((other) => other.id === id && other.key === gateway.key),
  );

  return on ? [...rest, gateway.id] : rest;
};

/** `id` one place earlier (-1) or later (1); at either end it stays. */
export const movedGateway = (ids: string[], id: string, by: -1 | 1) => {
  const at = ids.indexOf(id);
  const to = at + by;

  if (at === -1 || to < 0 || to >= ids.length) return ids;

  const next = ids.filter((one) => one !== id);

  next.splice(to, 0, id);

  return next;
};
