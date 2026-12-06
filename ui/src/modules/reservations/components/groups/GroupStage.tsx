import { ChoiceboxGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowDateTime } from '~/components/DateRows.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { pick } from '~/lib/form.ts';
import {
  GROUP_STAGES,
  type GroupStage as Stage,
  type GroupStageChoice,
} from '@/reservations/hooks/useGroupStage.ts';

export const HELD_UNTIL = 'heldUntil';

const StageOption = ({ value, name, text }: { value: Stage; name: string; text: string }) => (
  <div className="min-w-0 rounded-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
    <ChoiceboxGroup.Item value={value}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium wrap-break-word">{name}</span>
        <span className="text-xs font-normal text-foreground">{text}</span>
      </span>
    </ChoiceboxGroup.Item>
  </div>
);

/** The three ways to book the group; the form's save button does the one picked. */
export const GroupStage = ({
  choice,
  mayConfirm,
}: {
  choice: GroupStageChoice;
  mayConfirm: boolean;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <ChoiceboxGroup
        aria-label={t('group-stage', 'How to book the group')}
        value={choice.stage}
        onValueChange={(value) => choice.setStage(pick(GROUP_STAGES, value, choice.stage))}
      >
        <StageOption
          value="inquiry"
          name={t('Save inquiry')}
          text={t('group-inquiry-hint', 'Rooms stay on sale until you hold or confirm.')}
        />
        <StageOption
          value="hold"
          name={t('group-hold-option', 'Hold until a deadline')}
          text={t('group-hold-hint', 'The rooms are kept for the group until the deadline.')}
        />
        {mayConfirm && (
          <StageOption
            value="confirm"
            name={t('Confirm booking')}
            text={t('group-confirm-hint', 'The rooms are booked for the group.')}
          />
        )}
      </ChoiceboxGroup>
      {choice.stage === 'hold' && (
        <RowDateTime
          key={`${choice.timezone ?? ''}:${choice.proposed}`}
          label={t('group-hold-deadline', 'Hold until')}
          icon={FIELD_ICONS.date}
          hint={t('group-hold-deadline-hint', 'In the property’s time, no later than check-out.')}
          name={HELD_UNTIL}
          defaultValue={choice.deadline}
          onChange={choice.setDeadline}
        />
      )}
    </>
  );
};
