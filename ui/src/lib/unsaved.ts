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
    [...data].map(([name, value]) => [name, typeof value === 'string' ? value : value.name]),
  );

/**
 * A native form's edits: its fields now against the fields when the member first touched it.
 * A date, select or picker keeps its value in a hidden input, so it counts like a typed one;
 * a picker that fills itself in before the member touches the form does not.
 */
export const watchedForm = (read: () => FormData) => {
  let start: string | null = null;

  return {
    touch: () => {
      start ??= valuesOf(read());
    },
    settle: () => {
      start = null;
    },
    unsaved: () => start !== null && valuesOf(read()) !== start,
  };
};

/** A form that keeps its values in state (react-hook-form's `isDirty`, a draft) says itself. */
export const useUnsaved = (dirty: boolean) => {
  const id = useId();

  useEffect(() => registerUnsaved(id, () => dirty), [id, dirty]);
};

/**
 * Registers a native `<form>`: spread `props` on it, call `settle` once it is sent or cancelled
 * and `reset` to put its fields back.
 */
export const useUnsavedForm = () => {
  const id = useId();

  const [form] = useState(() => {
    // The form is the element the member first touches, so no ref is read during render.
    let element: HTMLFormElement | undefined;
    const watched = watchedForm(() => new FormData(element));

    const touch = (event: { currentTarget: HTMLFormElement }) => {
      element = event.currentTarget;
      watched.touch();
    };

    return { ...watched, touch, reset: () => element?.reset() };
  });

  useEffect(() => registerUnsaved(id, form.unsaved), [id, form]);

  return {
    props: { onPointerDownCapture: form.touch, onKeyDownCapture: form.touch },
    settle: form.settle,
    reset: form.reset,
  };
};
