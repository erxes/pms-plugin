import { atom, useAtom, useSetAtom } from 'jotai';
import { useEffect } from 'react';

/** The dish or drink just added to an outlet's menu, which its menu marks until it closes. */
const addedItem = atom<string | null>(null);

/** Notes the item a draft added, for the outlet's menu it returns to. */
export const useNoteAddedItem = () => useSetAtom(addedItem);

/** The item just added, while the menu showing it is open. */
export const useAddedItem = () => {
  const [added, setAdded] = useAtom(addedItem);

  useEffect(() => () => setAdded(null), [setAdded]);

  return added;
};
