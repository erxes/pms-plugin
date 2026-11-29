import { parseAsStringLiteral } from 'nuqs';

export const RATE_SECTIONS = ['plans', 'restrictions'] as const;

export const rateParams = {
  section: parseAsStringLiteral(RATE_SECTIONS).withDefault('plans'),
};
