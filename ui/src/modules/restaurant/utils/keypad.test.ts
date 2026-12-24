import { describe, expect, it } from 'vite-plus/test';
import { type KeypadKey, pressKey } from '@/restaurant/utils/keypad.ts';

describe('the till keypad', () => {
  it('types 50 000 as five, then two double zeros', () => {
    const keys: KeypadKey[] = ['5', '00', '00'];
    const typed = keys.reduce((now, key) => pressKey(now, key), '');

    expect(typed).toBe('50000');
  });

  it('drops a leading zero and never starts with one', () => {
    expect(pressKey('', '0')).toBe('');
    expect(pressKey('', '00')).toBe('');
    expect(pressKey('0', '7')).toBe('7');
  });

  it('takes back the last digit, and C clears it all', () => {
    expect(pressKey('23500', 'back')).toBe('2350');
    expect(pressKey('5', 'back')).toBe('');
    expect(pressKey('23500', 'clear')).toBe('');
  });

  it('stops at twelve digits', () => {
    expect(pressKey('999999999999', '9')).toBe('999999999999');
    expect(pressKey('99999999999', '00')).toBe('99999999999');
  });
});
