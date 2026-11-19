import type { Icon } from '@tabler/icons-react';
import { PanelField, TextField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailRow } from './Panel.tsx';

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

  if (!onSave) {
    return (
      <DetailRow label={label} icon={icon}>
        {value}
      </DetailRow>
    );
  }

  return (
    <PanelField label={label} icon={icon} placeholder={value ? undefined : t('Empty')}>
      <TextField
        variant="field"
        value={value}
        onSave={(next) => {
          const trimmed = next.trim();

          if (trimmed === value || (required && !trimmed)) return;

          onSave(trimmed);
        }}
      />
    </PanelField>
  );
};
