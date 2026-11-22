import { describe, expect, it } from 'vite-plus/test';
import { contactIdFor } from '@/guests/utils/customerLink.ts';

describe('PMS customer links', () => {
  it('links a known customer when the member can view core contacts', () => {
    expect(contactIdFor('guest-1', ['pms.guest.view', 'contacts.view'])).toBe('guest-1');
  });

  it('does not link a guest when the account has PMS access only', () => {
    expect(contactIdFor('guest-1', ['pms.guest.view'])).toBeNull();
  });

  it('waits for known permissions and a linked customer', () => {
    expect(contactIdFor('guest-1')).toBeNull();
    expect(contactIdFor(null, ['contacts.view'])).toBeNull();
  });
});
