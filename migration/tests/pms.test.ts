import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { z } from 'zod';
import { readJson, ROOT, writeJson } from '../lib/files.ts';
import { Plan } from '../pms/plan.ts';

const kit = mkdtempSync(join(tmpdir(), 'pms-migration-'));
const output = join(kit, 'out', 'hotel');
const checkout = '2026-01-03';
const createdAt = '2025-12-01T00:00:00.000Z';
const paidAt = '2025-12-03T12:00:00.000Z';
const stages = ['Pending', 'Баталгаажаагүй', 'Хүлээлгэ', 'Unconfirmed', 'Confirmed', 'Cancelled'];

const run = (step: string, ...args: string[]) =>
  execFileSync(process.execPath, [join(kit, 'pms', step + '.ts'), 'hotel', ...args], {
    encoding: 'utf8',
    stdio: 'pipe',
    env: { ...process.env, ERXES_URL: 'http://test.invalid', ERXES_SUBDOMAIN: '' },
  });

beforeAll(() => {
  for (const dir of ['lib', 'pms']) cpSync(join(ROOT, dir), join(kit, dir), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(kit, 'node_modules'), 'dir');
  writeJson(join(kit, 'workspaces.json'), {
    hotel: {
      kind: 'pms',
      orgId: 'old',
      currency: 'MNT',
      timezone: 'Asia/Ulaanbaatar',
      propertyCode: 'H',
      menuCategoryIds: ['kitchen', 'bar'],
    },
  });
  const snapshot = join(kit, 'snapshot', 'hotel', '2026-01-01');
  mkdirSync(snapshot, { recursive: true });

  const data = {
    _manifest: { workspace: 'hotel', database: 'erxes_old' },
    pms_branches: [
      {
        _id: 'hotel',
        name: 'Hotel',
        pipelineConfig: { pipelineId: 'pipe' },
        roomCategories: ['rooms'],
      },
    ],
    product_categories: [{ _id: 'rooms', name: 'Rooms' }],
    products: [{ _id: 'room', name: '101', categoryId: 'rooms' }],
    sales_stages: stages.map((name) => ({ _id: name, name, pipelineId: 'pipe' })),
    deals: [
      ...stages.map((stageId) => ({
        _id: stageId,
        stageId,
        createdAt: stageId === 'Pending' ? '2026-01-01T04:00:00.000Z' : createdAt,
        startDate: '2026-01-01',
        closeDate: checkout,
        productsData: [{ productId: 'room' }],
      })),
      {
        _id: 'missing-room',
        stageId: 'Pending',
        createdAt,
        startDate: '2025-12-01',
        closeDate: '2025-12-02',
        productsData: [{ productId: 'gone' }],
      },
    ],
    payment_invoices: [
      { _id: 'missing-deposit', contentTypeId: 'missing-room', status: 'paid', amount: 50 },
      { _id: 'deposit', contentTypeId: 'Баталгаажаагүй', status: 'paid', amount: 50 },
      { _id: 'mixed', contentTypeId: 'Pending,Unconfirmed', status: 'paid', amount: 100 },
      { _id: 'open', contentTypeId: 'Хүлээлгэ', status: 'pending', amount: 100 },
      { _id: 'empty', contentTypeId: 'Unconfirmed', status: 'paid', amount: 0 },
    ].map((row) => ({ ...row, contentType: 'sales:deal', createdAt: paidAt })),
    customers: [],
    conformities: [],
    payment_transactions: [],
    menu_categories: [
      { _id: 'kitchen', name: 'Kitchen' },
      { _id: 'bar', name: 'Bar' },
    ],
    menu_products: [
      { _id: 'tea', name: 'Tea', categoryId: 'kitchen', code: 'T1', unitPrice: 1 },
      { _id: 'tart', name: 'Tart', categoryId: 'bar', code: 't1', unitPrice: 2 },
    ],
  };

  for (const [key, rows] of Object.entries(data)) writeJson(join(snapshot, key + '.json'), rows);
  run('transform', '--today', '2026-01-01');
});

afterAll(() => rmSync(kit, { recursive: true, force: true }));

test('resolves pending stages using a positive payment linked to exactly one deal', () => {
  const { reservations } = readJson(join(output, 'pms-plan.json'), Plan);
  const inputs = reservations.map((row) => row.input);
  expect(inputs.map((row) => row.status)).toEqual([
    'cancelled',
    'confirmed',
    'cancelled',
    'cancelled',
    'confirmed',
    'cancelled',
  ]);
  expect(inputs[1]).toMatchObject({
    confirmedAt: paidAt,
    cancelledAt: null,
    payments: [{ amount: 5000 }],
  });
  expect(inputs[0]).toMatchObject({ confirmedAt: null, cancelledAt: '2026-01-01T04:00:00.000Z' });
});

test('never sends a zero-value invoice as a folio payment', () => {
  const plan = readJson(join(output, 'pms-plan.json'), Plan);

  expect(plan.reservations.find((row) => row.ref === 'deal:Unconfirmed:0')?.input.payments).toEqual(
    [],
  );
});

test('flags a paid pending deal whose room is gone for reassignment', () => {
  const plan = readJson(
    join(output, 'pms-plan.json'),
    z.object({
      skipped: z.array(z.object({ deal: z.string(), why: z.string() })),
      unmatchedPaidSalesInvoices: z.number(),
      invalidPaidSalesInvoiceIds: z.array(z.string()),
    }),
  );

  expect(plan.skipped).toEqual([
    { deal: 'missing-room', why: 'confirmed booking for a deleted room "gone": choose its room' },
  ]);
  expect(plan.unmatchedPaidSalesInvoices).toBe(2);
  expect(plan.invalidPaidSalesInvoiceIds).toEqual(['empty']);
});

const dishesToLoad = () =>
  run('load')
    .split('\n')
    .filter((line) => line.startsWith('outlet.addItem '))
    .map((line) =>
      z
        .object({ name: z.string(), code: z.string().optional() })
        .parse(JSON.parse(line.slice('outlet.addItem '.length))),
    );

test('loads distinct dishes sharing a legacy code, including a retry with the second dish already loaded', () => {
  expect(dishesToLoad()).toEqual([{ name: 'Tea', code: 'T1' }, { name: 'Tart' }]);
  writeJson(join(output, 'pms-state.test.invalid.json'), {
    ids: { 'dish:tart': 'saved' },
    failed: {},
  });
  expect(dishesToLoad()).toEqual([{ name: 'Tea' }]);
});

test('requires a fresh transform before loading a plan that still contains pending reservations', () => {
  const path = join(output, 'pms-plan.json');
  const plan = readJson(path, Plan);

  try {
    writeJson(path, {
      ...plan,
      reservations: plan.reservations.map((row) => ({
        ...row,
        input: { ...row.input, status: 'pending' },
      })),
    });
    expect(() => run('load')).toThrow(/pms:transform/);
  } finally {
    writeJson(path, plan);
  }
});
