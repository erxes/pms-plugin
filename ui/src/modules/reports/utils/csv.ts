export type CsvCell = string | number | null;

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
