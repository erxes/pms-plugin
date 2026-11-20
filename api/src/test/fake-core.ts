import { randomUUID } from 'node:crypto';
import type { Customer, Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { fakeEbarimt, fakePayments } from './fake-payments.ts';
import { teamFor } from './fake-team.ts';

interface OrgData {
  down: boolean;
  /** What core answers the next customer or product call with, once. */
  refusal: ORPCError<string, unknown> | null;
  customers: Map<string, Customer>;
  merged: Map<string, string>;
  products: Map<string, Product>;
}

const orgs = new Map<string, OrgData>();

const dataOf = (org: string) => {
  const known = orgs.get(org);

  if (known) return known;

  const data: OrgData = {
    down: false,
    refusal: null,
    customers: new Map(),
    merged: new Map(),
    products: new Map(),
  };

  orgs.set(org, data);

  return data;
};

const now = () => new Date().toISOString();
const later = () => new Date(Date.now() + 1000).toISOString();

const blankCustomer = (fields: Partial<Customer>): Customer => ({
  id: randomUUID(),
  firstName: null,
  middleName: null,
  lastName: null,
  avatarUrl: null,
  primaryEmail: null,
  emails: [],
  primaryPhone: null,
  phones: [],
  sex: null,
  birthDate: null,
  position: null,
  department: null,
  code: null,
  description: null,
  ownerId: null,
  state: 'customer',
  leadStageId: null,
  leadStageChangedAt: null,
  disqualifyReason: null,
  source: 'manual',
  sourceDetails: {},
  convertedAt: null,
  lastActivityAt: now(),
  tagIds: [],
  customFields: {},
  createdAt: now(),
  updatedAt: now(),
  ...fields,
});

const assertUp = (data: OrgData) => {
  if (data.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

  const { refusal } = data;

  if (refusal) {
    data.refusal = null;

    throw refusal;
  }
};

const missing = () => new ORPCError('NOT_FOUND', { status: 404 });

const changed = <Row extends { updatedAt: string }>(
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

interface Person {
  primaryPhone?: string | null;
  primaryEmail?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}

const customers = (data: OrgData) => ({
  get: async ({ id }: { id: string }) => {
    assertUp(data);

    const customer = data.customers.get(data.merged.get(id) ?? id);

    if (!customer) throw missing();

    return customer;
  },
  findOrCreate: async (input: Person) => {
    assertUp(data);

    const found = [...data.customers.values()].find(
      (customer) =>
        (input.primaryPhone && customer.primaryPhone === input.primaryPhone) ||
        (input.primaryEmail && customer.primaryEmail === input.primaryEmail),
    );

    if (found) return { customer: found, created: false };

    const customer = blankCustomer({
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      primaryPhone: input.primaryPhone ?? null,
      primaryEmail: input.primaryEmail ?? null,
      source: 'plugin',
    });

    data.customers.set(customer.id, customer);

    return { customer, created: true };
  },
  create: async (input: Person) => {
    assertUp(data);

    const customer = blankCustomer({
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      source: 'plugin',
    });

    data.customers.set(customer.id, customer);

    return customer;
  },
  update: async ({ id, ...input }: Partial<Customer> & { id: string }) => {
    assertUp(data);

    return changed(data.customers, id, input);
  },
});

type ProductFields = Partial<Omit<Product, 'id' | 'createdAt' | 'updatedAt'>>;

const products = (data: OrgData) => ({
  get: async ({ id }: { id: string }) => {
    assertUp(data);

    const product = data.products.get(id);

    if (!product) throw missing();

    return product;
  },
  create: async (input: ProductFields & { name: string }) => {
    assertUp(data);

    const product: Product = {
      id: randomUUID(),
      kind: 'goods',
      status: 'active',
      code: null,
      barcode: null,
      categoryId: null,
      description: null,
      parentId: null,
      variantOptions: {},
      tagIds: [],
      unit: 'pcs',
      price: 0,
      currency: 'MNT',
      imageIds: [],
      weightGrams: null,
      lengthMm: null,
      widthMm: null,
      heightMm: null,
      plugins: ['pms'],
      customFields: {},
      archivedAt: null,
      ...input,
      createdAt: now(),
      updatedAt: now(),
    };

    data.products.set(product.id, product);

    return product;
  },
  update: async ({ id, ...input }: ProductFields & { id: string }) => {
    assertUp(data);

    return changed(data.products, id, input);
  },
  archive: async ({ id }: { id: string }) => {
    assertUp(data);

    const product = data.products.get(id);

    if (!product) throw missing();

    const archived = { ...product, archivedAt: now(), updatedAt: now() };

    data.products.set(id, archived);

    return archived;
  },
  use: async ({ ids, used }: { ids: string[]; used: boolean }) => {
    for (const id of ids) {
      const product = data.products.get(id);

      if (product) {
        const others = product.plugins.filter((plugin) => plugin !== 'pms');

        data.products.set(id, { ...product, plugins: used ? [...others, 'pms'] : others });
      }
    }

    return { data: [] };
  },
});

const plans = new Map<string, 'full' | 'warning' | 'read_only' | 'off'>();

/** What core says the organisation's plan lets the plugin do (`full` unless set). */
export const setPlanAccess = (org: string, access: 'full' | 'warning' | 'read_only' | 'off') => {
  plans.set(org, access);
};

export const fakeCore = {
  forOrg: (org: string) => {
    const data = dataOf(org);

    return {
      customers: customers(data),
      products: products(data),
      payments: fakePayments(org),
      ebarimt: fakeEbarimt(org),
      saas: {
        pluginPlan: async () => ({
          saas: true,
          tier: 'pro' as const,
          status: 'active' as const,
          access: plans.get(org) ?? ('full' as const),
          readOnlyUntil: null,
        }),
      },
      ...teamFor(org),
    };
  },
  registerManifest: async () => ({ ok: true as const }),
};

export const addCustomer = (org: string, fields: Partial<Customer>) => {
  const customer = blankCustomer(fields);

  dataOf(org).customers.set(customer.id, customer);

  return customer;
};

export const coreCustomer = (org: string, id: string) => dataOf(org).customers.get(id);

export const coreCustomers = (org: string) => [...dataOf(org).customers.values()];

export const editCustomer = (org: string, id: string, fields: Partial<Customer>) =>
  changed(dataOf(org).customers, id, fields);

export const mergeInCore = (org: string, keepId: string, mergedIds: string[]) => {
  const data = dataOf(org);

  for (const id of mergedIds) {
    data.customers.delete(id);
    data.merged.set(id, keepId);
  }
};

export const addProduct = (org: string, fields: ProductFields & { name: string }) =>
  products(dataOf(org)).create({ plugins: [], ...fields });

export const coreProduct = (org: string, id: string) => dataOf(org).products.get(id);

export const coreProducts = (org: string) => [...dataOf(org).products.values()];

export const editProduct = (org: string, id: string, fields: ProductFields) =>
  products(dataOf(org)).update({ id, ...fields });

/** A product someone archived in erxes. */
export const archiveInCore = (org: string, id: string) => products(dataOf(org)).archive({ id });

/** A customer or product someone deleted in erxes. */
export const deleteInCore = (org: string, id: string) => {
  const data = dataOf(org);

  data.customers.delete(id);
  data.products.delete(id);
};

export const setCoreDown = (org: string, down: boolean) => {
  dataOf(org).down = down;
};

/** Core refuses the organisation's next customer or product call with `refusal` (a 4xx). */
export const refuseNextInCore = (org: string, refusal: ORPCError<string, unknown>) => {
  dataOf(org).refusal = refusal;
};
