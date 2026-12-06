import { describe, expect, it } from 'vite-plus/test';
import { settingsFormKey, settingsHeading } from '@/settings/utils/settingsHeader.ts';

describe('settings header', () => {
  it('settingsHeading names the property', () => {
    expect(settingsHeading('Arrivals', 'Saruul House')).toBe('Arrivals · Saruul House');
  });

  it('settingsFormKey changes with the property', () => {
    expect(settingsFormKey('A', 'arrivals')).not.toBe(settingsFormKey('B', 'arrivals'));
  });
});
