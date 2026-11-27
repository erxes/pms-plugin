const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Text as HTML that shows it, never runs it. */
export const escapeHtml = (text: string) =>
  text.replaceAll(/[&<>"']/gu, (character) => ENTITIES[character] ?? character);

const PAGE_STYLE = `
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 12px/1.4 system-ui, sans-serif; color: #000; width: 72mm; }
  h1 { font-size: 16px; margin: 0 0 2px; text-align: center; }
  .muted { color: #444; }
  .center { text-align: center; }
  .big { font-size: 20px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0; }
  td { padding: 2px 0; vertical-align: top; }
  td.num { text-align: right; white-space: nowrap; padding-left: 6px; }
  tr.total td { border-top: 1px dashed #000; font-weight: 700; padding-top: 4px; }
  .note { font-style: italic; padding-left: 10px; }
  hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
`;

/** A receipt-printer page: 80 mm wide, the parts one after the other. */
export const slipHtml = (title: string, body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
  `<style>${PAGE_STYLE}</style></head><body>${body}</body></html>`;

export interface SlipRow {
  label: string;
  value: string;
  note?: string;
  className?: string;
}

/** Rows of a label and an amount, each with its note under it. */
export const rowsHtml = (rows: SlipRow[]) =>
  `<table>${rows
    .map(
      (row) =>
        `<tr class="${row.className ?? ''}"><td>${escapeHtml(row.label)}${
          row.note ? `<div class="note">${escapeHtml(row.note)}</div>` : ''
        }</td><td class="num">${escapeHtml(row.value)}</td></tr>`,
    )
    .join('')}</table>`;
