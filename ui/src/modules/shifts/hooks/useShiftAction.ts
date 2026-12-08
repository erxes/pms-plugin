import { useOpenRecord } from 'erxes-ui';
import { useAtom, useSetAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { RECORDS } from '~/lib/records.ts';
import { shiftActionState } from '@/shifts/states/shiftAction.ts';
import type { ShiftAction } from '@/shifts/types.ts';

/** Opens a shift's panel straight onto counting cash in or out, or closing it. */
export const useOpenShiftAction = () => {
  const { open } = useOpenRecord();
  const request = useSetAtom(shiftActionState);

  return (shiftId: string, action: ShiftAction) => {
    request({ shiftId, action });
    open({ contentType: RECORDS.shift.type, contentId: shiftId, tab: 'detail' });
  };
};

export const useRequestedShiftAction = (shiftId: string) => {
  const [request, setRequest] = useAtom(shiftActionState);
  const match = request?.shiftId === shiftId ? request : null;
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
