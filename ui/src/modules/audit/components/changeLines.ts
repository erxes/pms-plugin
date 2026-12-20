import type { Outputs } from '~/lib/api.ts';
import type { FieldSpec, RecordFields } from '@/audit/fields/types.ts';

export type AuditEntry = Outputs['audit']['list']['items'][number];

/** One field of an entry as the log shows it: which side of the change, and its values. */
export type ChangeLine = { column: string; spec: FieldSpec } & (
  | { show: 'after'; after: unknown }
  | { show: 'before'; before: unknown }
  | { show: 'both'; before: unknown; after: unknown }
  | { show: 'changed' }
);

/** No value worth a line on a created or deleted record: nothing, an empty text, list or object. */
const blank = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === '' ||
  (Array.isArray(value)
    ? value.length === 0
    : typeof value === 'object' && Object.keys(value).length === 0);

/**
 * The fields of `entry` worth showing, in the order `fields` lists them. A created record shows
 * what it was given, a deleted one what it held, a change both sides. A hidden field, or a column
 * `fields` does not know, is left out; a `changed` field says only that it changed.
 */
export const changeLines = (
  entry: Pick<AuditEntry, 'action' | 'changes'>,
  fields: RecordFields,
): ChangeLine[] =>
  Object.entries(fields).flatMap(([column, spec]): ChangeLine[] => {
    const change = entry.changes[column];

    if (!change || spec.kind.kind === 'hidden') return [];

    if (entry.action !== 'updated' && blank(entry.action === 'created' ? change.to : change.from)) {
      return [];
    }

    if (spec.kind.kind === 'changed') return [{ column, spec, show: 'changed' }];

    if (entry.action === 'created') {
      return [{ column, spec, show: 'after', after: change.to }];
    }

    if (entry.action === 'deleted') {
      return [{ column, spec, show: 'before', before: change.from }];
    }

    return [{ column, spec, show: 'both', before: change.from, after: change.to }];
  });

/** The text the entry's own `column` holds, when it changed with it: its currency, its source. */
export const entryText = (entry: Pick<AuditEntry, 'changes'>, column: string) => {
  const value = entry.changes[column]?.to ?? entry.changes[column]?.from;

  return typeof value === 'string' ? value : undefined;
};
