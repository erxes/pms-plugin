import { useOpenRecord } from 'erxes-ui';
import { atom, useAtom, useSetAtom } from 'jotai';
import { useEffect, useState } from 'react';
import type { RECORDS } from '~/lib/records.ts';

type Kind = (typeof RECORDS)[keyof typeof RECORDS];

/** The action a record's panel opens onto next, set by the page that opened it. */
const requestedAction = atom<{ id: string; action: string } | null>(null);

/** Opens a record's panel straight onto one of its actions, such as closing a shift. */
export const useOpenRecordAction = (kind: Kind) => {
  const { open } = useOpenRecord();
  const request = useSetAtom(requestedAction);

  return (id: string, action: string) => {
    request({ id, action });
    open({ contentType: kind.type, contentId: id, tab: 'detail' });
  };
};

/**
 * The action the record `id`'s panel was opened onto, kept until the member closes its form: the
 * request itself is taken at once, so the next panel opens plain.
 */
export const useRequestedAction = (id: string) => {
  const [request, setRequest] = useAtom(requestedAction);
  const match = request?.id === id ? request : null;
  const [selected, setSelected] = useState(match);

  if (match && match !== selected) setSelected(match);

  useEffect(() => {
    if (match) setRequest((current) => (current === match ? null : current));
  }, [match, setRequest]);

  return {
    action: selected?.action,
    clear: () => setSelected(null),
  };
};
