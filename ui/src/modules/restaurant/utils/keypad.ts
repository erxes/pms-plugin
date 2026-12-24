export type KeypadKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '00'
  | 'back'
  | 'clear';

export const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const MAX_DIGITS = 12;

/** The amount a till's keypad shows after one more key: no leading zero, at most twelve digits. */
export const pressKey = (typed: string, key: KeypadKey) => {
  if (key === 'clear') return '';

  if (key === 'back') return typed.slice(0, -1);

  const next = `${typed}${key}`.replace(/^0+/, '');

  return next.replace(/\D/g, '').length > MAX_DIGITS ? typed : next;
};
