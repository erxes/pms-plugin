/**
 * Forms with changes not yet saved, so a property switch can ask before it drops them. Each
 * form registers under its own id and clears itself when saved or closed.
 */
const dirtyForms = new Set<string>();

export const registerUnsaved = (id: string, dirty: boolean): void => {
  if (dirty) dirtyForms.add(id);
  else dirtyForms.delete(id);
};

export const hasUnsaved = (): boolean => dirtyForms.size > 0;

export const clearUnsaved = (): void => dirtyForms.clear();
