import { ORPCError } from '@orpc/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { optionalNumber, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { requestedStart } from '@/services/utils/serviceOrder.ts';
import type { OrderDraft, OrderStay } from '@/services/types/orders.ts';

/**
 * What can be ordered: the menu of the guest's property, and every property's until a guest
 * is picked, so the desk sees what there is before it asks who it is for.
 */
const useMenu = (stay: OrderStay | undefined) => {
  const { properties } = useProperty();
  const input = { propertyId: stay?.propertyId, active: true };
  const menu = useQuery(orpc.service.list.queryOptions({ input }));
  const lines = menu.data ?? [];
  const several = !stay && properties.length > 1;

  const nameOf = (line: (typeof lines)[number]) => {
    const property = properties.find((candidate) => candidate.id === line.propertyId)?.name;

    return several && property ? `${line.name} · ${property}` : line.name;
  };

  return { menu, lines, names: Object.fromEntries(lines.map((line) => [line.id, nameOf(line)])) };
};

export const useOrderForm = (stay: OrderStay | undefined, onCreated: OrderDraft['onCreated']) => {
  const { menu, lines, names } = useMenu(stay);
  // A service picked before the guest stays picked when their property sells it.
  const [serviceId, setServiceId] = useState('');
  const service = lines.find((line) => line.id === serviceId);

  const [quantity, setQuantity] = useState(1);
  const validQuantity = Number.isInteger(quantity) && quantity >= 1 && quantity <= 99;
  const client = useQueryClient();

  const quote = useQuery(
    orpc.service.quote.queryOptions({
      input: { id: service?.id ?? '', quantity },
      enabled: Boolean(service) && validQuantity,
    }),
  );

  const create = useMutation(
    orpc.serviceOrder.create.mutationOptions({
      ...useAfterSave((order) => onCreated(order.id)),
      onError: (error) => {
        if (error instanceof ORPCError && error.code === 'PRICE_CHANGED')
          void client.invalidateQueries({ queryKey: orpc.service.quote.key() });
      },
    }),
  );

  const [asked, setAsked] = useState(false);
  const [timeError, setTimeError] = useState(false);

  const save = (form: FormData) => {
    setAsked(true);

    if (!stay || !service || !quote.data || !validQuantity || quote.isFetching) return;

    const local = text(form, 'wantedAt');
    const wantedAt = local ? requestedStart(local, service.timezone) : null;
    setTimeError(Boolean(local && !wantedAt));

    if (local && !wantedAt) return;

    create.mutate({
      reservationId: stay.id,
      serviceId: text(form, 'serviceId'),
      quantity,
      expectedUnitPrice: quote.data.unitPrice,
      wantedAt,
      durationMinutes: optionalNumber(form, 'durationMinutes'),
      note: text(form, 'note'),
    });
  };

  return {
    menu,
    lines,
    names,
    serviceId,
    setServiceId,
    service,
    create,
    asked,
    timeError,
    save,
    quantity,
    setQuantity,
    quote,
  };
};
