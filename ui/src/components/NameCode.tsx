import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { codeOf } from '~/lib/nameCode.ts';
import { RowInput } from './Panel.tsx';

const NewNameCode = ({
  initialName,
  onNameChange,
}: {
  initialName?: string;
  onNameChange?: (name: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const [name, setName] = useState(initialName ?? '');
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
        onChange={(event) => {
          setName(event.target.value);
          onNameChange?.(event.target.value);
        }}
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

/** Name and Code rows; a new record's Code follows its Name, and `onNameChange` hears it. */
export const RowsNameCode = ({
  name,
  code,
  onNameChange,
}: {
  name?: string;
  code?: string;
  onNameChange?: (name: string) => void;
}) => {
  const { t } = useTranslation('pms');

  if (code === undefined) return <NewNameCode initialName={name} onNameChange={onNameChange} />;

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
