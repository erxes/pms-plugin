import type { Inputs } from '~/lib/api.ts';

export type PortalChoice = Inputs['website']['setPortal']['portal'];

export type PortalKind = PortalChoice['kind'] | 'none';

/**
 * What the portal chooser holds while a member fills it in. `name` stays null until they type
 * one, and the new portal takes the property's name.
 */
export interface PortalDraft {
  kind: PortalKind;
  portalId: string;
  name: string | null;
  origins: string;
}

export const newPortalDraft = (kind: PortalKind = 'new'): PortalDraft => ({
  kind,
  portalId: '',
  name: null,
  origins: '',
});

const linesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** The choice the API takes, or none for "No portal yet". */
export const choiceOf = (draft: PortalDraft, propertyName: string): PortalChoice | undefined => {
  if (draft.kind === 'none') return undefined;

  if (draft.kind === 'existing') return { kind: 'existing', portalId: draft.portalId };

  return {
    kind: 'new',
    name: (draft.name ?? propertyName).trim(),
    origins: linesOf(draft.origins),
  };
};
