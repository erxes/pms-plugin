import { useTranslation } from 'react-i18next';
import { PickerField } from '~/components/PickerField.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { GuestList } from './components/GuestList.tsx';
import type { GuestFieldProps } from './types/picker.ts';
import { guestPickLabel } from './utils/guestPickLabel.ts';

export const GuestField = ({
  label,
  value,
  onChange,
  noneLabel,
  existingOnly,
  placeholder,
}: GuestFieldProps) => {
  const { t } = useTranslation('pms');

  return (
    <PickerField
      label={label}
      icon={FIELD_ICONS.guests}
      shown={guestPickLabel(value, t('New guest'))}
      placeholder={placeholder ?? noneLabel ?? t('Pick a guest')}
      hint={value || existingOnly ? undefined : t('guest-hint', 'Search guests, or add a new one')}
    >
      {(close) => (
        <GuestList
          value={value}
          noneLabel={noneLabel}
          existingOnly={existingOnly}
          onPick={(pick) => {
            onChange(pick);
            close();
          }}
        />
      )}
    </PickerField>
  );
};
