import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { codeOf } from '~/lib/nameCode.ts';
import { RowInput } from './Panel.tsx';

const NewNameCode = () => {
  const { t } = useTranslation('pms');
  const [name, setName] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const shown = code ?? codeOf(name);

  return (
    <>
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <RowInput
        label={t('Code')}
        icon={FIELD_ICONS.code}
        name="code"
        required
        maxLength={30}
        value={shown}
        hint={
          code === null && shown
            ? t('code-from-name', 'Made from the name. You can change it.')
            : undefined
        }
        onChange={(event) => setCode(event.target.value)}
      />
    </>
  );
};

export const RowsNameCode = ({ name, code }: { name?: string; code?: string }) => {
  const { t } = useTranslation('pms');

  if (code === undefined) return <NewNameCode />;

  return (
    <>
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        defaultValue={name}
      />
      <RowInput
        label={t('Code')}
        icon={FIELD_ICONS.code}
        name="code"
        required
        maxLength={30}
        defaultValue={code}
      />
    </>
  );
};
