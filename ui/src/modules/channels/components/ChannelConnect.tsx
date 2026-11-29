import { useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow, PanelForm, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { pick, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { CONNECT_MODES } from '@/channels/constants/channelOptions.ts';

type ConnectMode = (typeof CONNECT_MODES)[number];

/** The properties already on Channex, to link one instead of making a new one. */
const RemoteProperty = () => {
  const { t } = useTranslation('pms');
  const remote = useQuery(orpc.channel.properties.queryOptions({ input: {} }));
  const made = remote.data ?? [];

  return (
    <RowSelect
      label={t('On Channex')}
      icon={FIELD_ICONS.property}
      name="externalId"
      required
      loading={remote.isPending}
      options={made.map((property) => property.externalId)}
      names={Object.fromEntries(made.map((property) => [property.externalId, property.name]))}
      hint={t('connect-link-hint', 'You pick its room and rate for each of yours next.')}
    />
  );
};

/** Connects a property to Channex: a new Channex property PMS fills, or one made there. */
export const ChannelNew = ({ onCreated, onCancel, defaults }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property, properties } = useProperty();
  const scope = properties.find((hotel) => hotel.id === defaults.propertyId) ?? property;
  const [mode, setMode] = useState<ConnectMode>('create');

  const connect = useMutation(
    orpc.channel.connect.mutationOptions(useAfterSave((made) => onCreated(made.id))),
  );

  if (!scope) return <p className="p-3 text-sm">{t('Choose a property')}</p>;

  const propertyId = scope.id;

  return (
    <PanelForm
      save={(form) =>
        connect.mutate(
          mode === 'link'
            ? { propertyId, mode, externalId: text(form, 'externalId') }
            : { propertyId, mode },
        )
      }
      onCancel={onCancel}
      pending={connect.isPending}
      error={connect.error}
      submit={t('Connect')}
    >
      <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
        {scope.name}
      </DetailRow>
      <RowSelect
        label={t('Channex property')}
        icon={FIELD_ICONS.type}
        name="mode"
        options={CONNECT_MODES}
        names={{ create: t('Make a new one'), link: t('Use one made on Channex') }}
        defaultValue="create"
        onChange={(value) => setMode(pick(CONNECT_MODES, value, 'create'))}
        hint={
          mode === 'create'
            ? t(
                'connect-create-hint',
                'PMS makes it with your room types and rates, and pairs them up.',
              )
            : undefined
        }
      />
      {mode === 'link' && <RemoteProperty />}
    </PanelForm>
  );
};
