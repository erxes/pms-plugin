/** Export one hotel's PMS records to snapshot/<workspace>/<stamp>/. Mongo is read-only. */
import { join } from 'node:path';
import { MongoClient, type Filter } from 'mongodb';
import { ROOT, workspaceOf, writeJson } from './lib/files.ts';
import { salesInvoiceTypes, singleInvoiceDealId } from './pms/invoices.ts';

const workspace = workspaceOf(process.argv[2]);
const url = process.env.MONGO_URL;

if (!url) {
  console.error('Set MONGO_URL to the read-only legacy Mongo connection.');
  process.exit(2);
}

type LegacyRow = { _id: string };

type Branch = LegacyRow & { pipelineConfig?: { pipelineId?: string }; roomCategories?: string[] };

type Log = LegacyRow & { createdBy?: string };

type Event = LegacyRow & { actor?: Partial<LegacyRow> };

type Deal = LegacyRow & { customerId?: string; productsData?: { productId?: string }[] };

type Link = LegacyRow & {
  mainType: string;
  mainTypeId: string;
  relType: string;
  relTypeId: string;
};

const stamp = new Date().toISOString().replaceAll(':', '-');
const folder = join(ROOT, 'snapshot', workspace.name, stamp);
const counts: Record<string, number> = {};
const database = `erxes_${workspace.orgId}`;
const client = await MongoClient.connect(url, { readPreference: 'secondaryPreferred' });

