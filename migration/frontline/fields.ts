/**
 * 3.x form fields as 4.0 forms.fields.add inputs, and the checks 4.0's import runs on an answer
 * (frontline api/src/modules/forms/answers.ts typeError), so a row is never refused whole.
 */
import { z } from 'zod';
import type { Plan } from './plan.ts';

export type SourceField = z.infer<typeof SourceField>;

type FieldPlan = Plan['forms'][number]['fields'][number];

export const SourceField = z.looseObject({ id: z.string() });

const TYPES: Record<string, string> = {
  input: 'text',
  text: 'text',
  textarea: 'textarea',
  number: 'number',
  boolean: 'boolean',
  date: 'date',
  select: 'select',
  radio: 'radio',
  check: 'check',
  file: 'file',
  firstName: 'core:customer:firstName',
  middleName: 'core:customer:middleName',
  lastName: 'core:customer:lastName',
  email: 'core:customer:email',
  phone: 'core:customer:phone',
  description: 'core:customer:description',
  sex: 'core:customer:sex',
  birthDate: 'core:customer:birthDate',
  avatar: 'core:customer:avatar',
};

const PRESETS = new Set(['email', 'phone', 'number', 'date', 'dateTime']);

const OPERATORS = new Set([
  'is',
  'isNot',
  'contains',
  'doesNotContain',
  'startsWith',
  'endsWith',
  'greaterThan',
  'lessThan',
  'isUnknown',
  'hasAnyValue',
]);

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const shown = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : '';

/** A field to add; `skip` counts what 4.0 cannot keep. */
export const fieldOf = (field: SourceField, skip: (reason: string) => void): FieldPlan => {
  const source = text(field.type);
  const type = TYPES[source] ?? TYPES[source.replace(/^core:customer:/, '')] ?? 'text';

  if (!TYPES[source] && !source.startsWith('core:customer:'))
    skip(`fields of type ${source} (kept as text)`);

  if (text(field.description)) skip('field descriptions (4.0 fields have none)');

  // Labels split an answer cell on `; ` and new lines.
  const label = (
    text(field.text)
      .replace(/\s*\r?\n\s*/g, ' ')
      .replaceAll('; ', ', ') || type
  ).slice(0, 200);

  const validation = text(field.validation);

  const options = [
    ...new Set(
      (Array.isArray(field.options) ? field.options : []).map((one) => text(one).slice(0, 200)),
    ),
  ]
    .filter(Boolean)
    .slice(0, 300);

  const column = Number(field.column);

  const logics = (Array.isArray(field.logics) ? field.logics : []).flatMap((logic) => {
    const parsed = z.looseObject({}).safeParse(logic);
    const one = parsed.success ? parsed.data : {};
    const operator = text(one.logicOperator);

    if (!OPERATORS.has(operator) || !text(one.fieldId)) {
      skip('field logic rules 4.0 has no operator for');

      return [];
    }

    return [{ fieldKey: text(one.fieldId), operator, value: shown(one.logicValue).slice(0, 500) }];
  });

  return {
    key: field.id,
    label,
    logicAction:
      field.logicAction === 'show' || field.logicAction === 'hide' ? field.logicAction : undefined,
    logics,
    input: {
      type,
      label,
      options: ['select', 'radio', 'check'].includes(type) ? options : undefined,
      isRequired: field.isRequired === true,
      column: column === 1 || column === 2 ? column : undefined,
      validator:
        type === 'text' && PRESETS.has(validation)
          ? { type: 'preset', preset: validation }
          : undefined,
      pageNumber: Math.max(1, Number(field.pageNumber) || 1),
    },
  };
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s()-]{6,20}$/;
const NUMBER = /^-?\d+(\.\d+)?$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Why 4.0 would refuse this answer, or null. */
export const answerError = (field: FieldPlan, answer: string) => {
  const options = Array.isArray(field.input.options) ? field.input.options.map(String) : [];

  const preset = z.object({ preset: z.string() }).safeParse(field.input.validator);
  const validator = preset.success ? preset.data : null;

  switch (field.input.type) {
    case 'number':
      return NUMBER.test(answer) ? null : 'not a number';
    case 'boolean':
      return /^(yes|no|true|false)$/i.test(answer) ? null : 'not yes or no';
    case 'date':
      return /^\d{4}-\d{2}-\d{2}/.test(answer) ? null : 'not a date';
    case 'select':
    case 'radio':
      return options.includes(answer) ? null : 'not one of the options';
    case 'check':
      return answer.split(/,\s*/).every((one) => options.includes(one))
        ? null
        : 'not one of the options';
    case 'core:customer:email':
      return EMAIL.test(answer) ? null : 'not an email';
    case 'core:customer:phone':
      return PHONE.test(answer) ? null : 'not a phone';
    case 'file':
    case 'core:customer:avatar':
      return 'a file';
    default:
      if (validator?.preset === 'email') return EMAIL.test(answer) ? null : 'not an email';

      if (validator?.preset === 'number') return NUMBER.test(answer) ? null : 'not a number';

      if (validator?.preset === 'phone') return PHONE.test(answer) ? null : 'not a phone';

      if (validator?.preset === 'date') return DATE.test(answer) ? null : 'not a date';

      return null;
  }
};

/** The customer's email, else phone, as the import's customer cell accepts them. */
export const contactOf = (customer: Record<string, unknown>) => {
  const emails = [customer.primaryEmail, ...list(customer.emails)];

  const phones = [customer.primaryPhone, ...list(customer.phones)];

  const email = emails.map(text).find((one) => z.email().safeParse(one).success);

  if (email) return email.toLowerCase();

  return phones.map(text).find((one) => /^\+?[\d\s().-]{6,}$/.test(one));
};
