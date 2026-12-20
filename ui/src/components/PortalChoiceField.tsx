import { useQuery } from '@tanstack/react-query';
import { ChoiceboxGroup, Input, Label, Select, Skeleton, Textarea } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import type { PortalDraft, PortalKind } from '~/lib/portalChoice.ts';
import { orpc, PLUGIN } from '~/orpc.ts';

const KINDS: PortalKind[] = ['new', 'existing', 'none'];

/** The organisation's portals that have no hotel website on them yet. */
const FreePortals = ({
  portalId,
  onChange,
}: {
  portalId: string;
  onChange: (portalId: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const portals = useQuery(orpc.website.portals.queryOptions());

  if (portals.error) return <ErrorText error={portals.error} />;

  // Nothing to pick while the portals load.
  if (!portals.data) return <Skeleton className="h-8 w-full" />;

  const free = portals.data.filter((portal) => !portal.plugins.includes(PLUGIN));

  if (!free.length)
    return (
      <p className="text-xs text-muted-foreground">
        {t(
          'portal-none-free',
          'Every portal already has a hotel website, or none is made yet. Make one in Settings › Portals, or pick New portal.',
        )}
      </p>
    );

  const nameOf = (value: string) => free.find((portal) => portal.id === value)?.name ?? value;

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{t('Portal')}</Label>
      <Select
        name="portalId"
        value={portalId}
        required
        onValueChange={(value) => onChange(value ?? '')}
      >
        <Select.Trigger id={id} aria-label={t('Portal')}>
          <Select.Value>
            {(value: string) =>
              value ? (
                nameOf(value)
              ) : (
                <span className="text-muted-foreground">
                  {t('website-pick-portal', 'Pick a portal')}
                </span>
              )
            }
          </Select.Value>
        </Select.Trigger>
        <Select.Content>
          {free.map((portal) => (
            <Select.Item key={portal.id} value={portal.id}>
              {portal.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </div>
  );
};

/** A new portal's name and web addresses; core owns them once it is made. */
const NewPortal = ({
  value,
  propertyName,
  onChange,
}: {
  value: PortalDraft;
  propertyName: string;
  onChange: (change: Partial<PortalDraft>) => void;
}) => {
  const { t } = useTranslation('pms');
  const nameId = useId();
  const originsId = useId();

  return (
    <>
      <div className="flex flex-col gap-1">
        <Label htmlFor={nameId}>{t('Portal name')}</Label>
        <Input
          id={nameId}
          variant="bordered"
          text="sm"
          required
          maxLength={200}
          value={value.name ?? propertyName}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={originsId}>{t('Web addresses')}</Label>
        <Textarea
          id={originsId}
          rows={2}
          value={value.origins}
          aria-describedby={`${originsId}-hint`}
          onChange={(event) => onChange({ origins: event.target.value })}
        />
        <span id={`${originsId}-hint`} className="text-xs text-muted-foreground">
          {t('portal-origins-hint', 'One per line, such as https://shop.example.mn')}
        </span>
      </div>
    </>
  );
};

/**
 * Where a property's website signs its guests in: a new portal, one made in Settings › Portals,
 * or, with `allowNone`, none yet. Controlled: the caller keeps the draft.
 */
export const PortalChoiceField = ({
  value,
  onChange,
  propertyName,
  allowNone = false,
}: {
  value: PortalDraft;
  onChange: (draft: PortalDraft) => void;
  propertyName: string;
  allowNone?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const set = (change: Partial<PortalDraft>) => onChange({ ...value, ...change });

  const choices: Record<PortalKind, { name: string; hint: string }> = {
    new: {
      name: t('New portal'),
      hint: t('portal-new-hint', 'Make one for this hotel, with its name and web addresses.'),
    },
    existing: {
      name: t('Existing portal'),
      hint: t('portal-existing-hint', 'Use one made in Settings › Portals.'),
    },
    none: {
      name: t('No portal yet'),
      hint: t('portal-none-hint', 'Pick one later in Settings › Website API.'),
    },
  };

  return (
    <div className="flex flex-col gap-3">
      <ChoiceboxGroup
        aria-label={t('Portal')}
        value={value.kind}
        onValueChange={(kind) => set({ kind: KINDS.find((each) => each === kind) ?? 'new' })}
      >
        {KINDS.filter((kind) => allowNone || kind !== 'none').map((kind) => (
          <ChoiceboxGroup.Item key={kind} value={kind}>
            <span className="block text-sm font-semibold">{choices[kind].name}</span>
            {/* Takes the tile's colour, which keeps its contrast when the tile is chosen. */}
            <span className="block text-xs font-normal">{choices[kind].hint}</span>
          </ChoiceboxGroup.Item>
        ))}
      </ChoiceboxGroup>
      {value.kind === 'new' && (
        <NewPortal value={value} propertyName={propertyName} onChange={set} />
      )}
      {value.kind === 'existing' && (
        <FreePortals portalId={value.portalId} onChange={(portalId) => set({ portalId })} />
      )}
      {value.kind === 'none' && (
        <p className="text-xs text-muted-foreground">
          {t(
            'portal-later-hint',
            'Pick one later in Settings › Website API. Until then guests can’t sign in and the website API has no portal keys.',
          )}
        </p>
      )}
    </div>
  );
};
