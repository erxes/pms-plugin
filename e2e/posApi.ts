import { createServer } from 'node:http';
import type { Page } from '@playwright/test';

/**
 * A stand-in for a merchant's PosAPI 3.0 on the host, which core (in Docker) reaches as
 * `host.docker.internal` (deploy/docker-compose.yml maps it). It issues every receipt core sends
 * and counts them, so a spec sees core's real receipt flow end to end without a tax office.
 * `refuse(message)` makes it refuse each receipt with `message`, as a tax office does, until
 * `refuse(null)`.
 */
export const startPosApi = async () => {
  const issued: unknown[] = [];
  let refusing: string | null = null;

  const receiptAnswer = (body: string) =>
    refusing === null
      ? {
          status: 'SUCCESS',
          id: `E2E${String(issued.push(JSON.parse(body))).padStart(30, '0')}`,
          date: new Date().toISOString().slice(0, 19).replace('T', ' '),
          lottery: 'ZZ 12345678',
          qrData: '0000',
        }
      : { status: 'ERROR', message: refusing };

  const server = createServer((request, response) => {
    let body = '';

    request.on('data', (chunk: Buffer) => {
      body += chunk.toString('utf8');
    });
    request.on('end', () => {
      const answer =
        request.method === 'POST' && request.url === '/rest/receipt'
          ? receiptAnswer(body)
          : { status: 'SUCCESS' };

      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(answer));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    url: `http://host.docker.internal:${port}`,
    issued,
    refuse: (message: string | null) => {
      refusing = message;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};

/** Counts the pages the app hands the browser to print, from the next load on. */
export const catchPrints = async (page: Page) => {
  await page.addInitScript(() => {
    let printed = 0;

    // The app prints from a hidden frame filled with `srcdoc` before it is attached.
    new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes) {
          if (node instanceof HTMLIFrameElement && node.srcdoc) {
            printed += 1;
            document.documentElement.dataset.e2ePrints = String(printed);
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });

  return async () => Number(await page.locator('html').getAttribute('data-e2e-prints'));
};
