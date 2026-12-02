import { parseAsString, parseAsStringLiteral } from 'nuqs';

export const REPORT_SECTIONS = ['overview', 'daily', 'channels', 'closed'] as const;

export const reportParams = {
  from: parseAsString,
  to: parseAsString,
  section: parseAsStringLiteral(REPORT_SECTIONS).withDefault('overview'),
};
