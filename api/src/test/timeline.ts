import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { filled } from '#/lib/sentences.ts';
import { TRANSLATIONS } from '#/manifest/translations.ts';

const Words = z.record(z.string(), z.string());

/** The UI's words, which core adds to the same namespace as the manifest's and lets win. */
const UI_WORDS = Words.parse(
  JSON.parse(readFileSync(new URL('../../../ui/src/i18n/mn.json', import.meta.url), 'utf8')),
);

/** The `pms` words core's web holds for a member reading Mongolian. */
export const BUNDLE: Record<string, string> = { ...TRANSLATIONS.mn, ...UI_WORDS };

const SLOT = /\{\{\s*(\w+)\s*\}\}/g;

const escape = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** Core's reading of a summary: the bundle's sentences with slots, longest first. */
const PATTERNS = Object.keys(BUNDLE)
  .filter((key) => key.includes('{{'))
  .toSorted((a, b) => b.length - a.length)
  .map((key) => {
    const names: string[] = [];

    const source = key
      .split(SLOT)
      .map((part, index) => {
        if (index % 2 === 0) return escape(part);

        names.push(part);

        return '(.+?)';
      })
      .join('');

    return { key, names, pattern: new RegExp(`^${source}$`, 's') };
  });

/** The sentence core reads a summary as, and the values it finds in its slots. */
export const sentenceOf = (line: string) => {
  if (line in BUNDLE) return { key: line, values: {} };

  for (const { key, names, pattern } of PATTERNS) {
    const found = pattern.exec(line);

    if (found) {
      return {
        key,
        values: Object.fromEntries(names.map((name, index) => [name, found[index + 1] ?? ''])),
      };
    }
  }

  return null;
};

/** A summary as core's timeline shows it to a member reading Mongolian. */
export const inMongolian = (line: string) => {
  const sentence = sentenceOf(line);

  return sentence ? filled(BUNDLE[sentence.key] ?? line, sentence.values) : line;
};
