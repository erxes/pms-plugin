import { useTranslation } from 'react-i18next';
import { RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { splitName } from '@/guests/utils/newGuestOf.ts';

export const NewGuestFields = ({ name, prefix = '' }: { name: string; prefix?: string }) => {
  const { t } = useTranslation('pms');
  const seed = splitName(name);

  return (
    <>
      <RowInput
        key={`first-${name}`}
        label={t('First name')}
        icon={FIELD_ICONS.name}
        name={`${prefix}firstName`}
        required
        defaultValue={seed.firstName}
      />
      <RowInput
        key={`last-${name}`}
        label={t('Last name')}
        icon={FIELD_ICONS.name}
        name={`${prefix}lastName`}
        defaultValue={seed.lastName}
      />
      <RowInput
        label={t('Phone')}
        icon={FIELD_ICONS.phone}
        name={`${prefix}phone`}
        type="tel"
        minLength={3}
        maxLength={40}
      />
      <RowInput label={t('Email')} icon={FIELD_ICONS.email} name={`${prefix}email`} type="email" />
    </>
  );
};
