import { useTranslation } from 'react-i18next';
import { usePropertyCurrency } from '~/lib/property.tsx';
import { AUDIT_FIELDS } from '@/audit/fields/index.ts';
import { type AuditEntry, type ChangeLine, changeLines, entryText } from './changeLines.ts';
import { AuditValue, type ValueContext } from './AuditValue.tsx';

const Values = ({ line, context }: { line: ChangeLine; context: ValueContext }) => {
  const { t } = useTranslation('pms');
  const { kind } = line.spec;

  switch (line.show) {
    case 'after':
      return <AuditValue kind={kind} value={line.after} context={context} />;
    case 'before':
      return <AuditValue kind={kind} value={line.before} context={context} />;
    case 'both':
      return (
        <>
          <span className="text-muted-foreground line-through">
            <AuditValue kind={kind} value={line.before} context={context} />
          </span>
          {' → '}
          <AuditValue kind={kind} value={line.after} context={context} />
        </>
      );
    case 'changed':
      return t('audit-changed', 'changed');
  }
};

/**
 * Each field the entry changed, by its Mongolian label: the new values of a created record, the
 * last values of a deleted one, before and after for a change.
 */
export const AuditChanges = ({ entry }: { entry: AuditEntry }) => {
  const { t } = useTranslation('pms');
  const propertyId = entry.propertyId ?? undefined;
  const propertyCurrency = usePropertyCurrency(propertyId);

  const context = {
    rowCurrency: entryText(entry, 'currency'),
    rowSourceType: entryText(entry, 'source_type'),
    propertyCurrency,
    propertyId,
  };

  const lines = changeLines(entry, AUDIT_FIELDS[entry.recordType]);

  if (lines.length === 0) {
    return (
      <span className="text-xs text-muted-foreground">
        {t('audit-nothing-shown', 'Only internal fields changed')}
      </span>
    );
  }

  return (
    <ul className="flex flex-col gap-0.5 py-1 text-xs">
      {lines.map((line) => (
        <li key={line.column}>
          <span className="font-medium text-accent-foreground">{t(line.spec.label)}:</span>{' '}
          <Values line={line} context={context} />
        </li>
      ))}
    </ul>
  );
};
