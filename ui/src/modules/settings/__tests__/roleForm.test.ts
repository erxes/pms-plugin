import { orpc as core } from '@erxes/core-contract/client';
import { QueryClient } from '@tanstack/react-query';
import type * as Ui from 'erxes-ui';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { orpc } from '~/orpc.ts';
import { paint } from '~/test/page.ts';
import { RoleDetail, RoleNew } from '@/settings/components/roles/RolePanel.tsx';

vi.mock('react-i18next', () => import('~/test/i18n.ts'));

vi.mock('erxes-ui', async (load) => ({
  ...(await load<typeof Ui>()),
  // Core's formatter reads the language core's i18n sets.
  useFormat: () => ({ date: String, dateTime: String, number: String }),
}));

vi.mock('~/orpc.ts', () => import('~/test/orpc.ts'));

const cacheWith = (catalog: boolean) => {
  const cache = new QueryClient();

  cache.setQueryData(orpc.role.list.queryKey(), {
    items: [
      {
        id: 'role-1',
        name: 'Night auditor',
        description: '',
        presetKey: null,
        permissions: ['pms.day.close'],
      },
    ],
  });

  if (catalog) cache.setQueryData(core.roles.permissions.queryKey(), { data: [] });

  return cache;
};

const detail = createElement(RoleDetail, { contentType: 'pms:role', contentId: 'role-1' });

const added = createElement(RoleNew, { defaults: {}, onCreated: () => {}, onCancel: () => {} });

describe("a role's form", () => {
  it('cannot be saved before the rights it lists are known', () => {
    expect(paint(cacheWith(false), detail)).not.toContain('type="submit"');
    expect(paint(cacheWith(false), added)).not.toContain('type="submit"');
  });

  it('can be saved once they are', () => {
    expect(paint(cacheWith(true), detail)).toContain('type="submit"');
    expect(paint(cacheWith(true), added)).toContain('type="submit"');
  });
});
