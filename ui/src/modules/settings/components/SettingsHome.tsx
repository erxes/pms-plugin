import { IconChevronRight } from '@tabler/icons-react';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Settings } from '~/lib/api.ts';
import { PAYMENT_METHODS } from '@/settings/constants/formOptions.ts';
import { type SectionId, settingsByGroup } from '@/settings/utils/sections.ts';

/** One line per page: what it is set to now, or what it is for when it saves on its own. */
const useSummaries = (settings: Settings | undefined): Record<SectionId, string | undefined> => {
  const { t } = useTranslation('pms');

  if (!settings) {
    return {
      numbering: undefined,
      arrivals: undefined,
      guests: undefined,
      cancellations: undefined,
      tax: undefined,
      payments: undefined,
      housekeeping: undefined,
      reports: undefined,
      notifications: undefined,
      permissions: t('permissions-summary', 'Who may see and change what'),
      website: t('website-summary', 'Keys for the hotel’s own booking website'),
    };
  }

  const { taxPercent: rate, cancellationPolicy: tiers } = settings;
  const details = settings.requiredGuestDetails.length;

  return {
    numbering: [settings.reservationPrefix, settings.folioPrefix, settings.maintenancePrefix]
      .map((prefix) => `${prefix}-`)
      .join(' · '),
    arrivals: t('arrivals-summary', 'Check-in {{checkIn}} · Check-out {{checkOut}}', {
      checkIn: settings.checkInTime,
      checkOut: settings.checkOutTime,
    }),
    guests: details
      ? t('guests-summary', '{{count}} details asked of each guest', { count: details })
      : t('guests-name-only', 'Only the guest’s name is asked'),
    cancellations: tiers.length
      ? t('cancellations-summary', '{{count}} fee steps before arrival', { count: tiers.length })
      : t('cancellations-free', 'Free to cancel'),
    tax:
      rate === 0
        ? t('tax-free', 'No tax')
        : settings.taxIncluded
          ? t('tax-included-summary', '{{rate}}% in the price', { rate })
          : t('tax-added-summary', '{{rate}}% on top of the price', { rate }),
    payments: t('payments-summary', '{{on}} of {{all}} methods on', {
      on: settings.paymentMethods.length,
      all: PAYMENT_METHODS.length,
    }),
    housekeeping: settings.requireInspection
      ? t('inspection-on', 'Rooms are inspected after cleaning')
      : t('inspection-off', 'Rooms are ready once cleaned'),
    reports:
      settings.occupancyBase === 'sellable'
        ? t('occupancy-of', 'Occupancy of {{rooms}}', { rooms: t('Sellable rooms') })
        : t('occupancy-of', 'Occupancy of {{rooms}}', { rooms: t('All rooms') }),
    notifications: t('notifications-summary', '{{on}} of {{all}} staff alerts on', {
      on: settings.notifications.filter((rule) => rule.on).length,
      all: settings.notifications.length,
    }),
    permissions: t('permissions-summary', 'Who may see and change what'),
    website: t('website-summary', 'Keys for the hotel’s own booking website'),
  };
};

/** `/pms/settings`: every settings page by group, each with what it is set to now. */
export const SettingsHome = ({ settings }: { settings: Settings | undefined }) => {
  const { t } = useTranslation('pms');
  const summaries = useSummaries(settings);

  return (
    <div className="flex flex-col gap-6">
      {settingsByGroup().map(({ group, sections }) => (
        <section key={group} className="flex flex-col gap-2" aria-label={t(group)}>
          <h2 className="text-sm font-medium text-muted-foreground">{t(group)}</h2>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {sections.map(({ id, name, icon: Icon }) => {
              const summary = summaries[id];

              return (
                <li key={id}>
                  <Link
                    to={`/pms/settings/${id}`}
                    className="group flex h-full items-center gap-3 rounded-lg border bg-background p-3 transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span
                      className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary-text"
                      aria-hidden
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm font-medium">{t(name)}</span>
                      {summary === undefined ? (
                        <Skeleton className="h-4 w-32" />
                      ) : (
                        <span className="truncate text-xs text-muted-foreground">{summary}</span>
                      )}
                    </span>
                    <IconChevronRight
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
};
