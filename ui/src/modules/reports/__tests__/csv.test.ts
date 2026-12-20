import { expect, it } from 'vite-plus/test';
import { csvFileName, reportCsv } from '@/reports/utils/csv.ts';

it('exports spreadsheet-safe UTF-8 CSV with quoted labels and numeric values', () => {
  expect(
    reportCsv([
      ['Нэр', 'Amount', 'Notes'],
      ['Өглөөний цай, "A"', -120.5, 'line 1\nline 2'],
      [' =1+1', 0, null],
      ['\t@SUM(A1)', null, ''],
    ]),
  ).toBe(
    '\uFEFF"Нэр","Amount","Notes"\r\n' +
      '"Өглөөний цай, ""A""",-120.5,"line 1\nline 2"\r\n' +
      '"\' =1+1",0,\r\n' +
      '"\'\t@SUM(A1)",,""\r\n',
  );
});

it('csvFileName includes the property code', () => {
  expect(csvFileName('sales', 'SH', '2026-12-01', '2026-12-31')).toBe(
    'sales-SH-2026-12-01-2026-12-31.csv',
  );
});

it('csvFileName names a single day once', () => {
  expect(csvFileName('night-audit', 'SH', '2026-12-19', '2026-12-19')).toBe(
    'night-audit-SH-2026-12-19.csv',
  );
});

it('csvFileName names a report without a period by its property code alone', () => {
  expect(csvFileName('outstanding-folios', 'SH')).toBe('outstanding-folios-SH.csv');
});
