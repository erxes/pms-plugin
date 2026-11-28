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

  const dump = async <T extends LegacyRow = LegacyRow>(
    name: string,
    filter: Filter<T>,
    projection: Record<string, 1>,
  ) => {
    const rows = await db.collection<T>(name).find(filter, { projection }).toArray();
    writeJson(join(folder, `${name}.json`), rows);
    counts[name] = rows.length;

    return rows;
  };

  const branches = await dump<Branch>(
    'pms_branches',
    {},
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
    },
  );

  const dealIds = deals.map(({ _id: id }) => id);
  const categoryIds = branches.flatMap((branch) => branch.roomCategories ?? []);

  const productIds = deals.flatMap(
    (deal) => deal.productsData?.flatMap((line) => line.productId ?? []) ?? [],
  );

  await dump('product_categories', { _id: { $in: categoryIds } }, { code: 1, name: 1 });
  await dump(
    'products',
    { $or: [{ categoryId: { $in: categoryIds } }, { _id: { $in: productIds } }] },
    {
      name: 1,
      code: 1,
      categoryId: 1,
      status: 1,
      unitPrice: 1,
    },
  );

  const links = await dump<Link>(
    'conformities',
    {
      $or: [
        { mainType: 'deal', mainTypeId: { $in: dealIds }, relType: 'customer' },
        { relType: 'deal', relTypeId: { $in: dealIds }, mainType: 'customer' },
      ],
    },
    { mainType: 1, mainTypeId: 1, relType: 1, relTypeId: 1 },
  );

  const customerIds = [
    ...deals.flatMap((deal) => deal.customerId ?? []),
    ...links.map((link) => (link.mainType === 'customer' ? link.mainTypeId : link.relTypeId)),
  ];

  await dump(
    'customers',
    { _id: { $in: customerIds } },
    {
      firstName: 1,
      lastName: 1,
      primaryEmail: 1,
      emails: 1,
      primaryPhone: 1,
      phones: 1,
    },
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
