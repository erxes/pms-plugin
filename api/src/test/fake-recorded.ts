import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { ebarimtConfigsOf } from './fake-ebarimt-configs.ts';
import { dataOf, type FakeInvoice, issueReceipt, refusalOf, shown } from './fake-payments.ts';

// Core's payments recorded as taken outside a gateway, in memory for fake-core.ts.

const lost = new Map<string, number>();

/**
 * Core records the organisation's next `calls` payments but its answers never arrive, as when the
 * connection drops on the way back.
 */
export const loseAnswers = (org: string, calls: number) => {
  lost.set(org, calls);
};

export const loseAnswer = (org: string) => {
  const left = lost.get(org) ?? 0;

  if (left < 1) return;

  lost.set(org, left - 1);

  throw new Error('timeout');
};

/** The config core issues on, the one named or else the default, if it is on. */
const issuingConfig = (org: string, ebarimtId: string | undefined) => {
  const configs = ebarimtConfigsOf(org);

  const config =
    configs.find((each) => each.id === ebarimtId) ?? configs.find((each) => each.isDefault);

  return config?.status === 'active' ? config : null;
};

/**
 * Core records money taken as a paid invoice and issues its eBarimt receipt. With no config on,
 * it records the money and issues nothing, without a word.
 */
export const fakeRecordPayment =
  (org: string) =>
  async (input: {
    amount: number;
    method: string;
    split?: { method: string; amount: number }[];
    referenceType: string;
    referenceId: string;
    dedupeKey?: string;
    metadata?: Record<string, unknown>;
    ebarimtId?: string;
  }) => {
    const data = dataOf(org);
    const refusal = refusalOf(org);

    if (refusal) {
      throw new ORPCError('EBARIMT_REFUSED', { status: 400, message: refusal, defined: true });
    }

    await new Promise((resolve) => setTimeout(resolve, 20));

    // Core stores one payment per dedupe key and answers every later call with it.
    const known = input.dedupeKey ? data.keyed.get(input.dedupeKey) : undefined;

    if (known) return shown(known);

    const invoice: FakeInvoice = {
      id: randomUUID(),
      amount: input.amount,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      taxBuyer: null,
      taxReceipt: true,
      paid: true,
      expiresInMinutes: null,
      gatewayId: null,
      ebarimtId: input.ebarimtId ?? null,
      qrText: null,
      method: input.method,
      methodSplit: input.split ?? null,
      metadata: input.metadata ?? {},
    };

    data.invoices.set(invoice.id, invoice);

    if (input.dedupeKey) data.keyed.set(input.dedupeKey, invoice);

    if (issuingConfig(org, input.ebarimtId)) issueReceipt(org, invoice.id);
    loseAnswer(org);

    return shown(invoice);
  };
