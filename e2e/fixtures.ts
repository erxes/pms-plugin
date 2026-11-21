import { AxeBuilder } from '@axe-core/playwright';
import { CORE_API_PREFIX, coreContract } from '@erxes/core-contract';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import type { Client } from '@pms/api';
import {
  test as base,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { NIGHT, OWNER, RATE_PLAN, ROOM_TYPE } from './owner.ts';

export const OWNER_STATE = resolve(import.meta.dirname, 'test-results/.auth/owner.json');

/** The organisation's website API key, made once by the setup project: making one ends the last. */
export const WEBSITE_KEY = resolve(import.meta.dirname, 'test-results/.auth/website-key');

/** Where this host reaches the plugin: `pluginURL` in playwright.config.ts. */
export interface PluginOptions {
  pluginURL: string;
}

/** Playwright's request context as `fetch`, so calls share the page's session cookie. */
const fetchWith =
  (request: APIRequestContext, headers: Record<string, string>) =>
  async (url: string, init: { method: string; headers: Headers; body?: ArrayBuffer }) => {
    const response = await request.fetch(url, {
      method: init.method,
      headers: { ...Object.fromEntries(init.headers), ...headers },
      data: init.body ? Buffer.from(init.body) : undefined,
    });

    // A 204 must have no body at all, not an empty one.
    const body = await response.text();

    return new Response(body || null, { status: response.status(), headers: response.headers() });
  };

/**
 * Core's typed client. Writes carry the header browsers send, which core's CSRF check reads.
 */
export const coreClient = (request: APIRequestContext, baseURL: string | undefined) => {
  const send = fetchWith(request, { 'sec-fetch-site': 'same-origin' });

  const client: ContractRouterClient<typeof coreContract> = createORPCClient(
    new OpenAPILink(coreContract, {
      url: `${baseURL ?? ''}${CORE_API_PREFIX}`,
      fetch: async (call) =>
        send(call.url, {
          method: call.method,
          headers: call.headers,
          body: call.body ? await call.arrayBuffer() : undefined,
        }),
    }),
  );

  return client;
};

/**
 * The plugin's typed client as the signed-in member: core issues the session token,
 * as it does for the plugin's UI.
 */
export const pluginClient = async (
  request: APIRequestContext,
  baseURL: string | undefined,
  pluginURL: string,
) => {
  const { token } = await coreClient(request, baseURL).plugins.session({ name: 'pms' });
  const send = fetchWith(request, { authorization: `Bearer ${token}` });

  const client: Client = createORPCClient(
    new RPCLink({
      url: `${pluginURL}/api/rpc`,
      fetch: async (call) =>
        send(call.url, {
          method: call.method,
          headers: call.headers,
          body: call.method === 'GET' ? undefined : await call.arrayBuffer(),
        }),
    }),
  );

  return client;
};

/**
 * Waits for the animations that end, such as a dialog fading in: colours and visibility
 * are checked at rest. Spinners and pulses loop forever, so they are not waited for.
 */
const settled = (page: Page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getTiming().iterations === Infinity,
      ),
  );

/**
 * Fails on serious or critical axe violations on the page as it is now, listing
 * each rule with the elements that break it.
 */
export const expectAccessible = async (page: Page) => {
  await settled(page);

  // erxes-ui's tabs and lists move by script after the data arrives, which getAnimations()
  // can't see, so the check runs again until the page has settled.
  // A full scan can take over 30 seconds on a busy runner.
  await expect(async () => {
    // Core's top bar is core's to fix: its notification count fails colour contrast.
    const { violations } = await new AxeBuilder({ page })
      .exclude('header:not(main header)')
      .analyze();

    const blocking = violations
      .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      .map(
        (violation) =>
          `${violation.id} (${violation.impact}): ${violation.help}\n${violation.nodes
            .map((node) => `  ${node.target.join(' ')}\n    ${node.html.slice(0, 200)}`)
            .join('\n')}`,
      );

    expect(blocking, `axe on ${page.url()}`).toEqual([]);
  }).toPass({ timeout: 60_000 });
};

/**
 * What a Mongolian page keeps in Latin letters: codes in capitals (MNT, STD, RS-000001),
 * time zones, web and email addresses, the website key's ends and a few names.
 */
const KEPT =
  /\b[A-Z][A-Z0-9-]*\b|\b[A-Z][a-z]+\/[A-Za-z_]+\b|https?:\/\/\S+|\S+@\S+\.\w+|\bsk_\S+|\b(RevPAR|eBarimt|QPay|erxes)\b/g;

// Core appends this key chord to its translated record panel label.
const PANEL_SHORTCUT = / \(Ctrl\/⌘ \+ Shift \+ Enter\)$/u;

/**
 * English that core or erxes-ui shows inside the plugin's area, which the plugin can't
 * translate. Each is a core gap in the PR's report; remove a line when core fixes it.
 */
const CORE_ENGLISH = [
  // erxes-ui's AppLayout buttons, breadcrumb, and its table's column and row menus.
  /^(Collapse|Expand|Resize) sidebar$/,
  /^breadcrumb$/,
  /^(Columns|More)$/,
  // web's side panel: its tab list, and the title of a record not saved yet.
  /^Record navigation$/,
  /^New [a-z ]+$/,
  // erxes-ui's pickers: the suggestion list, and the date picker's calendar.
  /^Suggestions$/,
  /^Go to the (Previous|Next) Month$/,
  /^Navigation bar$/,
  /^(January|February|March|April|May|June|July|August|September|October|November|December)( \d{4})?$/,
  /^(Su|Mo|Tu|We|Th|Fr|Sa)$/,
];

