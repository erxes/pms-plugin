import { useMutation, useQuery } from '@tanstack/react-query';
import { EntityPicker, type TRecordDraftProps } from 'erxes-ui';
import { type ReactNode, useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowDateTime } from '~/components/DateRows.tsx';
import { PickerField } from '~/components/PickerField.tsx';
import type { Outputs } from '~/lib/api.ts';
import { Loaded, PanelForm, RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { int, optionalNumber, stringOf, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { useReservation } from '@/reservations/reservation.ts';
import { DurationInput, useServiceHoursText } from './ServiceHours.tsx';
import { type MenuLine, requestedStart } from './serviceOrder.ts';

/** The stay an order is for: its reservation, and the property whose menu it orders from. */
interface Stay {
  id: string;
  propertyId: string;
}

interface Draft {
  onCreated: (id: string) => void;
  onCancel: () => void;
}

/** How many, when and what staff should know. */
const OrderDetails = ({ service }: { service?: MenuLine }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Quantity')}
        icon={FIELD_ICONS.number}
        name="quantity"
        type="number"
        min={1}
        max={99}
        step={1}
        defaultValue={1}
        required
      />
      <RowDateTime
        label={t('Requested start')}
        hint={t('service-local-time', 'In the property’s local time.')}
        icon={FIELD_ICONS.time}
        name="wantedAt"
      />
      <DurationInput key={service?.id} minutes={service?.durationMinutes} />
      <RowTextarea
        label={t('Note')}
        icon={FIELD_ICONS.note}
        name="note"
        rows={2}
        placeholder={t(
          'order-note-example',
          'Anything staff should know: allergies, a room to bring it to',
        )}
      />
    </>
  );
};

/**
 * What can be ordered: the menu of the guest's property, and every property's until a guest
 * is picked, so the desk sees what there is before it asks who it is for.
 */
const useMenu = (stay: Stay | undefined) => {
  const { properties } = useProperty();
  const input = { propertyId: stay?.propertyId, active: true };
  const menu = useQuery(orpc.service.list.queryOptions({ input }));
  const lines = menu.data ?? [];
  const several = !stay && properties.length > 1;

  const nameOf = (line: (typeof lines)[number]) => {
    const property = properties.find((candidate) => candidate.id === line.propertyId)?.name;

    return several && property ? `${line.name} · ${property}` : line.name;
  };

  return { menu, lines, names: Object.fromEntries(lines.map((line) => [line.id, nameOf(line)])) };
};

const OrderForm = ({
  stay,
  picker,
  onCreated,
  onCancel,
}: Draft & { stay: Stay | undefined; picker?: ReactNode }) => {
  const { t } = useTranslation('pms');

  const { menu, lines, names } = useMenu(stay);
  // A service picked before the guest stays picked when their property sells it.
  const [serviceId, setServiceId] = useState('');
  const hoursText = useServiceHoursText();
  const service = lines.find((line) => line.id === serviceId);

  const create = useMutation(
    orpc.serviceOrder.create.mutationOptions(useAfterChange((order) => onCreated(order.id))),
  );

  const [asked, setAsked] = useState(false);
  const [timeError, setTimeError] = useState(false);
  const missing = asked && !stay ? { message: t('Pick a guest in the house') } : null;

  const save = (form: FormData) => {
    setAsked(true);

    if (!stay || !service) return;

    const local = text(form, 'wantedAt');
    const wantedAt = local ? requestedStart(local, service.timezone) : null;
    setTimeError(Boolean(local && !wantedAt));

    if (local && !wantedAt) return;

    create.mutate({
      reservationId: stay.id,
      serviceId: text(form, 'serviceId'),
      quantity: int(form, 'quantity') || 1,
      wantedAt,
      durationMinutes: optionalNumber(form, 'durationMinutes'),
      note: text(form, 'note'),
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={create.isPending}
      error={
        create.error ??
        menu.error ??
        missing ??
        (timeError ? { message: t('Invalid local time') } : null)
      }
      submit={t('Order a service')}
      next={t(
        'service-order-next',
        'Staff see it in Service orders. Its price goes on the folio when they mark it done.',
      )}
    >
      {picker}
      <RowSelect
        key={stay?.id}
        label={t('Service')}
        hint={
          menu.data && !lines.length
            ? t('menu-empty-hint', 'The menu is empty: add services on the property first')
            : service && hoursText(service)
        }
        icon={FIELD_ICONS.name}
        name="serviceId"
        options={lines.map((line) => line.id)}
        names={names}
        defaultValue={lines.some((line) => line.id === serviceId) ? serviceId : undefined}
        onChange={setServiceId}
        loading={menu.isLoading}
        required
      />
      <OrderDetails service={service} />
    </PanelForm>
  );
};

const ForReservation = ({ reservationId, ...draft }: Draft & { reservationId: string }) => (
  <Loaded query={useReservation(reservationId)}>
    {(reservation) => <OrderForm stay={reservation} {...draft} />}
  </Loaded>
);

type InHouse = Outputs['reservation']['list']['items'][number];

const stayName = (stay: InHouse) =>
  [stay.roomNumber, stay.guestName ?? stay.customerName, stay.number].filter(Boolean).join(' · ');

/** Guests in the house, found by room, name or reservation number. */
const StayList = ({ value, onPick }: { value?: InHouse; onPick: (stay?: InHouse) => void }) => {
  const { t } = useTranslation('pms');
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const input = { statuses: ['checked_in' as const], search: term || undefined, limit: 20 };
  const inHouse = useQuery(orpc.reservation.list.queryOptions({ input }));
  const stays = inHouse.data?.items ?? [];

  return (
    <EntityPicker
      items={stays}
      itemKey={(stay) => ({ id: stay.id, label: stayName(stay) })}
      renderItem={(stay) => <span>{stayName(stay)}</span>}
      value={value ? [value.id] : []}
      onValueChange={([id]) => onPick(stays.find((stay) => stay.id === id))}
      onSearchChange={setSearch}
      searchPlaceholder={t('Search guests in the house')}
      loading={inHouse.isPending}
      error={inHouse.error}
    />
  );
};

/** From the Service orders page nobody is chosen yet, so the form starts with who is in the house. */
const ForGuestInHouse = (draft: Draft) => {
  const { t } = useTranslation('pms');
  const [stay, setStay] = useState<InHouse>();

  return (
    <OrderForm
      stay={stay}
      picker={
        <PickerField
          label={t('Guest')}
          icon={FIELD_ICONS.customer}
          shown={stay ? stayName(stay) : ''}
          placeholder={t('Pick a guest in the house')}
        >
          {(close) => (
            <StayList
              value={stay}
              onPick={(picked) => {
                setStay(picked);
                close();
              }}
            />
          )}
        </PickerField>
      }
      {...draft}
    />
  );
};

/** A service order is for a stay: a reservation's Services tab names it, the Service orders page asks. */
export const ServiceOrderNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const reservationId = stringOf(defaults.reservationId);

  return reservationId ? (
    <ForReservation reservationId={reservationId} onCreated={onCreated} onCancel={onCancel} />
  ) : (
    <ForGuestInHouse onCreated={onCreated} onCancel={onCancel} />
  );
};
