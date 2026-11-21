import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { NOTICE_TEXTS } from '#/manifest/translations.ts';

const declared = PluginManifest.parse(manifest);

/** Every English text of the manifest core shows a member. */
const shownTexts = () => [
  declared.title,
  declared.description ?? '',
  ...(declared.timelines ?? []).map((timeline) => timeline.label),
  ...(declared.activityTypes ?? []).map((type) => type.label),
  ...(declared.events ?? []).flatMap((event) => [
    event.label,
    ...(event.fields ?? []).map((field) => field.label),
  ]),
  ...(declared.notificationKinds ?? []).map((kind) => kind.label),
  ...(declared.permissions ?? []).flatMap((permission) => [
    permission.label,
    permission.group ?? '',
    permission.description ?? '',
  ]),
  ...(declared.permissionSets ?? []).flatMap((set) => [set.label, set.description ?? '']),
  ...(declared.relations ?? []).flatMap((relation) => [
    relation.label,
    ...relation.fields.flatMap((field) => [field.label, ...(field.options ?? [])]),
  ]),
];

describe('manifest translations', () => {
  it('gives Mongolian for every text core shows from the manifest', () => {
    const mn = declared.translations?.mn ?? {};
    const texts = [...new Set(shownTexts().filter(Boolean))];

    expect(texts.filter((text) => !mn[text])).toEqual([]);
    expect(
      Object.keys(mn).filter((text) => !texts.includes(text) && !(text in NOTICE_TEXTS)),
    ).toEqual([]);
  });
});
