import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RowInput } from './Panel.tsx';

/** Mongolian Cyrillic in Latin letters (MNS 5217), since a code is Latin. */
const LATIN: Partial<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'ye',
  ё: 'yo',
  ж: 'j',
  з: 'z',
  и: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  ө: 'u',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ү: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sh',
  ъ: '',
  ы: 'y',
  ь: 'i',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

const latin = (text: string) =>
  text.toLowerCase().replaceAll(/[а-яёөү]/gu, (letter) => LATIN[letter] ?? letter);

const codeOf = (name: string) => {
  const words = latin(name)
    .normalize('NFKD')
    .replaceAll(/[^A-Za-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);

  const code = words.length > 1 ? words.map((word) => word[0]).join('') : (words[0] ?? '');

  return code.slice(0, 10).toUpperCase();
};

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
