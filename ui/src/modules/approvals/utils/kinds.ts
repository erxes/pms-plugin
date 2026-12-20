import { useTranslation } from 'react-i18next';
import type { Approval } from '@/approvals/types.ts';

const KINDS = {
  refund: 'Refund',
  void: 'Void',
  discount: 'Discount',
  rate_override: 'Rate override',
  day_reopen: 'Reopen a closed day',
} satisfies Record<Approval['kind'], string>;

export const APPROVAL_KINDS = [
  'refund',
  'void',
  'discount',
  'rate_override',
  'day_reopen',
] as const satisfies readonly Approval['kind'][];

export const APPROVAL_STATUSES = [
  'pending',
  'processing',
  'approved',
  'rejected',
] as const satisfies readonly Approval['status'][];

/** What a request asks for, in the member's language. */
export const useKindName = () => {
  const { t } = useTranslation('pms');

  return (kind: Approval['kind']) => t(`approval-${kind}`, KINDS[kind]);
};
