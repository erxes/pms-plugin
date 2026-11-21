import { parseAsString, parseAsStringLiteral } from 'nuqs';

export const reportParams = {
  from: parseAsString,
  to: parseAsString,
  section: parseAsStringLiteral(['daily', 'breakdown', 'operations']).withDefault('daily'),
};
