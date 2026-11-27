import { footprintCorners, type Point } from '@pms/api/outline';
import type { FloorTable } from '@/restaurant/types.ts';
import { boundsOf, centreOf, wallPath } from './geometry.ts';
import { qrCodesOf, tableLink } from './qr.ts';

type MapTable = Pick<FloorTable, 'name' | 'kind' | 'x' | 'y' | 'width' | 'height' | 'rotation'>;

/** The room and its tables, drawn above the cards so each card finds its table. */
export interface SheetMap {
  outline: Point[];
  tables: MapTable[];
}

interface Sheet {
  title: string;
  restaurant: string;
  hall: string;
  domain: string;
  tables: { id: string; name: string }[];
  map?: SheetMap | undefined;
  mapTitle: string;
  /** The words on each card, in the member's language. */
  tableText: (name: string) => string;
  scanText: string;
  printLabel: string;
  printHint: string;
}

const escapeHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

// Six cards to an A4 page, each cut along its dashed border and stood on its table. The map
// prints in the text's colour, light floor and dark walls, as the floor plan draws them.
const STYLE = `
@page { size: A4; margin: 12mm; }
body { font-family: system-ui, sans-serif; margin: 0; }
header { display: flex; justify-content: space-between; margin-bottom: 6mm; font-size: 14pt; font-weight: 600; }
header small { font-size: 10pt; font-weight: 400; }
header div { display: flex; align-items: center; gap: 3mm; }
header button { cursor: pointer; font: inherit; font-size: 12pt; padding: 2mm 4mm; }
section { margin-bottom: 8mm; break-after: page; }
section h2 { font-size: 12pt; margin: 0 0 3mm; }
section svg { width: 100%; max-height: 220mm; }
main { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8mm; }
figure { margin: 0; padding: 6mm; border: 1px dashed; border-radius: 4mm; display: flex; flex-direction: column; align-items: center; gap: 2mm; break-inside: avoid; }
figure svg { width: 58mm; height: 58mm; }
figcaption { display: flex; flex-direction: column; align-items: center; gap: 1mm; }
figcaption strong { font-size: 18pt; }
@media print { header div { display: none; } }
`;

/** A table on the map: its outline turned about its centre, and its label upright on it. */
const tableSvg = (table: MapTable) => {
  const { cx, cy } = centreOf(table);
  const turn = `transform="rotate(${table.rotation} ${cx} ${cy})"`;
  const look = `fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" ${turn}`;

  const mark =
    table.kind === 'round'
      ? `<ellipse cx="${cx}" cy="${cy}" rx="${table.width / 2}" ry="${table.height / 2}" ${look}/>`
      : `<rect x="${table.x}" y="${table.y}" width="${table.width}" height="${table.height}" rx="0.4" ${look}/>`;

  const size = Math.max(Math.min(table.width, table.height) * 0.35, 1);

  return `${mark}<text x="${cx}" y="${cy}" font-size="${size}" font-weight="600" text-anchor="middle" dominant-baseline="central" fill="currentColor">${escapeHtml(table.name)}</text>`;
};

/** The room from above, as the live floor draws it, sized to the page. */
const mapSvg = (map: NonNullable<Sheet['map']>) => {
  const box = boundsOf(
    [...map.outline, ...map.tables.flatMap((table) => footprintCorners(table))],
    1,
  );

  return `<svg viewBox="${box.x} ${box.y} ${box.width} ${box.height}"><path d="${wallPath(map.outline)}" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-width="3" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>${map.tables.map(tableSvg).join('')}</svg>`;
};

/** The sheet as one page of HTML: the map and QR codes are inline SVG, so it needs nothing else. */
const sheetHtml = async (sheet: Sheet) => {
  const cards = await Promise.all(
    sheet.tables.map(async (table) => {
      const { svg } = await qrCodesOf(tableLink(sheet.domain, table.id));

      return `<figure>${svg}<figcaption><strong>${escapeHtml(sheet.tableText(table.name))}</strong><span>${escapeHtml(sheet.hall)}</span><em>${escapeHtml(sheet.scanText)}</em></figcaption></figure>`;
    }),
  );

  const map = sheet.map
    ? `<section><h2>${escapeHtml(sheet.mapTitle)}</h2>${mapSvg(sheet.map)}</section>`
    : '';

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(sheet.title)}</title><style>${STYLE}</style></head><body><header><span>${escapeHtml(sheet.restaurant)}</span><div><small>${escapeHtml(sheet.printHint)}</small><button id="print-sheet" type="button">${escapeHtml(sheet.printLabel)}</button></div></header>${map}<main>${cards.join('')}</main><script>document.getElementById('print-sheet').addEventListener('click', () => window.print());</script></body></html>`;
};

/**
 * Opens a hall's QR codes as a printable sheet in a new tab. The tab opens at once, while the
 * click still counts, and gets the sheet when its codes are made; a blocked tab downloads it.
 */
export const openPrintSheet = async (sheet: Sheet) => {
  const tab = window.open('', '_blank');
  const html = await sheetHtml(sheet);
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));

  if (tab) {
    tab.location.href = url;
  } else {
    const link = document.createElement('a');

    link.href = url;
    link.download = `${sheet.title}.html`;
    link.click();
  }

  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
