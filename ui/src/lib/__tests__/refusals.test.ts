import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vite-plus/test';
import mn from '~/i18n/mn.json';
import { type Refusal, useRefusalText } from '~/lib/errors.ts';

const translated = new Map<string, string>(Object.entries(mn));

// Core supplies i18n in the browser; the plugin's Mongolian text with its values filled is enough.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values: Record<string, unknown> = {}) =>
      (translated.get(key) ?? key).replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) =>
        String(values[name]),
      ),
  }),
}));

vi.mock('erxes-ui', () => ({
  useFormat: () => ({ date: (value: string) => value.slice(0, 10) }),
}));

const Said = ({ refusal }: { refusal: Refusal }) => useRefusalText()(refusal);

const said = (refusal: Refusal) => renderToStaticMarkup(createElement(Said, { refusal }));

it('names the last closed day when a closed day refuses a change', () => {
  expect(
    said({
      code: 'DAY_CLOSED',
      message: '2026-12-18 is closed; post the correction on a later day',
      data: { closedThrough: '2026-12-19' },
    }),
  ).toBe('Энэ өдрийг өөрчлөх боломжгүй. 2026-12-19 хүртэлх өдрүүд хаагдсан.');
});

it('counts the open reservations when a property in use is archived', () => {
  expect(
    said({ code: 'PROPERTY_IN_USE', message: 'Property in use', data: { reservations: 3 } }),
  ).toBe('Дуусаагүй 3 захиалга байна. Архивлахаас өмнө дуусгах эсвэл цуцална уу.');
});

it('names the plan the organisation is on and the plan to buy when a plan limit refuses', () => {
  expect(
    said({
      code: 'PLAN_LIMIT',
      message: 'Your Free plan holds 3 of these: buy Starter to add more',
      data: { record: 'room_type', max: 3, tier: 'starter', current: 'free' },
    }),
  ).toBe(
    'Танай Free багцад «Өрөөний төрөл» 3 хүртэл нэмнэ. Дахин нэмэхийн тулд Starter багц авна уу.',
  );
});
