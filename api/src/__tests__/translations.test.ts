import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';

/**
 * The manifest as core reads it. Imported inside each test, so the words count as what that
 * test checked.
 */
const declared = async () => PluginManifest.parse((await import('#/core.ts')).manifest);

/** Every English text of the manifest core shows a member. */
const shownTexts = (manifest: PluginManifest) => [
  manifest.title,
  manifest.description ?? '',
  ...(manifest.timelines ?? []).map((timeline) => timeline.label),
  ...(manifest.activityTypes ?? []).map((type) => type.label),
  ...(manifest.events ?? []).flatMap((event) => [
    event.label,
    ...(event.fields ?? []).map((field) => field.label),
  ]),
  ...(manifest.notificationKinds ?? []).map((kind) => kind.label),
  ...(manifest.permissions ?? []).flatMap((permission) => [
    permission.label,
    permission.group ?? '',
    permission.description ?? '',
  ]),
  ...(manifest.permissionSets ?? []).flatMap((set) => [set.label, set.description ?? '']),
  ...(manifest.pluginReads ?? []).map((read) => read.reason),
  ...(manifest.relations ?? []).flatMap((relation) => [
    relation.label,
    ...relation.fields.flatMap((field) => [field.label, ...(field.options ?? [])]),
  ]),
  ...(manifest.integrations ?? []).flatMap((integration) => [
    integration.name,
    integration.summary,
  ]),
];

/** The `{{name}}` placeholders in a text, sorted and joined, so two texts compare as strings. */
const placeholders = (text: string) =>
  [...text.matchAll(/\{\{(\w+)\}\}/g)]
    .map(([, name]) => name ?? '')
    .toSorted((a, b) => a.localeCompare(b))
    .join();

describe('manifest translations', () => {
  it('gives Mongolian for every text core shows from the manifest', async () => {
    const manifest = await declared();
    const { NOTICE_TEXTS } = await import('#/manifest/translations.ts');
    const { SUMMARY_TEXTS } = await import('#/manifest/summaries.ts');
    const mn = manifest.translations?.mn ?? {};
    const texts = [...new Set(shownTexts(manifest).filter(Boolean))];

    expect(texts.filter((text) => !mn[text])).toEqual([]);
    expect(
      Object.keys(mn).filter(
        (text) => !texts.includes(text) && !(text in NOTICE_TEXTS) && !(text in SUMMARY_TEXTS),
      ),
    ).toEqual([]);
  });

  it('has no empty word on either side', async () => {
    const mn = (await declared()).translations?.mn ?? {};

    expect(
      Object.entries(mn).filter(([english, mongolian]) => !english.trim() || !mongolian.trim()),
    ).toEqual([]);
  });

  it('says each notification and timeline line in Mongolian with the same values filled in', async () => {
    const mn = (await declared()).translations?.mn ?? {};
    const { NOTICE_TEXTS } = await import('#/manifest/translations.ts');
    const { SUMMARY_TEXTS } = await import('#/manifest/summaries.ts');

    expect(mn['New reservation {{number}}']).toBe('Шинэ захиалга {{number}}');
    expect(
      [...Object.keys(NOTICE_TEXTS), ...Object.keys(SUMMARY_TEXTS)].filter(
        (english) => placeholders(english) !== placeholders(mn[english] ?? ''),
      ),
    ).toEqual([]);
  });
});
