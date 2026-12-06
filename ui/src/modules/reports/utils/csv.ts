export type CsvCell = string | number | null;

/** The days a report covers, both inclusive. */
export interface CsvPeriod {
  from: string;
  to: string;
}

/** A report's file name: what it is, the property it is from and the days it covers. */
export const csvFileName = (report: string, propertyCode: string, from: string, to: string) =>
  `${report}-${propertyCode}-${from}-${to}.csv`;

const quoted = (value: string) => {
  const formula = /^[=+@-]/u.test(value.trimStart().normalize('NFKC')) || /^[\t\r\n]/u.test(value);
  const safe = formula ? `'${value}` : value;

  return `"${safe.replaceAll('"', '""')}"`;
};

export const reportCsv = (rows: readonly (readonly CsvCell[])[]) =>
  `\uFEFF${rows
    .map((row) =>
      row.map((cell) => (typeof cell === 'string' ? quoted(cell) : (cell ?? ''))).join(','),
    )
    .join('\r\n')}\r\n`;
