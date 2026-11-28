/**
 * How a reservation number is spelled. A format mixes plain characters with tokens:
 * {prefix} the organisation's reservation prefix, {property} the property code, {year} {yy}
 * {month} {day} the booking day in the property's timezone, and exactly one {number}, the
 * counter. The counter restarts wherever the rest of the number changes, so a format with the
 * day in it counts each day from 1, and one with {property} counts each property on its own.
 */
export const NUMBER_TOKENS = [
  'prefix',
  'property',
  'year',
  'yy',
  'month',
  'day',
  'number',
] as const;

export const DEFAULT_NUMBER_FORMAT = '{prefix}-{year}{month}{day}-{number}';

export const DEFAULT_NUMBER_DIGITS = 4;

const TOKEN = /\{([^{}]*)\}/gu;
const LITERAL = /^[\w./#-]*$/u;

export const isNumberFormat = (format: string) => {
  if (format.length === 0 || format.length > 60) return false;

  const tokens = [...format.matchAll(TOKEN)].map(([, name]) => name);
  const known = tokens.every((name) => (NUMBER_TOKENS as readonly string[]).includes(name ?? ''));
  const counters = tokens.filter((name) => name === 'number').length;

  return known && counters === 1 && LITERAL.test(format.replaceAll(TOKEN, ''));
};

export interface NumberParts {
  prefix: string;
  property: string;
  /** The booking day, YYYY-MM-DD. */
  day: string;
}

/** The number split around its counter, every other token filled in. */
export const numberAround = (format: string, parts: NumberParts) => {
  const [year = '', month = '', day = ''] = parts.day.split('-');

  const values: Record<string, string> = {
    prefix: parts.prefix,
    property: parts.property,
    year,
    yy: year.slice(-2),
    month,
    day,
  };

  const filled = (text: string) => text.replaceAll(TOKEN, (_, name: string) => values[name] ?? '');
  const [head = '', tail = ''] = format.split('{number}');

  return { head: filled(head), tail: filled(tail) };
};

export const spellNumber = (
  format: string,
  digits: number,
  parts: NumberParts & { counter: number },
) => {
  const { head, tail } = numberAround(format, parts);

  return `${head}${String(parts.counter).padStart(digits, '0')}${tail}`;
};