/** Core's built-in role names (or their keys, until core's list loads), English in core too. */
const CORE_WORDS = /\b(Owner|Admin|Member)\b/gi;

/** The signed-in member's name: data the member typed, which pickers and timelines show. */
const MEMBER = new RegExp(`\\b(${OWNER.firstName}|${OWNER.lastName})\\b`, 'g');

/** Visible text, placeholders and labels under `root`. */
const textsOf = (area: Locator) =>
  area.evaluate((root) => {
    const found: { element: Element; text: string }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement) {
        found.push({ element: node.parentElement, text: node.textContent ?? '' });
      }
    }

    for (const element of root.querySelectorAll('[placeholder], [aria-label], [title]')) {
      for (const name of ['placeholder', 'aria-label', 'title']) {
        found.push({ element, text: element.getAttribute(name) ?? '' });
      }
    }

    const shown = found.filter(
      ({ element, text }) =>
        text.trim() &&
        element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        !element.closest('[aria-hidden="true"], [id^="DndDescribedBy"], [id^="DndLiveRegion"]'),
    );

    return [...new Set(shown.map(({ text }) => text.trim()))];
  });

/**
 * Fails on any English word a Mongolian member sees, apart from core's own: on the whole
 * of web's main area (the plugin's pages and panels), or only in `target` when it is a
 * part of the page.
 */
export const expectMongolian = async (target: Page | Locator) => {
  const root = 'goto' in target ? target.locator('main') : target;

  await settled(root.page());

  const english = (await textsOf(root)).filter(
    (text) =>
      /[A-Za-z]{3,}/.test(
        text
          .replace(PANEL_SHORTCUT, '')
          .replaceAll(KEPT, '')
          .replaceAll(CORE_WORDS, '')
          .replaceAll(MEMBER, ''),
      ) && !CORE_ENGLISH.some((pattern) => pattern.test(text)),
  );

  expect(english, `English on ${root.page().url()}`).toEqual([]);
};

/** What the browser reports going wrong: uncaught errors, console errors and warnings, failed calls. */
const watch = (page: Page, problems: string[]) => {
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      problems.push(`console ${message.type()}: ${message.text()}`);
    }
  });
  page.on('requestfailed', (request) => {
    // A query cancelled by leaving the page is not a failure.
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') {
      problems.push(`failed: ${request.method()} ${request.url()} ${request.failure()?.errorText}`);
    }
  });
  page.on('response', (response) => {
    if (response.status() >= 500) {
      problems.push(`${response.status()}: ${response.request().method()} ${response.url()}`);
    }
  });
};

/**
 * Takes out of `problems` the console line the browser writes for a call answered `status`, for a
 * spec that makes the API refuse on purpose. It must be there: the refusal is what is tested.
 */
export const expectRefused = (problems: string[], status: number) => {
  const line = `console error: Failed to load resource: the server responded with a status of ${status} `;
  const kept = problems.filter((problem) => !problem.startsWith(line));

  expect(problems.length - kept.length, `the browser saw a ${status}`).toBeGreaterThan(0);
  problems.splice(0, problems.length, ...kept);
};

/**
 * A property of the spec's own, with three rooms and an active rate plan, so specs that
 * book, block or move rooms never meet each other. The UI opens on it.
 */
const newHotel = async (pms: Client) => {
  // Digits, so a page's text stays free of Latin letters.
  const tag = String(randomInt(100_000, 1_000_000));

  const property = await pms.property.create({
    code: `H${tag}`,
    name: `Буудал ${tag}`,
    timezone: 'Asia/Ulaanbaatar',
    currency: 'MNT',
  });

  const roomType = await pms.roomType.create({ propertyId: property.id, ...ROOM_TYPE });
  const rooms = [];

  for (const number of ['201', '202', '203']) {
    rooms.push(await pms.room.create({ propertyId: property.id, roomTypeId: roomType.id, number }));
  }

  const plan = await pms.ratePlan.create({ propertyId: property.id, ...RATE_PLAN });

  await pms.rate.create({ ratePlanId: plan.id, roomTypeId: roomType.id, amount: NIGHT });
  await pms.ratePlan.setStatus({ id: plan.id, status: 'active' });

  return { property, roomType, rooms, plan };
};

export type Hotel = Awaited<ReturnType<typeof newHotel>>;

export const test = base.extend<
  { api: ReturnType<typeof coreClient>; pms: Client; hotel: Hotel; errors: string[] },
  PluginOptions
>({
  pluginURL: ['http://localhost:3399', { option: true, scope: 'worker' }],
  api: async ({ page, baseURL }, use) => {
    await use(coreClient(page.request, baseURL));
  },
  pms: async ({ page, baseURL, pluginURL }, use) => {
    await use(await pluginClient(page.request, baseURL, pluginURL));
  },
  hotel: async ({ page, pms }, use) => {
    const hotel = await newHotel(pms);

    // The property the UI shows first, as if the desk had picked it.
    await page.addInitScript((id) => {
      localStorage.setItem('erxes:pms:property', JSON.stringify(id));
    }, hotel.property.id);
    await use(hotel);
  },
  // Every spec watches the browser: one that ends with any problem fails.
  errors: [
    async ({ page }, use) => {
      const problems: string[] = [];

      watch(page, problems);
      await use(problems);
      expect(problems, 'the browser reported problems').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
