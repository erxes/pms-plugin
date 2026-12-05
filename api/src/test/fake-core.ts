import { randomUUID } from 'node:crypto';
import type { Customer, Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { fakeAudience } from './fake-audience.ts';
import { fakeEbarimt, fakePayments } from './fake-payments.ts';
import { fakeRecordPayment } from './fake-recorded.ts';
import { fakeRefund } from './fake-refunds.ts';
import { teamFor } from './fake-team.ts';
import { fakePortals } from './fake-portals.ts';
import { fakeVault, reportIntegration } from './fake-vault.ts';
import { assertUp, changed, dataOf, missing, now, type OrgData, whileUp } from './fake-org-data.ts';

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
  createdAt: now(),
  updatedAt: now(),
  ...fields,
});

interface Person {
  primaryPhone?: string | null;
  primaryEmail?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}

const contacts = (customer: Customer, kind: 'email' | 'phone') =>
  kind === 'email'
    ? [customer.primaryEmail, ...customer.emails]
    : [customer.primaryPhone, ...customer.phones];

const normalizePhone = (phone: string) => phone.replace(/[\s()-]/g, '');

// Core normalizes phones, keeps the primary first, and promotes the first remaining phone.
const phoneChanges = (current: Customer, input: Partial<Customer>) => {
  if (input.primaryPhone === undefined && input.phones === undefined) return {};

  const list = (input.phones ?? current.phones).map(normalizePhone);

  const primary =
    input.primaryPhone === undefined
      ? list.find((phone) => phone === current.primaryPhone)
      : input.primaryPhone && normalizePhone(input.primaryPhone);

  const others =
    input.primaryPhone === null && input.phones === undefined
      ? list.filter((phone) => phone !== current.primaryPhone)
      : list;

  const phones = [...new Set([...(primary ? [primary] : []), ...others.filter(Boolean)])];

  return { primaryPhone: phones[0] ?? null, phones };
};

const customers = (data: OrgData) => ({
  companies: async ({ id }: { id: string }) => {
    assertUp(data);

    const linkedAt = new Date().toISOString();

    return {
      data: (data.companies.get(id) ?? []).map((company) => ({
        id: company.id,
        primaryName: company.id,
        avatarUrl: null,
        website: null,
        link: {
          role: null,
          isPrimaryContact: false,
          endedAt: company.endedAt,
          createdAt: linkedAt,
        },
      })),
    };
  },
  get: async ({ id }: { id: string }) => {
    assertUp(data);

    const customer = data.customers.get(data.merged.get(id) ?? id);

    if (!customer) throw missing();

    return customer;
  },
  findOrCreate: async (input: Person) => {
    assertUp(data);

    // As core: any customer with the email or the phone, the one whose primary email it is first.
    const matching = [...data.customers.values()].filter(
      (customer) =>
        (input.primaryPhone && contacts(customer, 'phone').includes(input.primaryPhone)) ||
        (input.primaryEmail && contacts(customer, 'email').includes(input.primaryEmail)),
    );

    const found =
      matching.find((customer) => customer.primaryEmail === input.primaryEmail) ?? matching[0];

    if (found) return { customer: found, created: false };

    const customer = blankCustomer({
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      primaryPhone: input.primaryPhone ?? null,
      phones: input.primaryPhone ? [input.primaryPhone] : [],
      primaryEmail: input.primaryEmail ?? null,
      emails: input.primaryEmail ? [input.primaryEmail] : [],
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

    const current = data.customers.get(id);

    if (!current) throw missing();

    const updated = { ...input, ...phoneChanges(current, input) };
    const others = [...data.customers.values()].filter((customer) => customer.id !== id);

    for (const field of ['primaryPhone', 'primaryEmail'] as const) {
      if (updated[field] && others.some((customer) => customer[field] === updated[field])) {
        throw new ORPCError('TAKEN', { status: 409, data: { field } });
      }
    }

    return changed(data.customers, id, updated);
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
  lookup: async ({ ids }: { ids: string }) => {
    assertUp(data);

    return {
      data: ids.split(',').flatMap((id) => {
        const product = data.products.get(id);

        return product ? [product] : [];
      }),
    };
  },
  create: async (input: ProductFields & { name: string }) => {
    assertUp(data);

    const product: Product = {
      id: randomUUID(),
      kind: 'goods',
      status: 'active',
      shortName: null,
      code: null,
      barcode: null,
      barcodes: [],
      subUnits: [],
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

const files = (data: OrgData) => ({
  get: async ({ id }: { id: string }) => {
    assertUp(data);

    const downloadUrl = data.files.get(id);

    if (downloadUrl === undefined) throw missing();

    return { id, downloadUrl };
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
    const payments = fakePayments(org);

    return {
      customers: customers(data),
      products: products(data),
      productCategories: {
        list: async () => ({ data: [...data.categoryNames].map(([id, name]) => ({ id, name })) }),
      },
      files: files(data),
      ...fakeAudience(data),
      payments: {
        ...payments,
        recordPayment: fakeRecordPayment(org),
        // What a receipt's refund reads and does fails while core is down.
        getInvoice: whileUp(data, payments.getInvoice),
        invoices: whileUp(data, payments.invoices),
        refund: whileUp(data, fakeRefund(org)),
      },
      ebarimt: fakeEbarimt(org),
      portals: fakePortals(org),
      secrets: fakeVault(org),
      saas: {
        pluginPlan: async () => ({
          saas: true,
          tier: 'pro' as const,
          status: 'active' as const,
          access: plans.get(org) ?? ('full' as const),
          readOnlyUntil: null,
          bundles: [],
        }),
      },
      ...teamFor(org),
    };
  },
  registerManifest: async () => ({ ok: true as const }),
  reportIntegration,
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

/** A file someone uploaded to erxes, at a storage link that lasts minutes. */
export const addCoreFile = (org: string) => {
  const id = randomUUID();

  dataOf(org).files.set(id, `https://storage.example.com/${id}?signature=short-lived`);

  return id;
};
