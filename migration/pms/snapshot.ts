import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { readJson } from '../lib/files.ts';

const text = z.string().nullish();
const number = z.union([z.number(), z.string()]).nullish();
const texts = z.array(z.string()).nullish();
const Row = z.object({ _id: z.string() });

/** A 3.x upload: `url` is its storage key, read through the workspace's fileUrl. */
const Upload = z.object({ url: z.string(), name: text, type: text });
const Attachment = Upload.nullish();
const Attachments = z.array(Upload).nullish();

const Product = Row.extend({
  name: z.string(),
  categoryId: z.string(),
  code: text,
  unitPrice: number,
  status: text,
  tagIds: texts,
  attachment: Attachment,
  attachmentMore: Attachments,
});

const ProductLine = z.object({
  productId: z.string(),
  name: text,
  startDate: text,
  endDate: text,
  amount: number,
  unitPrice: number,
  uom: text,
  quantity: number,
  information: z.object({ adults: number, children: number }).nullish(),
});

const Deal = Row.extend({
  stageId: z.string(),
  name: text,
  number: text,
  status: text,
  customerId: text,
  createdAt: z.string(),
  startDate: text,
  closeDate: text,
  stageChangedDate: text,
  updatedAt: text,
  description: text,
  tagIds: texts,
  productsData: z.array(ProductLine).nullish(),
});

const Invoice = Row.extend({
  status: text,
  contentType: text,
  contentTypeId: text,
  amount: number,
  paymentKinds: texts,
  invoiceNumber: text,
  createdAt: text,
});

export type Product = ReturnType<typeof readSnapshot>['products'][number];

export type ProductLine = z.infer<typeof ProductLine>;

export type Deal = ReturnType<typeof readSnapshot>['deals'][number];

export type Invoice = ReturnType<typeof readSnapshot>['invoices'][number];

export const readSnapshot = (folder: string) => {
  const rows = <T extends { _id: string }>(file: string, schema: z.ZodType<T>) =>
    readJson(join(folder, `${file}.json`), z.array(schema)).map(({ _id: id, ...fields }) => ({
      ...fields,
      id,
    }));

  // Older snapshots, and hotels without a restaurant, have no menu files.
  const optional = <T extends { _id: string }>(file: string, schema: z.ZodType<T>) =>
    existsSync(join(folder, `${file}.json`)) ? rows(file, schema) : [];

  return {
    manifest: readJson(
      join(folder, '_manifest.json'),
      z.object({
        workspace: z.string(),
        database: z.string(),
        unmatchedPaidSalesInvoices: z.number().optional(),
      }),
    ),
    branches: rows(
      'pms_branches',
      Row.extend({
        name: z.string(),
        pipelineConfig: z.object({ pipelineId: text }).nullish(),
        roomCategories: texts,
        checkintime: text,
        checkouttime: text,
      }),
    ),
    categories: rows(
      'product_categories',
      Row.extend({ code: text, name: z.string(), parentId: text }),
    ),
    products: rows('products', Product),
    stages: rows('sales_stages', Row.extend({ name: text, pipelineId: z.string() })),
    deals: rows('deals', Deal),
    conformities: rows(
      'conformities',
      Row.extend({
        mainType: z.string(),
        mainTypeId: z.string(),
        relType: z.string(),
        relTypeId: z.string(),
      }),
    ),
    activityLogs: optional(
      'activity_logs',
      Row.extend({
        contentId: z.string(),
        action: z.string(),
        content: z.unknown(),
        createdBy: text,
        createdAt: z.string(),
      }),
    ),
    dealEvents: optional(
      'deal_events',
      Row.extend({
        targetId: z.string(),
        activityType: z.enum(['deal.stage_moved', 'deal.field_changed']),
        changes: z
          .object({
            prev: z.object({ stageId: text, status: text }).nullish(),
            current: z.object({ stageId: text, status: text }).nullish(),
          })
          .nullish(),
        metadata: z.object({ fromStage: text, toStage: text, fieldLabel: text }).nullish(),
        actor: z
          .object({ _id: text })
          .transform(({ _id: id }) => ({ id }))
          .nullish(),
        createdAt: z.string(),
      }),
    ),
    users: optional(
      'users',
      Row.extend({
        email: text,
        username: text,
        details: z.object({ fullName: text }).nullish(),
      }),
    ),
    customers: rows(
      'customers',
      Row.extend({
        firstName: text,
        lastName: text,
        primaryEmail: text,
        emails: z
          .array(
            z.union([
              z.string(),
              // 3.x keeps a email entry's type and status after its value is cleared.
              z.object({ email: z.string().nullish() }).transform((entry) => entry.email ?? ''),
            ]),
          )
          .nullish()
          .transform((list) => list?.filter((value) => value !== '')),
        primaryPhone: text,
        phones: z
          .array(
            z.union([
              z.string(),
              // 3.x keeps a phone entry's type and status after its value is cleared.
              z.object({ phone: z.string().nullish() }).transform((entry) => entry.phone ?? ''),
            ]),
          )
          .nullish()
          .transform((list) => list?.filter((value) => value !== '')),
        createdAt: text,
      }),
    ),
    roomPosts: optional(
      'room_posts',
      Row.extend({
        title: text,
        thumbnail: Attachment,
        images: Attachments,
        customFieldsData: z.array(z.object({ value: z.unknown() })).nullish(),
      }),
    ),
    menuCategories: optional('menu_categories', Row.extend({ name: z.string(), parentId: text })),
    menuProducts: optional(
      'menu_products',
      Row.extend({
        name: z.string(),
        shortName: text,
        code: text,
        categoryId: z.string(),
        unitPrice: number,
        attachment: Attachment,
      }),
    ),
    goodsCategories: optional('goods_categories', Row.extend({ name: z.string() })),
    goods: optional(
      'goods',
      Row.extend({
        name: z.string(),
        code: text,
        categoryId: z.string(),
        unitPrice: number,
        attachment: Attachment,
        tagIds: texts,
      }),
    ),
    tags: optional(
      'tags',
      Row.extend({ name: z.string(), type: z.string(), colorCode: text, parentId: text }),
    ),
    invoices: rows('payment_invoices', Invoice),
    transactions: rows(
      'payment_transactions',
      Row.extend({
        invoiceId: text,
        status: text,
        createdAt: text,
        paymentKind: text,
      }),
    ),
  };
};
