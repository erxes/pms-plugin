import { describe, expect, it } from 'vite-plus/test';
import { clearUnsaved, hasUnsaved, registerUnsaved } from '~/lib/unsaved.ts';

describe('unsaved edits', () => {
  it('hasUnsaved reports a dirty form until it is cleared', () => {
    expect(hasUnsaved()).toBe(false);
    registerUnsaved('reservation-form', true);
    registerUnsaved('settings-form', false);
    expect(hasUnsaved()).toBe(true);
    clearUnsaved();
    expect(hasUnsaved()).toBe(false);
  });

  it('a form that is saved or closed is no longer dirty', () => {
    registerUnsaved('room-form', true);
    registerUnsaved('room-form', false);
    expect(hasUnsaved()).toBe(false);
  });
});
