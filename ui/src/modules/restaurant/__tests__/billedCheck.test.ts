import { QueryClient } from '@tanstack/react-query';
import type * as Ui from 'erxes-ui';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { orpc } from '~/orpc.ts';
import { paint } from '~/test/page.ts';
import { PosPayment } from '@/restaurant/components/pos/PosPayment.tsx';
import { PosTicket } from '@/restaurant/components/pos/PosTicket.tsx';
import { QrStage } from '@/restaurant/components/pos/QrStage.tsx';
import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';

vi.mock('react-i18next', () => import('~/test/i18n.ts'));

vi.mock('erxes-ui', async (load) => ({
  ...(await load<typeof Ui>()),
  // Core's formatter reads the language core's i18n sets.
  useFormat: () => ({ date: String, dateTime: String, number: String }),
}));

vi.mock('~/orpc.ts', () => import('~/test/orpc.ts'));

const at = new Date(Date.UTC(2026, 11, 24, 8));

const soup: CheckLine = {
  id: 'line-1',
  createdAt: at,
  updatedAt: at,
  checkId: 'check-1',
  itemId: 'soup',
  productId: 'product-1',
  name: 'Soup',
  quantity: 1,
  baseUnitPrice: 5_000_00,
  unitPrice: 5_000_00,
  note: '',
  status: 'served',
  sentAt: at,
  sentBy: 'cashier-1',
  readyAt: at,
  servedAt: at,
  branchId: null,
  departmentId: null,
};

const open: CheckRecord = {
  id: 'check-1',
  createdAt: at,
  updatedAt: at,
  number: 'CHK-1',
  propertyId: 'hotel-1',
  propertyName: 'Hotel',
  outletId: 'outlet-1',
  outletName: 'Restaurant',
  tableId: null,
  tableName: '',
  covers: null,
  roomReservationId: null,
  orderType: 'dine_in',
  discountKind: null,
  discountValue: 0,
  discountReason: '',
  discountedBy: null,
  discountedAt: null,
  approvedReduction: 0,
  status: 'open',
  reservationId: null,
  reservationNumber: null,
  roomNumber: null,
  guestName: null,
  folioId: null,
  folioNumber: null,
  closedAt: null,
  closedBy: null,
  voidReason: '',
  createdBy: 'cashier-1',
  currency: 'MNT',
  timezone: 'Asia/Ulaanbaatar',
  lines: [soup],
  unsent: 0,
  ready: 0,
  subtotal: 5_000_00,
  discount: 0,
  tax: 0,
  total: 5_000_00,
  due: 5_000_00,
  paid: null,
  balance: null,
};

/** Billed for a QR code nobody has paid yet. */
const billed: CheckRecord = { ...open, status: 'closed', folioId: 'folio-1', balance: 5_000_00 };

const nothing = () => {};

const till = (permissions: string[]) => {
  const cache = new QueryClient();

  cache.setQueryData(orpc.settings.me.queryKey(), {
    orgId: 'org-1',
    userId: 'cashier-1',
    permissions,
    readOnly: false,
    mtoConnected: false,
    outletIds: null,
    properties: { all: false, propertyId: 'hotel-1' },
  });

  return cache;
};

const CASHIER = ['pms.check.view', 'pms.check.work', 'pms.check.pay'];

const ticket = (check: CheckRecord, permissions = CASHIER) =>
  paint(
    till(permissions),
    createElement(PosTicket, {
      check,
      quickNotes: [],
      onSplit: nothing,
      busy: false,
      onPay: nothing,
      onDone: nothing,
    }),
  );

const payment = (check: CheckRecord) =>
  paint(till(CASHIER), createElement(PosPayment, { check, onClose: nothing, onDone: nothing }));

describe('a check billed but not paid', () => {
  it('still offers Pay to a member who takes payments', () => {
    expect(ticket(billed)).toContain('F9');
    expect(ticket(billed, ['pms.check.view', 'pms.check.work'])).not.toContain('F9');
    expect(ticket({ ...billed, balance: 0 })).not.toContain('F9');
  });

  it('takes no other money before it is known whether a QR code is still open', () => {
    expect(payment(open)).toContain('Take the payment');
    expect(payment(billed)).not.toContain('Take the payment');
  });

  it('leaves an open QR code only by its payment or a cancel', () => {
    const page = paint(
      till(CASHIER),
      createElement(QrStage, {
        asked: { id: 'payment-1', amount: 5_000_00, invoiceId: 'invoice-1' },
        earlier: true,
        currency: 'MNT',
        onPaid: nothing,
        onBack: nothing,
        onLeave: nothing,
      }),
    );

    expect(page).toContain('A QR code is still open');
    expect(page).toContain('Cancel');
    expect(page).not.toContain('Back');
    expect(page).not.toContain('another way</');
  });
});
