import { useOpenRecord } from 'erxes-ui';
import { atom, useAtomValue, useSetAtom, useStore } from 'jotai';
import { useLayoutEffect, useMemo } from 'react';
import { RECORDS } from '~/lib/records.ts';
import type { CashPoint } from '@/folios/types/paymentForm.ts';

const openedFromCheck = atom<string | null>(null);

type Visit = { folioId: string; cashAt: CashPoint };

const visits = atom<Visit[]>([]);

const pointOf = (open: Visit[], folioId: string): CashPoint =>
  open.findLast((visit) => visit.folioId === folioId)?.cashAt ?? 'reception';

/** The cashier opening a folio from the restaurant check is working at the restaurant till. */
export const useOpenCheckFolio = () => {
  const { open } = useOpenRecord();
  const request = useSetAtom(openedFromCheck);

  return (folioId: string) => {
    request(folioId);
    open({ contentType: RECORDS.folio.type, contentId: folioId, tab: 'detail' });
  };
};

/** The record title stays mounted across its tabs. Each open panel remembers which till opened it. */
export const useFolioVisit = (folioId: string) => {
  const store = useStore();

  const visit = useMemo<Visit>(
    () => ({
      folioId,
      cashAt:
        store.get(openedFromCheck) === folioId ? 'restaurant' : pointOf(store.get(visits), folioId),
    }),
    [folioId, store],
  );

  useLayoutEffect(() => {
    if (visit.cashAt === 'restaurant')
      store.set(openedFromCheck, (requested) => (requested === folioId ? null : requested));
    store.set(visits, (open) => [...open, visit]);

    return () => store.set(visits, (open) => open.filter((entry) => entry !== visit));
  }, [folioId, store, visit]);
};

export const useFolioCashPoint = (folioId: string): CashPoint =>
  pointOf(useAtomValue(visits), folioId);
