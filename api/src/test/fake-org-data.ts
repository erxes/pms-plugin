import type { Customer, Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

export interface OrgData {
  down: boolean;
  /** What core answers the next customer or product call with, once. */
  refusal: ORPCError<string, unknown> | null;
  customers: Map<string, Customer>;
  merged: Map<string, string>;
  products: Map<string, Product>;
  categoryNames: Map<string, string>;
  /** Core's files: each one's storage link. */
  files: Map<string, string>;
  /** Each customer's companies, with when they left one (null while they still work there). */
  companies: Map<string, { id: string; endedAt: string | null }[]>;
  /** Each company's tags. */
  companyTags: Map<string, string[]>;
  /** Each saved customer or company view's (segment's) records. */
  segments: Map<string, string[]>;
}

const orgs = new Map<string, OrgData>();

export const dataOf = (org: string) => {
  const known = orgs.get(org);

  if (known) return known;

  const data: OrgData = {
    down: false,
    refusal: null,
    customers: new Map(),
    merged: new Map(),
    products: new Map(),
    categoryNames: new Map(),
    files: new Map(),
    companies: new Map(),
    companyTags: new Map(),
    segments: new Map(),
  };

  orgs.set(org, data);

  return data;
};

export const now = () => new Date().toISOString();
const later = () => new Date(Date.now() + 1000).toISOString();

export const assertUp = (data: OrgData) => {
  if (data.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

  const { refusal } = data;

  if (refusal) {
    data.refusal = null;

    throw refusal;
  }
};

export const missing = () => new ORPCError('NOT_FOUND', { status: 404 });

export const changed = <Row extends { updatedAt: string }>(
  rows: Map<string, Row>,
  id: string,
  input: Partial<Row>,
) => {
  const row = rows.get(id);

  if (!row) throw missing();

  const defined = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  );

  const updated = { ...row, ...defined, updatedAt: later() };

  rows.set(id, updated);

  return updated;
};

/** `call`, as core answers it: not at all while it is down. */
export const whileUp =
  <I, O>(data: OrgData, call: (input: I) => Promise<O>) =>
  async (input: I) => {
    if (data.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

    return call(input);
  };
