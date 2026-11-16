import { memberQueries } from '@erxes/core-contract/client';
import { MemberLink, PanelFormRow, SelectMember } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';

export const MemberField = ({
  label,
  name,
  defaultValue,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const [value, setValue] = useState(defaultValue ?? null);

  return (
    <PanelFormRow label={label} icon={FIELD_ICONS.member} htmlFor={id}>
      <SelectMember.Field
        id={id}
        value={value}
        onValueChange={setValue}
        members={memberQueries}
        placeholder={t('Nobody')}
        noneLabel={t('Nobody')}
      />
      <input type="hidden" name={name} value={value ?? ''} />
    </PanelFormRow>
  );
};

/** A member as a chip that opens them in core's side panel; "Nobody" with none. */
export const MemberName = ({ id }: { id: string | null }) => {
  const { t } = useTranslation('pms');

  return id ? (
    <MemberLink memberId={id} members={memberQueries} />
  ) : (
    <span className="text-muted-foreground">{t('Nobody')}</span>
  );
};
