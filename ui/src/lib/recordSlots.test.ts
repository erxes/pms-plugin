import { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { registerConfigWords } from '~/configWords.ts';
import { SERVICE_RECORDS } from '~/modules/services/records/serviceRecords.ts';
import { descriptionTab, slot } from './slot.ts';

const { addResourceBundle, getI18n } = vi.hoisted(() => {
  const addBundle =
    vi.fn<
      (
        language: string,
        namespace: string,
        text: Record<string, string>,
        deep: boolean,
        overwrite: boolean,
      ) => void
    >();

  return {
    addResourceBundle: addBundle,
    getI18n: vi.fn<() => { addResourceBundle: typeof addBundle } | undefined>(),
  };
});

vi.mock('react-i18next', () => ({ getI18n }));

vi.mock('~/orpc.ts', () => ({ PLUGIN: 'pms' }));

beforeEach(() => {
  addResourceBundle.mockClear();
  getI18n.mockReset();
  getI18n.mockReturnValue({ addResourceBundle });
});

describe('PMS record panels', () => {
  it('registers the plugin name and the service tab labels before opening a panel', () => {
    registerConfigWords();

    expect(addResourceBundle).toHaveBeenCalledWith(
      'en',
      'pms',
      expect.objectContaining({ Pms: 'PMS' }),
      true,
      false,
    );
    expect(addResourceBundle).toHaveBeenCalledWith(
      'mn',
      'pms',
      expect.objectContaining({ Pms: 'PMS' }),
      true,
      false,
    );
    expect(addResourceBundle).toHaveBeenCalledWith(
      'mn',
      'pms',
      expect.objectContaining({
        Hours: 'Цагийн хуваарь',
        Description: 'Тайлбар',
        Orders: 'Захиалга',
      }),
      true,
      false,
    );

    const mongolian = addResourceBundle.mock.calls
      .filter(([language, namespace]) => language === 'mn' && namespace === 'pms')
      .flatMap(([, , labels]) => Object.values(labels));

    expect(mongolian.every((label) => label.trim().length > 0)).toBe(true);

    getI18n.mockReturnValue(undefined);
    expect(registerConfigWords).not.toThrow();
  });

  it('loads the selected panel component and the Mongolian labels when opened', async () => {
    let loads = 0;

    const Panel = slot(
      async () => {
        loads += 1;

        return { Detail: () => 'Room 101', Title: () => 'Room' };
      },
      ({ Detail }) => Detail,
    );

    expect(loads).toBe(0);

    const page = await renderToReadableStream(createElement(Panel));

    await expect(new Response(page).text()).resolves.toBe('Room 101');
    expect(loads).toBe(1);
    expect(addResourceBundle).toHaveBeenCalledWith(
      'mn',
      'pms',
      expect.objectContaining({ Description: 'Тайлбар', 'Room held': 'Өрөө түр барьсан' }),
      true,
      true,
    );
  });

  it('shows the description on full pages and links both service records to their pages', () => {
    const tab = descriptionTab(
      async () => ({ Detail: () => 'Details' }),
      ({ Detail }) => Detail,
    );

    const [service, order] = SERVICE_RECORDS;

    expect(tab).toMatchObject({ value: 'description', label: 'Description', expandedOnly: true });
    expect(service).toMatchObject({ contentType: 'pms:service', title: 'Service' });
    expect(service?.detailPath?.('spa/west')).toBe('/pms/services/spa%2Fwest');
    expect(service?.tabs?.map(({ value }) => value)).toEqual([
      'description',
      'translations',
      'hours',
      'orders',
    ]);
    expect(order).toMatchObject({
      contentType: 'pms:service_order',
      title: 'Service order',
      activity: 'pms.service_order',
    });
    expect(order?.detailPath?.('order/123')).toBe('/pms/service-orders/order%2F123');
  });
});
