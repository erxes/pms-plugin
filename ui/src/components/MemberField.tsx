import { CORE_ACTOR, WEBSITE_ACTOR } from '@pms/api/actors';
import { useQuery } from '@tanstack/react-query';
import { MEMBER_CONTENT_TYPE, memberName, PanelFormRow, RecordChip, SelectMember } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { assignableMembers, pmsMembers, type Work } from '~/lib/members.ts';

/** Whom to give the work to: the picker lists those in the property whose role does it. */
export const MemberField = ({
  label,
  name,
  defaultValue,
  propertyId,
  work,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  propertyId: string | undefined;
  work: Work;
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
        members={assignableMembers(propertyId, work)}
        placeholder={t('Unassigned')}
        noneLabel={t('Unassigned')}
      />
      <input type="hidden" name={name} value={value ?? ''} />
    </PanelFormRow>
  );
};

/** "Zolbayar Byambadorj" as "Zolbayar B.": the first name whole, the rest as initials. */
const shortName = (name: string) => {
  const [first = '', ...rest] = name.trim().split(/\s+/u);

  return [first, ...rest.map((part) => `${part.charAt(0)}.`)].join(' ');
};

const Person = ({ id, plain, short }: { id: string; plain: boolean; short: boolean }) => {
  const { t } = useTranslation('pms');
  const team = useQuery({ ...pmsMembers.team, retry: false });
  const active = team.data?.data.find((member) => member.id === id);

  const other = useQuery({
    ...pmsMembers.byIds([id]),
    enabled: !team.isPending && !active,
    retry: false,
  });

  const member = active ?? other.data?.data.find((candidate) => candidate.id === id);
  const loading = team.isPending || (!active && other.isPending);

  if (!member && !loading) {
    return <span className="text-muted-foreground">{t('Member unavailable')}</span>;
  }

  const full = member ? memberName(member) : '';
  const name = short ? shortName(full) : full;

  if (plain) return <span className="truncate">{name}</span>;

  return (
    <span className="min-w-0">
      <RecordChip
        record={{ contentType: MEMBER_CONTENT_TYPE, contentId: id }}
        name={name}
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
 * no member acted, "Unassigned" with none. `short` keeps the first name and initials, for a
 * narrow column.
 */
export const MemberName = ({
  id,
  plain = false,
  short = false,
}: {
  id: string | null;
  plain?: boolean;
  short?: boolean;
}) => {
  const { t } = useTranslation('pms');

  if (!id) return <span className="text-muted-foreground">{t('Unassigned')}</span>;

  if (id === WEBSITE_ACTOR) return t('Website');

  if (id === CORE_ACTOR) return t('actor-core', 'erxes (system)');

  return <Person id={id} plain={plain} short={short} />;
};
