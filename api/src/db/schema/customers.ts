import { date, index, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { table } from '../table.ts';

export const customers = table(
  'customers',
  {
    orgId: text().notNull(),
    customerId: text().notNull(),
    name: text().notNull().default(''),
    phone: text(),
    email: text(),
    syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    nationality: text().notNull().default(''),
    documentType: text().notNull().default(''),
    documentNumber: text().notNull().default(''),
    birthDate: date({ mode: 'string' }),
    preferences: text().notNull().default(''),
    notes: text().notNull().default(''),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.customerId], name: 'pms_customers_pkey' }),
    index('pms_customers_org_created_idx').on(t.orgId, t.createdAt.desc(), t.customerId.desc()),
    index('pms_customers_org_phone_idx').on(t.orgId, t.phone),
  ],
);
