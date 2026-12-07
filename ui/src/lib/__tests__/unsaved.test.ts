import { describe, expect, it } from 'vite-plus/test';
import { hasUnsaved, registerUnsaved, watchedForm } from '~/lib/unsaved.ts';

/** A form's fields as the browser reads them; a date picker writes its hidden input. */
const fields = (from: string) => {
  const data = new FormData();

  data.set('name', 'Weekend');
  data.set('from', from);

  return data;
};

describe('unsaved edits', () => {
  it('a form is unsaved until it is closed', () => {
    let dirty = true;
    const leave = registerUnsaved('settings-form', () => dirty);

    expect(hasUnsaved()).toBe(true);
    dirty = false;
    expect(hasUnsaved()).toBe(false);
    dirty = true;
    leave();
    expect(hasUnsaved()).toBe(false);
  });

  it('a date changed in a hidden input counts as an edit', () => {
    let from = '2026-12-01';
    const form = watchedForm(() => fields(from));
    const leave = registerUnsaved('restriction-form', form.unsaved);

    form.touch();
    expect(hasUnsaved()).toBe(false);
    from = '2026-12-05';
    expect(hasUnsaved()).toBe(true);
    form.settle();
    expect(hasUnsaved()).toBe(false);
    leave();
  });

  it('accepts the submitted fields without discarding an edit made while saving', () => {
    let day = '2026-12-01';
    const form = watchedForm(() => fields(day));

    form.touch();
    day = '2026-12-05';
    const submitted = fields(day);
    day = '2026-12-06';
    form.settle(submitted);
    expect(form.unsaved()).toBe(true);
    day = '2026-12-05';
    expect(form.unsaved()).toBe(false);
  });

  it('a picker that fills itself in before the member touches the form is not an edit', () => {
    let from = '';
    const form = watchedForm(() => fields(from));
    const leave = registerUnsaved('wizard-form', form.unsaved);

    from = '2026-12-01';
    expect(hasUnsaved()).toBe(false);
    form.touch();
    expect(hasUnsaved()).toBe(false);
    leave();
  });
});
