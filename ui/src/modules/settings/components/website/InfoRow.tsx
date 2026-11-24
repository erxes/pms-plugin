import { IconCopy } from '@tabler/icons-react';
import { CopyText } from 'erxes-ui';
import type { ReactNode } from 'react';

/** One fact on the Website API page: its name, its value, and an optional line under it. */
export const InfoRow = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex min-w-0 flex-col gap-1 text-sm">
    <dt className="font-medium">{label}</dt>
    <dd className="flex min-w-0 flex-col items-start gap-1">
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </dd>
  </div>
);

/** A value a developer pastes elsewhere: monospace, copied by clicking it. */
export const Copyable = ({ value }: { value: string }) => (
  <CopyText value={value}>
    <code className="rounded-md border bg-muted px-2 py-1 text-left font-mono text-xs break-all">
      {value}
    </code>
    <IconCopy className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
  </CopyText>
);
