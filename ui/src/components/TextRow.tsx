import type { Icon } from '@tabler/icons-react';
import { PanelField, TextField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** A text value edited in place and saved when left; read-only when `onSave` is null. */
export const TextRow = ({
  label,
  icon,
  value,
  required,
  onSave,
}: {
  label: string;
  icon: Icon;
  value: string;
  required?: boolean;
  onSave: ((value: string) => void) | null;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PanelField label={label} icon={icon} placeholder={value ? undefined : t('Empty')}>
      {onSave ? (
        <TextField
          variant="field"
          value={value}
          onSave={(next) => {
            const trimmed = next.trim();

            if (trimmed === value || (required && !trimmed)) return;

            onSave(trimmed);
          }}
        />
      ) : (
        <span className="flex min-h-7 items-center px-2">{value}</span>
      )}
    </PanelField>
  );
};
