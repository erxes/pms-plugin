import { memberQueries } from '@erxes/core-contract/client';
import { CORE_ACTOR, WEBSITE_ACTOR } from '@pms/api/actors';
import { useQuery } from '@tanstack/react-query';
import { MEMBER_CONTENT_TYPE, memberName, PanelFormRow, RecordChip, SelectMember } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';

export const MemberField = ({
  label,
  name,
  defaultValue,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const [value, setValue] = useState(defaultValue ?? null);

  return (
    <PanelFormRow label={label} icon={FIELD_ICONS.member} htmlFor={id}>
      <SelectMember.Field
        id={id}
        value={value}
        onValueChange={setValue}
        members={memberQueries}
        placeholder={t('Nobody')}
        noneLabel={t('Nobody')}
      />
      <input type="hidden" name={name} value={value ?? ''} />
    </PanelFormRow>
  );
};

const Person = ({ id, plain }: { id: string; plain: boolean }) => {
  const { t } = useTranslation('pms');
  const team = useQuery({ ...memberQueries.team, retry: false });
  const active = team.data?.data.find((member) => member.id === id);

  const other = useQuery({
    ...memberQueries.byIds([id]),
    enabled: team.isSuccess && !active,
    retry: false,
  });

  const member = active ?? other.data?.data.find((candidate) => candidate.id === id);
  const loading = team.isPending || (team.isSuccess && !active && other.isPending);

  if (!member && !loading) {
    return <span className="text-muted-foreground">{t('Member unavailable')}</span>;
  }

  if (plain) return <span className="truncate">{member ? memberName(member) : ''}</span>;

  return (
    <span className="min-w-0">
      <RecordChip
        record={{ contentType: MEMBER_CONTENT_TYPE, contentId: id }}
        name={member ? memberName(member) : ''}
        avatarUrl={member?.avatarUrl}
        loading={loading}
        failed={false}
      />
    </span>
  );
};

/**
 * Who did it, or who it is assigned to: a member as a chip that opens them in core's side
 * panel (or as plain text inside a button, `plain`), the website or erxes itself by name when
 * no member acted, "Nobody" with none.
 */
export const MemberName = ({ id, plain = false }: { id: string | null; plain?: boolean }) => {
  const { t } = useTranslation('pms');

  if (!id) return <span className="text-muted-foreground">{t('Nobody')}</span>;

  if (id === WEBSITE_ACTOR) return t('Website');

  if (id === CORE_ACTOR) return t('actor-core', 'erxes (system)');

  return <Person id={id} plain={plain} />;
};
