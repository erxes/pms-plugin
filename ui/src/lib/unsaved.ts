import { useEffect, useId, useState } from 'react';

/**
 * Forms with changes not yet saved, so a property switch can ask before it drops them. Each open
 * form registers how to tell, under its own id, and leaves when it closes.
 */
const openForms = new Map<string, () => boolean>();

/** Adds a form's check; the returned function takes it off again. */
export const registerUnsaved = (id: string, unsaved: () => boolean): (() => void) => {
  openForms.set(id, unsaved);

  return () => {
    openForms.delete(id);
  };
};

export const hasUnsaved = (): boolean => [...openForms.values()].some((unsaved) => unsaved());

const valuesOf = (data: FormData) =>
  JSON.stringify(
    [...data].map(([name, value]) => [name, typeof value === 'string' ? value.trim() : value.name]),
  );

/**
 * A native form's edits: its fields now against the fields when the member first touched it.
 * A date, select or picker keeps its value in a hidden input, so it counts like a typed one;
 * a picker that fills itself in before the member touches the form does not.
 */
export const watchedForm = (read: () => FormData) => {
  let saved = '';
  let touched = false;

  return {
    touch: () => {
      if (!touched) saved = valuesOf(read());
      touched = true;
    },
    // Autofill and assistive input can change a field without a key or pointer event.
    input: () => {
      touched = true;
    },
    settle: (submitted?: FormData) => {
      saved = valuesOf(submitted ?? read());
      touched = submitted !== undefined;
    },
    unsaved: () => {
      const current = valuesOf(read());

      // Pickers can finish loading before the first edit, including an autofill.
      if (!touched) saved = current;

      return current !== saved;
    },
  };
};

/** A form that keeps its values in state (react-hook-form's `isDirty`, a draft) says itself. */
export const useUnsaved = (dirty: boolean) => {
  const id = useId();

  useEffect(() => registerUnsaved(id, () => dirty), [id, dirty]);
};

/**
 * Registers a native form. A confirmed save accepts the submitted fields as the new baseline,
 * so a later edit is still unsaved if it arrived while the request was in flight.
 */
export const useUnsavedForm = (changed = false) => {
  const id = useId();

  const [form] = useState(() => {
    let element: HTMLFormElement | null = null;
    const watched = watchedForm(() => new FormData(element ?? undefined));

    const attach = (node: HTMLFormElement | null) => {
      element = node;

      if (node) watched.settle();
    };

    return { ...watched, attach, element: () => element, reset: () => element?.reset() };
  });

  useEffect(() => registerUnsaved(id, () => changed || form.unsaved()), [id, form, changed]);

  return {
    props: {
      ref: form.attach,
      onPointerDownCapture: form.touch,
      onKeyDownCapture: form.touch,
      onBeforeInputCapture: form.touch,
      onInputCapture: form.input,
      onChangeCapture: form.input,
    },
    element: form.element,
    unsaved: form.unsaved,
    settle: form.settle,
    reset: form.reset,
  };
};
