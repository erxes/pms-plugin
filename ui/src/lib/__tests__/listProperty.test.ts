import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { usePropertyListParams } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { paint } from '~/test/page.ts';

vi.mock('react-i18next', () => import('~/test/i18n.ts'));

vi.mock('~/orpc.ts', () => import('~/test/orpc.ts'));

const List = () => {
  const { filters, ready, scopeError } = usePropertyListParams();

  return `${ready ? 'lists' : 'waits'} [${filters.propertyId}] ${scopeError?.message ?? ''}`;
};

const listFor = (propertyId: string | null) => {
  const cache = new QueryClient();

  cache.setQueryData(orpc.settings.me.queryKey(), {
    orgId: 'org-1',
    userId: 'cashier-1',
    permissions: ['pms.check.view', 'pms.check.work'],
    readOnly: false,
    mtoConnected: false,
    outletIds: null,
    properties: { all: false, propertyId },
  });

  return paint(cache, createElement(List));
};

describe('the property a list page shows', () => {
  it('is the workplace of a member who may not see the property list', () => {
    expect(listFor('hotel-1').trim()).toBe('lists [hotel-1]');
  });

  it('is none for such a member with no workplace, and the page says why', () => {
    expect(listFor(null)).toBe('waits [] You do not work in a property yet');
  });
});
