import { IconShieldCheck } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { slot } from '~/lib/slot.ts';

const approval = () => import('@/approvals/components/ApprovalPanel.tsx');

export const APPROVAL_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.approval.type,
    title: 'Approval request',
    icon: IconShieldCheck,
    detailPath: RECORDS.approval.path,
    Title: slot(approval, (loaded) => loaded.ApprovalTitle),
    Detail: slot(approval, (loaded) => loaded.ApprovalDetail),
  },
];
