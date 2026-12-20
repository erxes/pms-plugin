import type { AUDITED_RECORDS } from '@pms/api/audit-records';

export type AuditedRecord = (typeof AUDITED_RECORDS)[number];

/** How the audit log shows one column's value, so no raw id, code or JSON reaches the page. */
export type FieldKind =
  /** Text a member typed: shown as it is. */
  | { kind: 'text' }
  /**
   * A folio charge's description: a line the system posted (the row's `source_type`) by its name in
   * the member's language, one a member typed as typed.
   */
  | { kind: 'chargeName' }
  | { kind: 'number' }
  /**
   * Minor units (1/100) in the row's `currency` column, else the property's currency; `property`
   * when that column names another currency, as a payment's foreign cash does.
   */
  | { kind: 'money'; currency?: 'property' }
  | { kind: 'percent' }
  /** A day, `YYYY-MM-DD`. */
  | { kind: 'date' }
  /** A time of day, `HH:MM`. */
  | { kind: 'time' }
  /** A timestamp. */
  | { kind: 'datetime' }
  | { kind: 'boolean' }
  /** A code: each value maps to an English i18n key that has a Mongolian entry in mn.json. */
  | { kind: 'enum'; values: Readonly<Record<string, string>> }
  /** A core member's id: shown by the member's name. */
  | { kind: 'member' }
  /** A core customer's id (a guest or a company): shown by its name. */
  | { kind: 'customer' }
  /** Another PMS record's id: shown by its name, or as changed when no name is at hand. */
  | { kind: 'ref'; to: AuditedRecord | 'other' }
  /** A list of values of one kind. */
  | { kind: 'list'; of: FieldKind }
  /** A value too technical to read (JSON, a hash): shown only as changed. */
  | { kind: 'changed' }
  /** Never shown: kept by the trigger but means nothing to a member. */
  | { kind: 'hidden' };

/** One audited column: its label is an English i18n key that has a Mongolian entry in mn.json. */
export interface FieldSpec {
  label: string;
  kind: FieldKind;
}

/** Every column the trigger writes for one record type, keyed by its snake_case column name. */
export type RecordFields = Readonly<Record<string, FieldSpec>>;