try {
  const db = client.db(database);

  /** Writes a collection's matching rows to <name>.json; `collection` when the file is named apart. */
  const dump = async <T extends LegacyRow = LegacyRow>(
    name: string,
    filter: Filter<T>,
    projection: Record<string, 1>,
    collection = name,
  ) => {
    const rows = await db.collection<T>(collection).find(filter, { projection }).toArray();
    writeJson(join(folder, `${name}.json`), rows);
    counts[name] = rows.length;

    return rows;
  };

  const branches = await dump<Branch>(
    'pms_branches',
    workspace.branchId ? { _id: workspace.branchId } : {},
    {
      name: 1,
      'pipelineConfig.pipelineId': 1,
      roomCategories: 1,
      checkintime: 1,
      checkouttime: 1,
    },
  );

  const pipelineIds = [
    ...branches.flatMap((branch) => branch.pipelineConfig?.pipelineId ?? []),
    ...(workspace.extraPipelineIds ?? []),
  ];

  const stages = await dump(
    'sales_stages',
    { pipelineId: { $in: pipelineIds } },
    { name: 1, pipelineId: 1 },
  );

  const deals = await dump<Deal>(
    'deals',
    { stageId: { $in: stages.map(({ _id: id }) => id) } },
    {
      number: 1,
      name: 1,
      stageId: 1,
      status: 1,
      productsData: 1,
      customerId: 1,
      description: 1,
      startDate: 1,
      closeDate: 1,
      createdAt: 1,
      stageChangedDate: 1,
      updatedAt: 1,
      tagIds: 1,
    },
  );

  const dealIds = deals.map(({ _id: id }) => id);

  const allCategories = await db
    .collection<LegacyRow & { name: string; parentId?: string }>('product_categories')
    .find({}, { projection: { name: 1, parentId: 1 } })
    .toArray();

  /** The categories and everything under them. */
  const withChildren = (ids: string[]) => {
    const found = new Set(ids);

    for (let grew = true; grew;) {
      grew = false;

      for (const { _id: id, parentId } of allCategories) {
        if (parentId && found.has(parentId) && !found.has(id)) {
          found.add(id);
          grew = true;
        }
      }
    }

    return [...found];
  };

  // A room category with subcategories holds its room types there.
  const categoryIds = withChildren(branches.flatMap((branch) => branch.roomCategories ?? []));

  const productIds = deals.flatMap(
    (deal) => deal.productsData?.flatMap((line) => line.productId ?? []) ?? [],
  );

  await dump(
    'product_categories',
    { _id: { $in: categoryIds } },
    { code: 1, name: 1, parentId: 1 },
  );

  const rooms = await dump(
    'products',
    { $or: [{ categoryId: { $in: categoryIds } }, { _id: { $in: productIds } }] },
    {
      name: 1,
      code: 1,
      categoryId: 1,
      status: 1,
      unitPrice: 1,
      tagIds: 1,
      attachment: 1,
      attachmentMore: 1,
    },
  );

  // The website's room pages: published posts that name a room product in a custom field.
  await dump(
    'room_posts',
    {
      status: 'published',
      'customFieldsData.value': { $in: rooms.map(({ _id: id }) => id) },
    },
    { title: 1, thumbnail: 1, images: 1, customFieldsData: 1 },
    'cms_posts',
  );

  await dump<Link>(
    'conformities',
    {
      $or: [
        { mainType: 'deal', mainTypeId: { $in: dealIds }, relType: 'customer' },
        { relType: 'deal', relTypeId: { $in: dealIds }, mainType: 'customer' },
      ],
    },
    { mainType: 1, mainTypeId: 1, relType: 1, relTypeId: 1 },
  );

  // Every customer moves, not only the ones on bookings: the hotel keeps its guest list.
  await dump(
    'customers',
    {},
    {
      firstName: 1,
      lastName: 1,
      primaryEmail: 1,
      emails: 1,
      primaryPhone: 1,
      phones: 1,
      createdAt: 1,
    },
  );

  if (workspace.menuCategoryIds?.length) {
    // Each restaurant's category and everything under it.
    const menu = new Set(withChildren(workspace.menuCategoryIds));
    const categories = allCategories.filter(({ _id: id }) => menu.has(id));

    writeJson(join(folder, 'menu_categories.json'), categories);
    counts.menu_categories = categories.length;

    const items = await db
      .collection<LegacyRow>('products')
      .find(
        { categoryId: { $in: [...menu] }, status: { $ne: 'deleted' } },
        {
          projection: {
            name: 1,
            shortName: 1,
            code: 1,
            categoryId: 1,
            unitPrice: 1,
            attachment: 1,
          },
        },
      )
      .toArray();

    writeJson(join(folder, 'menu_products.json'), items);
    counts.menu_products = items.length;
  }

  // Goods sold on their own (a cup, say) become core products, in their categories and those under them.
  if (workspace.goodsCategoryIds?.length) {
    const goodsCategoryIds = withChildren(workspace.goodsCategoryIds);

    await dump(
      'goods_categories',
      { _id: { $in: goodsCategoryIds } },
      { name: 1 },
      'product_categories',
    );
    await dump(
      'goods',
      { categoryId: { $in: goodsCategoryIds }, status: { $ne: 'deleted' } },
      { name: 1, code: 1, categoryId: 1, unitPrice: 1, attachment: 1, tagIds: 1 },
      'products',
    );
  }

  // Tags: customer, company and product ones go to core; a booking's go into its notes.
  await dump(
    'tags',
    { type: { $in: ['core:customer', 'core:company', 'core:product', 'sales:deal'] } },
    { name: 1, type: 1, colorCode: 1, parentId: 1 },
  );

  // Sales also bills other departments. Inspect references before reading any invoice details.
  const invoiceRefs = await db
    .collection<LegacyRow & { contentTypeId?: string }>('payment_invoices')
    .find(
      { status: 'paid', contentType: { $in: salesInvoiceTypes } },
      { projection: { contentTypeId: 1 } },
    )
    .toArray();

  const pmsDeals = new Set(dealIds);

  const invoiceIds = invoiceRefs.flatMap(({ _id: invoiceId, contentTypeId }) => {
    const id = singleInvoiceDealId(contentTypeId);

    return id && pmsDeals.has(id) ? [invoiceId] : [];
  });

  await dump(
    'payment_invoices',
    { _id: { $in: invoiceIds } },
    {
      status: 1,
      contentType: 1,
      contentTypeId: 1,
      amount: 1,
      createdAt: 1,
      invoiceNumber: 1,
      paymentKinds: 1,
    },
  );
  await dump(
    'payment_transactions',
    { invoiceId: { $in: invoiceIds }, status: 'paid' },
    {
      invoiceId: 1,
      status: 1,
      paymentKind: 1,
      createdAt: 1,
    },
  );

  // The deals' history for their reservations' timelines, with who did each step.
  const logs = await dump<Log>(
    'activity_logs',
    {
      contentType: 'sales:deal',
      contentId: { $in: dealIds },
      action: { $in: ['create', 'moved', 'archive'] },
    },
    { contentId: 1, action: 1, content: 1, createdBy: 1, createdAt: 1 },
  );

  // 3.x's newer log format, written since mid 2026: stage moves and status changes.
  const events = await dump<Event>(
    'deal_events',
    {
      targetType: 'sales:sales.deals',
      targetId: { $in: dealIds },
      activityType: { $in: ['deal.stage_moved', 'deal.field_changed'] },
    },
    { targetId: 1, activityType: 1, changes: 1, metadata: 1, 'actor._id': 1, createdAt: 1 },
    'activity_logs',
  );

  const authorIds = [
    ...new Set([
      ...logs.flatMap(({ createdBy }) => (createdBy ? [createdBy] : [])),
      ...events
        .map(({ actor }): Partial<LegacyRow> => actor ?? {})
        .flatMap(({ _id: id }) => (id ? [id] : [])),
    ]),
  ];

  await dump(
    'users',
    { _id: { $in: authorIds } },
    { email: 1, username: 1, 'details.fullName': 1 },
  );

  writeJson(join(folder, '_manifest.json'), {
    workspace: workspace.name,
    database,
    scope: 'pms',
    exportedAt: new Date().toISOString(),
    unmatchedPaidSalesInvoices: invoiceRefs.length - invoiceIds.length,
    counts,
  });
  console.log(folder);
  console.table(counts);
} finally {
  await client.close();
}
