import { orpc as core } from '@erxes/core-contract/client';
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
import { Section } from '@/settings/components/form/Section.tsx';
import { GuestMessages } from './GuestMessages.tsx';
import { GROUPS, META } from '@/settings/constants/noticeMeta.ts';
import type { NoticeRule, SettingsValues } from '@/settings/types/settings.ts';
import { pmsMembers } from '~/lib/members.ts';
import { useRoles as usePmsRoles } from '@/settings/hooks/useStaff.ts';

const MANAGERS = new Set(['owner', 'admin']);

/**
 * What a rule's `roles` can name: core's owner and admin, who hold every PMS right, then the
 * PMS roles, each as `{ key, name }`; empty until they load.
 */
const useRoles = () => {
  const managers = (useQuery(core.roles.list.queryOptions()).data?.data ?? []).filter((role) =>
    MANAGERS.has(role.key),
  );

  const pms = usePmsRoles().data?.items ?? [];

  return [...managers, ...pms.map((role) => ({ key: role.id, name: role.name }))];
};

const useSummary = (rule: NoticeRule) => {
  const { t } = useTranslation('pms');
  const roles = useRoles();
  const members = useMembersById(rule.userIds, pmsMembers);
  const meta = META[rule.notice];

  const parts = [
    ...rule.roles.map((key) => t(roles.find((role) => role.key === key)?.name ?? key)),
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
  const members = useMemberOptions(pmsMembers, true, rule.userIds);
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
            className="h-auto min-h-7 max-w-full justify-start text-left sm:w-72"
          />
        }
      >
        <IconUsers />
        <span className="sr-only">{t('Who gets {{notice}}:', { notice: t(meta.label) })}</span>
        <span className="min-w-0 leading-snug wrap-anywhere whitespace-normal">{summary}</span>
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
                {t(role.name)}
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
    <li className="flex items-start gap-4 py-3 sm:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <label htmlFor={id} className="text-sm font-medium">
            {t(meta.label)}
          </label>
          <span className="text-xs text-muted-foreground">{t(meta.hint)}</span>
        </div>
        <Recipients rule={rule} disabled={!rule.on} onChange={onChange} />
      </div>
      <Switch id={id} checked={rule.on} onCheckedChange={(on) => onChange({ ...rule, on })} />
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
