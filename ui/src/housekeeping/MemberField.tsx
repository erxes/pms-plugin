import { memberQueries } from '@erxes/core-contract/client';
import { SelectMember } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Field } from '../components/Page.tsx';

export const MemberField = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();

  return (
    <Field label={label} htmlFor={id}>
      <SelectMember.Field
        id={id}
        value={value}
        onValueChange={onChange}
        members={memberQueries}
        placeholder={t('Nobody')}
        noneLabel={t('Nobody')}
      />
    </Field>
  );
};
