import { memberQueries, orpc as coreOrpc } from '@erxes/core-contract/client';
import { IconUsers } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Checkbox,
  Form,
  LookupPicker,
  Popover,
  Switch,
  useMemberOptions,
  useMembersById,
} from 'erxes-ui';
import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Section } from './Section.tsx';
import { GuestMessages } from './GuestMessages.tsx';
import type { NoticeKey, NoticeRule, SettingsValues } from './settingsValues.ts';

interface Meta {
  label: string;
  hint: string;
  responsible?: string;
}

const BOOKER = 'Who made the reservation';

const META: Record<NoticeKey, Meta> = {
  'pms.reservation.created': {
    label: 'New reservation',
    hint: 'Made by staff, the website or a channel.',
  },
  'pms.reservation.confirmed': {
    label: 'Reservation confirmed',
    hint: 'A reservation is confirmed.',
    responsible: BOOKER,
  },
  'pms.reservation.changed': {
    label: 'Reservation changed',
    hint: 'New dates, room type, guests or price.',
    responsible: BOOKER,
  },
  'pms.reservation.cancelled': {
    label: 'Reservation cancelled',
    hint: 'A reservation is cancelled.',
    responsible: BOOKER,
  },
  'pms.reservation.no_show': {
    label: 'Guest did not arrive',
    hint: 'A reservation is marked as a no-show.',
    responsible: BOOKER,
  },
  'pms.reservation.unplaced': {
    label: 'Paid, but no room free',
    hint: 'A website guest paid the deposit after the room was taken. It waits for staff.',
  },
  'pms.payment.received': {
    label: 'Payment received',
    hint: 'Paid online or recorded at the desk.',
    responsible: BOOKER,
  },
  'pms.payment.refunded': {
    label: 'Payment refunded',
    hint: 'Money goes back to a guest.',
    responsible: BOOKER,
  },
  'pms.availability.low': {
    label: 'Rooms running out',
    hint: 'A room type has 10% or 1 room left on a night, whichever is more.',
  },
  'pms.availability.sold_out': {
    label: 'Sold out',
    hint: 'A room type has no room left on a night.',
  },
  'pms.room.out_of_order': {
    label: 'Room out of order',
    hint: 'A room is taken out of order or out of service.',
  },
  'pms.housekeeping.assigned': {
    label: 'Cleaning task given',
    hint: 'Someone is given a housekeeping task.',
    responsible: 'The person given the task',
  },
  'pms.housekeeping.inspection_due': {
    label: 'Room ready to inspect',
    hint: 'A cleaned room waits for inspection.',
    responsible: 'Who made the task',
  },
  'pms.maintenance.opened': {
    label: 'New maintenance order',
    hint: 'A fault is reported.',
  },
  'pms.maintenance.assigned': {
    label: 'Maintenance job given',
    hint: 'Someone is given a maintenance order.',
    responsible: 'The person given the job',
  },
  'pms.maintenance.done': {
    label: 'Repair done',
    hint: 'A maintenance order is completed.',
    responsible: 'Who opened the order',
  },
};

const GROUPS: { title: string; notices: NoticeKey[] }[] = [
  {
    title: 'Reservations',
    notices: [
      'pms.reservation.created',
      'pms.reservation.confirmed',
      'pms.reservation.changed',
      'pms.reservation.cancelled',
      'pms.reservation.no_show',
      'pms.reservation.unplaced',
    ],
  },
  { title: 'Money', notices: ['pms.payment.received', 'pms.payment.refunded'] },
  { title: 'Availability', notices: ['pms.availability.low', 'pms.availability.sold_out'] },
  {
    title: 'Rooms and work',
    notices: [
      'pms.room.out_of_order',
      'pms.housekeeping.assigned',
      'pms.housekeeping.inspection_due',
      'pms.maintenance.opened',
      'pms.maintenance.assigned',
      'pms.maintenance.done',
    ],
  },
];

const useRoles = () => useQuery(coreOrpc.roles.list.queryOptions()).data?.data ?? [];

