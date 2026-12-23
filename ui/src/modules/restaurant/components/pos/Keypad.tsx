import { IconBackspace } from '@tabler/icons-react';
import { Button, usePageHotkey } from 'erxes-ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { DIGITS, type KeypadKey, pressKey } from '@/restaurant/utils/keypad.ts';

const KEYS: KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'back'];

/** The keyboard's keys and the pad's key each presses. */
const HOTKEYS: [string, KeypadKey][] = [
  ...DIGITS.map((digit): [string, KeypadKey] => [digit, digit]),
  ['backspace', 'back'],
  ['delete', 'clear'],
];

/** One keyboard key pressing a pad key: a hook each, so the list of keys stays fixed. */
const Hotkey = ({ hotkey, onPress }: { hotkey: string; onPress: () => void }) => {
  usePageHotkey(hotkey, onPress, { useKey: true });

  return null;
};

/**
 * The till's number pad: digits, 00, ⌫ and C. `value` is the amount in whole tugrik, or the
 * currency's major unit, as typed. A keyboard's digits, Backspace and Delete press it too, but not
 * while a field or a dialog has them.
 */
export const Keypad = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) => {
  const { t } = useTranslation('pms');
  // A shortcut keeps the callback it was bound with: it reads the value as it is now.
  const now = useRef({ value, onChange });

  useEffect(() => {
    now.current = { value, onChange };
  });

  const press = (key: KeypadKey) => now.current.onChange(pressKey(now.current.value, key));

  return (
    <fieldset className="grid grid-cols-3 gap-2">
      <legend className="sr-only">{t('Keypad')}</legend>
      {HOTKEYS.map(([hotkey, key]) => (
        <Hotkey key={hotkey} hotkey={hotkey} onPress={() => press(key)} />
      ))}
      {KEYS.map((key) => (
        <Button
          key={key}
          type="button"
          variant="outline"
          size="lg"
          aria-label={key === 'back' ? t('Delete the last digit') : undefined}
          onClick={() => press(key)}
        >
          {key === 'back' ? <IconBackspace className="size-5" /> : key}
        </Button>
      ))}
      <Button
        type="button"
        variant="secondary"
        className="col-span-3"
        onClick={() => press('clear')}
      >
        {t('pos-keypad-clear', 'C · Clear')}
      </Button>
    </fieldset>
  );
};
