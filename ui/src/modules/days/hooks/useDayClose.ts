import { partialMatchKey, skipToken, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { orpc } from '~/orpc.ts';
import { auditGroups, type ExceptionKind } from '@/days/utils/auditGroups.ts';

/**
 * The day close of a property: the day picked, its audit, the exceptions ticked on it and whether
 * the reopen form is open. The page header and body share it, so each piece of state carries the
 * property and day it belongs to and falls back when the member moves to another.
 */
export const useDayClose = (propertyId: string | undefined) => {
  const [picked, setPicked] = useState<{ propertyId: string; day: string }>();
  const [ticked, setTicked] = useState<{ key: string; kinds: ExceptionKind[] }>();
  const [reopening, setReopening] = useState<string | null>(null);

  const day = picked && picked.propertyId === propertyId ? picked.day : undefined;

  const audit = useQuery({
    ...orpc.day.audit.queryOptions({ input: propertyId ? { propertyId, day } : skipToken }),
    // Keeps the last day on screen while the next loads, but never another property's.
    placeholderData: (previous, query) =>
      query &&
      propertyId &&
      partialMatchKey(query.queryKey, orpc.day.audit.key({ input: { propertyId } }))
        ? previous
        : undefined,
  });

  const data = audit.data;
  const key = data ? `${propertyId}:${data.day}` : '';
  const kinds = ticked && ticked.key === key ? ticked.kinds : [];
  const groups = data ? auditGroups(data.checks, data.exceptions, kinds) : null;

  const pick = (next: string) => {
    if (propertyId) setPicked({ propertyId, day: next });
  };

  const tick = (kind: ExceptionKind, on: boolean) =>
    setTicked({
      key,
      kinds: on
        ? [...kinds.filter((each) => each !== kind), kind]
        : kinds.filter((each) => each !== kind),
    });

  return {
    audit,
    groups,
    ticked: kinds,
    pick,
    tick,
    reopening: data?.close ? reopening === data.close.id : false,
    setReopening: (on: boolean) => setReopening(on && data?.close ? data.close.id : null),
  };
};

export type DayClose = ReturnType<typeof useDayClose>;
