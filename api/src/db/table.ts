import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { bigint, jsonb, numeric, pgTableCreator, text, timestamp } from 'drizzle-orm/pg-core';

export const table = pgTableCreator((name) => `pms_${name}`);

export const base = () => ({
  id: text()
    .primaryKey()
    .$defaultFn(() => randomUUID()),
  orgId: text().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const money = () => bigint({ mode: 'number' });

export const quantity = () => numeric({ precision: 14, scale: 3, mode: 'number' });

export const percent = () => numeric({ precision: 5, scale: 2, mode: 'number' });

/** A record's text in other languages, keyed by language (`src/lib/translations.ts`). */
export const translations = <Texts extends object>() =>
  jsonb()
    .$type<Texts>()
    .notNull()
    .default(sql`'{}'::jsonb`);
