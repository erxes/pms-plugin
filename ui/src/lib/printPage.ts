import { printHtml } from 'erxes-ui';

let pending = 0;

export const isPrinting = () => pending > 0;

/** Keep the print state while the browser finishes its fullscreen transition. */
export const printPage = async (html: string) => {
  pending += 1;

  try {
    await printHtml(html);
  } finally {
    window.setTimeout(() => {
      pending -= 1;
    }, 1000);
  }
};
