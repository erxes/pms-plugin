import { useQuery } from '@tanstack/react-query';
import { stored, useListFilterParams } from 'erxes-ui';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { orpc } from '~/orpc.ts';
import { useAccess } from './access.tsx';
import { hotelDay } from './format.ts';
import { type PropertyChoice, resolveProperty } from './propertyChoice.ts';

export const PROPERTY_QUERY = 'property';

const PROPERTY_KEY = 'erxes:pms:property';

/** This tab's property: each tab keeps its own, so a switch in one never moves another. */
const tabProperty = stored({
  key: PROPERTY_KEY,
  schema: z.string().nullable(),
  initial: null,
  session: true,
});

/** The property chosen last in any tab, where a new tab starts. Read once, never followed. */
const lastProperty = stored({ key: PROPERTY_KEY, schema: z.string().nullable(), initial: null });

/** Moves this tab to a property and makes it where the next new tab starts. */
export const useChooseProperty = () => {
  const setCurrent = useSetAtom(tabProperty);
  const setLast = useSetAtom(lastProperty);

  return useCallback(
    (id: string) => {
      setCurrent(id);
      setLast(id);
    },
    [setCurrent, setLast],
  );
};

/**
 * The property the page works in, as `resolveProperty` picks it. `choice` says why there is none:
 * a link to a property the member cannot see, a member tied to no property, or none to pick.
 */
export const useProperty = (enabled = true) => {
  const current = useAtomValue(tabProperty);
  // `get` reads it without subscribing, so another tab's later choice does not reach this one.
  const last = useStore().get(lastProperty);
  const [params] = useSearchParams();
  const access = useAccess();
  const requestedId = params.get(PROPERTY_QUERY);
  // While everything but MTO is locked the API refuses the list.
  const on = enabled && !access.locked;
  const { data, isPending, error } = useQuery(orpc.property.list.queryOptions({ enabled: on }));

  const properties = (on ? (data?.items ?? []) : []).filter(
    (property) => property.status === 'active',
  );

  const loading = on && (isPending || access.loading);

  const choice: PropertyChoice = loading
    ? { kind: 'none' }
    : resolveProperty({
        requested: requestedId,
        current,
        stored: last,
        properties,
        access: { all: access.allProperties, propertyId: access.workplace },
      });

  const property =
    choice.kind === 'chosen'
      ? properties.find((candidate) => candidate.id === choice.id)
      : undefined;

  return {
    property,
    properties,
    choice,
    multiple: access.allProperties && properties.length > 1,
    loading,
    error: on ? (error ?? access.error) : null,
    /** The tab has a property of its own, so a link to another one asks to switch. */
    settled: current !== null,
    /** The known property a `?property=` link asks for. */
    requested: properties.find((candidate) => candidate.id === requestedId),
  };
};

/**
 * The property a creation form was opened in. It stays while the form is open, so a switch
 * elsewhere never moves a half-filled record to another property.
 */
export const usePropertyAtOpen = () => {
  const scope = useProperty();
  const [opened, setOpened] = useState(scope.property);

  if (!opened && scope.property) setOpened(scope.property);

  return { ...scope, property: opened ?? scope.property };
};

/**
 * Why the page has no property, in words for the member: their role shows no property, they
 * work in none yet, the linked one is not theirs to see, or there is none to work in.
 */
export const useScopeProblem = (
  scope: Pick<ReturnType<typeof useProperty>, 'choice' | 'properties'>,
) => {
  const { t } = useTranslation('pms');
  const { can, allProperties } = useAccess();

  if (scope.choice.kind === 'unassigned') {
    return {
      title: t('no-workplace', 'You do not work in a property yet'),
      hint: t(
        'no-workplace-hint',
        'An administrator assigns you to a property in Settings › Staff.',
      ),
      toList: false,
    };
  }

  if (!can('pms.property.view')) {
    return {
      title: t('no-property-access', 'Your role doesn’t show any property'),
      hint: t(
        'no-property-access-hint',
        'Ask an administrator to add viewing properties to your role.',
      ),
      toList: false,
    };
  }

  if (scope.choice.kind === 'not-found') {
    return {
      title: t('property-not-found', 'This property isn’t available'),
      hint: t(
        'property-not-found-hint',
        'It was archived or removed, or you don’t work in it. Pick one of your properties.',
      ),
      toList: allProperties,
    };
  }

  if (scope.properties.length > 0) {
    return {
      title: t('Choose a property'),
      hint: t('choose-property-hint', 'Pick the property to work in.'),
      toList: true,
    };
  }

  return {
    title: t('no-property', 'Add a property first'),
    hint: t('no-property-hint', 'Rooms, prices and reservations belong to a property.'),
    toList: allProperties,
  };
};

/**
 * A list page's input: its filters in the chosen property. `ready` stays false until a property
 * is chosen, since a list never asks for every property's records; `propertyId` is empty until
 * then. With no property to choose, `scopeError` says why.
 */
export const usePropertyListParams = () => {
  const { can } = useAccess();
  const filters = useListFilterParams();
  const scope = useProperty(can('pms.property.view'));
  const problem = useScopeProblem(scope);
  const { property, loading, error } = scope;

  return {
    filters: { ...filters, propertyId: property?.id ?? '' },
    ready: Boolean(property),
    scopeError: property || loading ? null : (error ?? { message: problem.title }),
  };
};

/**
 * The property the signed-in member works in now: the chosen one for those who see the property
 * list, otherwise their own. `error` says why there is none, once that is known.
 */
export const useWorkplace = () => {
  const { t } = useTranslation('pms');
  const access = useAccess();
  const viewer = access.can('pms.property.view');
  const scope = useProperty(viewer);
  const problem = useScopeProblem(scope);
  const propertyId = viewer ? scope.property?.id : (access.workplace ?? undefined);
  const loading = access.loading || scope.loading;

  return {
    propertyId,
    loading,
    error:
      propertyId || loading
        ? null
        : (scope.error ??
          access.error ??
          // A member who works without the property list is only ever missing an assignment.
          new Error(
            viewer ? problem.title : t('no-workplace', 'You do not work in a property yet'),
          )),
  };
};

export const propertySearch = (id?: string) =>
  id ? `?${new URLSearchParams({ [PROPERTY_QUERY]: id })}` : '';

export const propertyOverviewPath = (id: string) => `/pms/overview${propertySearch(id)}`;

/** Today at the property, the date the API checks a stay against. */
export const useHotelToday = (propertyId: string | undefined) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return hotelDay(data?.items.find((property) => property.id === propertyId)?.timezone);
};

/** The property's time zone, in which its times are shown and typed. */
export const useTimezone = (propertyId: string | undefined) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return data?.items.find((property) => property.id === propertyId)?.timezone;
};

/** The property's currency, in which its money is counted and shown. */
export const usePropertyCurrency = (propertyId: string | undefined) => {
  const { data } = useQuery(orpc.property.list.queryOptions());

  return data?.items.find((property) => property.id === propertyId)?.currency;
};
