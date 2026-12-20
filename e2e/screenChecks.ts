import { AxeBuilder } from '@axe-core/playwright';
import { type ConsoleMessage, expect, type Locator, type Page } from '@playwright/test';
import { OWNER } from './owner.ts';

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
    // Core's top bar is core's to fix: its notification count fails colour contrast. A receipt's
    // print frame, and its preview in core's print settings, run no scripts, so axe can't enter
    // them and waits on them for ever; what they show is the tax office's receipt layout. Core's
    // preview scrolls in a box with nothing focusable left once its frame is out: core's to fix.
    const { violations } = await new AxeBuilder({ page })
      .exclude('header:not(main header)')
      .exclude('iframe[sandbox]:not([sandbox~="allow-scripts"])')
      .exclude('.overflow-auto:has(> iframe[sandbox]:not([sandbox~="allow-scripts"]))')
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
 * time zones, web and email addresses (Trip.com, app.channex.io), the website key's ends, a
 * few names and the key chords printed on keyboards (Ctrl+Enter, ⌘Enter).
 */
const KEPT =
  /\b[A-Z][A-Z0-9-]*\b|\b[A-Z][a-z]+\/[A-Za-z_]+\b|https?:\/\/\S+|\S+@\S+\.\w+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|io)\b|\bsk_\S+|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\b(RevPAR|eBarimt|QPay|erxes|Channex|Airbnb|Expedia|Mac)\b|\bCtrl\+Enter\b|⌘Enter\b/g;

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
  // The name core gives its test payment gateway, as it names QPay.
  /^Test$/,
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
        !element.closest(
          '[aria-hidden="true"], [translate="no"], [id^="DndDescribedBy"], [id^="DndLiveRegion"]',
        ),
    );

    return [...new Set(shown.map(({ text }) => text.trim()))];
  });

/**
 * Fails on any English word a Mongolian member sees, apart from core's own and names members
 * typed, which the page marks `translate="no"` (a role's name): on the whole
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

/**
 * Web asks core for the Data Extensions fields of every record it opens, and core answers 400
 * for a plugin type no one connected under Settings › Data model, which PMS's never are. Web
 * then shows no Fields tab, so the 400 is core's noise, not a PMS problem.
 */
const PMS_FIELDS = /\/core\/v1\/data-fields\?recordType=pms\./;

const coreFieldsNoise = (message: ConsoleMessage) =>
  message.text().includes('status of 400') && PMS_FIELDS.test(message.location().url);

/**
 * A receipt prints, and core's print settings preview it, in a frame sandboxed to run no
 * scripts. Chromium under Playwright logs a blocked script for every such frame, even one whose
 * page has none.
 */
const sandboxedFrameNoise = (message: ConsoleMessage) =>
  message.location().url === 'about:srcdoc' &&
  message.text().startsWith("Blocked script execution in 'about:srcdoc'");

/** What the browser reports going wrong: uncaught errors, console errors and warnings, failed calls. */
export const watch = (page: Page, problems: string[]) => {
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('console', (message) => {
    if (coreFieldsNoise(message) || sandboxedFrameNoise(message)) return;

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
 * Takes out of `problems` what the browser reports for calls to `url` a spec cut off on purpose
 * (`route.abort('failed')`): the failed calls and their console lines. They must be there.
 */
export const expectCutOff = (problems: string[], url: RegExp) => {
  const cut = (problem: string) =>
    problem === 'console error: Failed to load resource: net::ERR_FAILED' ||
    (problem.startsWith('failed: ') && problem.endsWith(' net::ERR_FAILED') && url.test(problem));

  const kept = problems.filter((problem) => !cut(problem));

  expect(problems.length - kept.length, `the browser saw ${url} cut off`).toBeGreaterThan(0);
  problems.splice(0, problems.length, ...kept);
};
