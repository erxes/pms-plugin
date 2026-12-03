import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useService } from '@/services/hooks/menu/useService.ts';
import {
  canCompleteOrder,
  isOpen,
  orderName,
  requestedStart,
} from '@/services/utils/serviceOrder.ts';
import { useServiceOrder } from '@/services/hooks/orders/useServiceOrder.ts';

// Core supplies the live RPC client in the browser. Exercise React Query with a local cache.
const queryFor = vi.hoisted(() => (record: string) => ({
  queryOptions: ({ input }: { input: { id: string } }) => ({
    queryKey: [record, input.id],
  }),
}));

vi.mock('~/orpc.ts', () => ({
  orpc: { service: { get: queryFor('service') }, serviceOrder: { get: queryFor('order') } },
}));

const ServiceAndOrder = ({ id }: { id: string }) => {
  const menu = useService(id);
  const order = useServiceOrder('123');

  return createElement('p', null, `${menu.data?.name} / ${order.data?.name}`);
};

describe('service orders at the desk', () => {
  it('uses the hotel time zone, including dates that cross a day in UTC', () => {
    expect(requestedStart('2026-11-22T02:15', 'Asia/Ulaanbaatar')).toEqual(
      new Date('2026-11-21T18:15:00Z'),
    );
    expect(requestedStart('2024-02-29T16:45', 'America/New_York')).toEqual(
      new Date('2024-02-29T21:45:00Z'),
    );
    expect(requestedStart('2026-03-08T02:30', 'America/New_York')).toBeNull();
    expect(requestedStart('2026-02-30T14:00', 'Asia/Ulaanbaatar')).toBeNull();
  });

  it('shows quantity when needed and keeps orders open until delivered or cancelled', () => {
    expect(orderName({ name: 'Massage', quantity: 1 })).toBe('Massage');
    expect(orderName({ name: 'Massage', quantity: 12 })).toBe('Massage ×12');
    expect(isOpen({ status: 'requested' })).toBe(true);
    expect(isOpen({ status: 'accepted' })).toBe(true);
    expect(isOpen({ status: 'ready' })).toBe(true);
    expect(isOpen({ status: 'done' })).toBe(false);
    expect(isOpen({ status: 'cancelled' })).toBe(false);
  });

  it('offers delivery of a routed order when the kitchen marks it ready', () => {
    expect(canCompleteOrder({ status: 'accepted', kitchenOutletId: 'kitchen' })).toBe(false);
    expect(canCompleteOrder({ status: 'ready', kitchenOutletId: 'kitchen' })).toBe(true);
    expect(canCompleteOrder({ status: 'done', kitchenOutletId: 'kitchen' })).toBe(false);
    expect(canCompleteOrder({ status: 'requested', kitchenOutletId: null })).toBe(true);
  });

  it('loads a menu line and its order from the correct cache records', () => {
    const client = new QueryClient();

    client.setQueryData(['service', 'massage'], { name: 'Massage' });
    client.setQueryData(['order', '123'], { name: 'Guest order' });
    client.setQueryData(['service', 'pool'], { name: 'Pool' });

    const render = (id: string) =>
      renderToStaticMarkup(
        createElement(QueryClientProvider, { client }, createElement(ServiceAndOrder, { id })),
      );

    expect(render('massage')).toContain('Massage / Guest order');
    expect(render('pool')).toContain('Pool / Guest order');
  });
});
