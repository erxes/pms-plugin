import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { AuditEntry } from './changeLines.ts';

/** The kind of record in Mongolian, then the name people call it by: «Захиалга RS-000012». */
export const AuditRecord = ({
  entry,
}: {
  entry: Pick<AuditEntry, 'recordType' | 'recordName'>;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  const name =
    entry.recordType === 'day_close' && entry.recordName
      ? format.date(`${entry.recordName}T00:00:00`)
      : entry.recordName;

  return (
    <span className="flex flex-col">
      <span className="text-muted-foreground">
        {t(`audit-record-${entry.recordType}`, entry.recordType)}
      </span>
      {name && <span className="font-medium">{name}</span>}
    </span>
  );
};
