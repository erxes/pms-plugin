import { ConditionGroup, type ConditionRule } from '@erxes/core-contract';
import { and, not, or, type SQL, type SQLWrapper, sql } from 'drizzle-orm';
import { z } from 'zod';
import { escapeLike, invalid } from './shared.ts';

type FilterField = {
  column: SQLWrapper;
  type: 'text' | 'number' | 'date' | 'boolean' | 'select' | 'member';
  array?: boolean;
};

export type FilterFields = Record<`subject.${string}`, FilterField>;

const ListFilterParam = z
  .string()
  .max(20_000)
  .transform((text, context) => {
    try {
      const parsed: unknown = JSON.parse(text);

      return parsed;
    } catch {
      context.addIssue({ code: 'custom', message: 'filter is not JSON' });

      return z.NEVER;
    }
  })
  .pipe(ConditionGroup);

export const Narrow = z.object({
  search: z.string().trim().max(200).optional(),
  filter: ListFilterParam.optional(),
});

export type Narrow = z.infer<typeof Narrow>;

const text = (value: unknown) => {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw invalid('A text value is needed');
  }

  return String(value);
};

const list = (value: unknown) => {
  if (!Array.isArray(value) || !value.length) throw invalid('Choose at least one value');

  return value.map(text);
};

const number = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);

  if (!Number.isFinite(parsed)) throw invalid('A number is needed');

  return parsed;
};

const textArray = (values: string[]) =>
  sql`array[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[]`;

const Span = z.object({
  amount: z.int().min(0).max(3650),
  unit: z.enum(['days', 'weeks', 'months']).default('days'),
});

const interval = (value: unknown) => {
  const span = Span.safeParse(value);

  if (!span.success) throw invalid('A relative date needs an amount between 0 and 3650');

  return sql`make_interval(${sql.raw(span.data.unit)} => ${span.data.amount}::int)`;
};

const COMPARE: Partial<Record<ConditionRule['op'], string>> = {
  eq: '=',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
};

const dateRule = (column: SQLWrapper, rule: ConditionRule) => {
  const compare = COMPARE[rule.op];

  if (compare) return sql`(${column})::date ${sql.raw(compare)} ${text(rule.value)}::date`;

  switch (rule.op) {
    case 'neq':
      return sql`(${column} is null or (${column})::date <> ${text(rule.value)}::date)`;
    case 'within_last':
      return sql`(${column} <= now() and ${column} >= now() - ${interval(rule.value)})`;
    case 'more_than_ago':
      return sql`${column} < now() - ${interval(rule.value)}`;
    case 'within_next':
      return sql`(${column} >= now() and ${column} <= now() + ${interval(rule.value)})`;
    default:
      return undefined;
  }
};

const numberRule = (column: SQLWrapper, rule: ConditionRule) => {
  if (rule.op === 'neq') return sql`(${column} is null or ${column} <> ${number(rule.value)})`;

  const compare = COMPARE[rule.op];

  return compare ? sql`${column} ${sql.raw(compare)} ${number(rule.value)}` : undefined;
};

const textRule = (column: SQLWrapper, rule: ConditionRule) => {
  switch (rule.op) {
    case 'eq':
      return sql`lower(${column}) = lower(${text(rule.value)})`;
    case 'neq':
      return sql`(${column} is null or lower(${column}) <> lower(${text(rule.value)}))`;
    case 'contains':
      return sql`${column} ilike ${`%${escapeLike(text(rule.value))}%`}`;
    case 'not_contains':
      return sql`(${column} is null or ${column} not ilike ${`%${escapeLike(text(rule.value))}%`})`;
    case 'starts_with':
      return sql`${column} ilike ${`${escapeLike(text(rule.value))}%`}`;
    default:
      return undefined;
  }
};

const picked = (field: FilterField, rule: ConditionRule, userId: string) => {
  const values = rule.op === 'in' || rule.op === 'not_in' ? list(rule.value) : [text(rule.value)];

  return textArray(
    field.type === 'member' ? values.map((id) => (id === 'me' ? userId : id)) : values,
  );
};

const choiceRule = (field: FilterField, rule: ConditionRule, userId: string) => {
  if (!['eq', 'neq', 'in', 'not_in', 'contains', 'not_contains'].includes(rule.op)) {
    return undefined;
  }

  const ids = picked(field, rule, userId);

  const holds = field.array
    ? sql`${field.column} && ${ids}`
    : sql`(${field.column})::text = any(${ids})`;

  return ['eq', 'in', 'contains'].includes(rule.op)
    ? holds
    : sql`(${field.column} is null or not ${holds})`;
};

const booleanRule = (column: SQLWrapper, rule: ConditionRule) => {
  if (rule.op !== 'eq' && rule.op !== 'neq') return undefined;

  return sql`${column} is ${sql.raw((rule.value === true) === (rule.op === 'eq') ? 'true' : 'not true')}`;
};

const exists = (field: FilterField) => {
  if (field.array) return sql`cardinality(${field.column}) > 0`;

  return field.type === 'text'
    ? sql`coalesce(${field.column}, '') <> ''`
    : sql`${field.column} is not null`;
};

const compile = (field: FilterField, rule: ConditionRule, userId: string) => {
  switch (field.type) {
    case 'select':
    case 'member':
      return choiceRule(field, rule, userId);
    case 'date':
      return dateRule(field.column, rule);
    case 'number':
      return numberRule(field.column, rule);
    case 'boolean':
      return booleanRule(field.column, rule);
    default:
      return textRule(field.column, rule);
  }
};

const ruleSql = (fields: FilterFields, rule: ConditionRule, userId: string): SQL => {
  const field = new Map<string, FilterField>(Object.entries(fields)).get(rule.path);

  if (!field) throw invalid(`This list can't be filtered by ${rule.path}`);

  if (rule.op === 'exists') return exists(field);

  if (rule.op === 'not_exists') return not(exists(field));

  const compiled = compile(field, rule, userId);

  if (!compiled) throw invalid(`${rule.path} can't use ${rule.op}`);

  return compiled;
};

const filterSql = (
  group: ConditionGroup,
  fields: FilterFields,
  userId: string,
): SQL | undefined => {
  const parts = group.rules.map((part) =>
    'rules' in part ? filterSql(part, fields, userId) : ruleSql(fields, part, userId),
  );

  return group.match === 'any' ? or(...parts) : and(...parts);
};

export const narrowed = (
  input: Narrow,
  by: { fields: FilterFields; search: SQLWrapper[]; userId: string },
) =>
  and(
    input.search
      ? or(
          ...by.search.map(
            (column) => sql`${column} ilike ${`%${escapeLike(input.search ?? '')}%`}`,
          ),
        )
      : undefined,
    input.filter ? filterSql(input.filter, by.fields, by.userId) : undefined,
  );