const useSummary = (rule: NoticeRule) => {
  const { t } = useTranslation('pms');
  const roles = useRoles();
  const members = useMembersById(rule.userIds, memberQueries);
  const meta = META[rule.notice];

  const parts = [
    ...rule.roles.map((key) => roles.find((role) => role.key === key)?.name ?? key),
    ...rule.userIds.map((id) => {
      const member = members.get(id);

      return member?.fullName || member?.email || t('a member');
    }),
    ...(rule.responsible && meta.responsible ? [t(meta.responsible).toLowerCase()] : []),
  ];

  return parts.length ? parts.join(', ') : t('No one');
};

type Change = (next: NoticeRule) => void;

const Recipients = ({
  rule,
  disabled,
  onChange,
}: {
  rule: NoticeRule;
  disabled: boolean;
  onChange: Change;
}) => {
  const { t } = useTranslation('pms');
  const roles = useRoles();
  const members = useMemberOptions(memberQueries, true, rule.userIds);
  const summary = useSummary(rule);
  const meta = META[rule.notice];

  return (
    <Popover>
      <Popover.Trigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-w-full justify-start sm:w-60"
          />
        }
      >
        <IconUsers />
        <span className="sr-only">
          {t('Who gets {{notice}}:', { notice: t(meta.label).toLowerCase() })}
        </span>
        <span className="truncate">{summary}</span>
      </Popover.Trigger>
      <Popover.Content align="end" className="w-80">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">{t('Roles')}</p>
            {roles.map((role) => (
              <label key={role.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={rule.roles.includes(role.key)}
                  onCheckedChange={(checked) =>
                    onChange({
                      ...rule,
                      roles: checked
                        ? roles
                            .map(({ key }) => key)
                            .filter((key) => key === role.key || rule.roles.includes(key))
                        : rule.roles.filter((key) => key !== role.key),
                    })
                  }
                />
                {role.name}
              </label>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">{t('People')}</p>
            <LookupPicker
              lookup={members}
              value={rule.userIds}
              multiple
              placeholder={t('Add team members')}
              onValueChange={(userIds) => onChange({ ...rule, userIds })}
            />
          </div>
          {meta.responsible && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={rule.responsible}
                onCheckedChange={(checked) => onChange({ ...rule, responsible: checked })}
              />
              {t(meta.responsible)}
            </label>
          )}
        </div>
      </Popover.Content>
    </Popover>
  );
};

const Row = ({ rule, onChange }: { rule: NoticeRule; onChange: Change }) => {
  const { t } = useTranslation('pms');
  const meta = META[rule.notice];
  const id = useId();

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Switch
          id={id}
          checked={rule.on}
          onCheckedChange={(on) => onChange({ ...rule, on })}
          className="mt-0.5"
        />
        <div className="flex min-w-0 flex-col">
          <label htmlFor={id} className="text-sm font-medium">
            {t(meta.label)}
          </label>
          <span className="text-xs text-muted-foreground">{t(meta.hint)}</span>
        </div>
      </div>
      <div className="pl-12 sm:pl-0">
        <Recipients rule={rule} disabled={!rule.on} onChange={onChange} />
      </div>
    </li>
  );
};

export const Notifications = () => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<SettingsValues>();

  return (
    <Section
      id="notifications"
      title={t('Notifications')}
      description={t(
        'notifications-hint',
        'Who hears about what: your team in erxes, and guests by email or SMS. Team members can also get theirs by email in their own notification settings.',
      )}
    >
      <Form.Field
        control={control}
        name="notifications"
        render={({ field }) => {
          const change = (next: NoticeRule) =>
            field.onChange(field.value.map((rule) => (rule.notice === next.notice ? next : rule)));

          return (
            <div className="flex flex-col gap-4">
              {GROUPS.map((group) => (
                <div key={group.title} className="flex flex-col">
                  <p className="text-xs font-medium uppercase text-muted-foreground">
                    {t(group.title)}
                  </p>
                  <ul className="divide-y">
                    {group.notices.flatMap((notice) => {
                      const rule = field.value.find((row) => row.notice === notice);

                      return rule ? [<Row key={notice} rule={rule} onChange={change} />] : [];
                    })}
                  </ul>
                </div>
              ))}
            </div>
          );
        }}
      />
      <GuestMessages />
    </Section>
  );
};
