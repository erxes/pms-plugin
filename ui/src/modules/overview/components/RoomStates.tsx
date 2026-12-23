import { cn, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Section } from '~/components/Section.tsx';
import { roomStateFill } from '~/modules/rooms/utils/roomStates.ts';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';

type State = Outputs['report']['overview']['roomStates'][number];

const Segment = ({ state }: { state: State }) => {
  const cssVariables: Record<`--${string}`, string> = { '--share': String(state.count) };

  return <div className={cn('pms-share h-full', roomStateFill(state.key))} style={cssVariables} />;
};

/** Today's rooms by state: one bar split by share, and what each colour counts. */
export const RoomStates = ({ states }: { states: State[] }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const valueName = useLabel();
  const held = states.filter((state) => state.count > 0);

  return (
    <Section title={t('Rooms today')}>
      <div className="@container flex flex-col gap-3 p-4">
        <div aria-hidden="true" className="flex h-4 gap-px overflow-hidden rounded-full bg-muted">
          {held.map((state) => (
            <Segment key={state.key} state={state} />
          ))}
        </div>
        <ul className="grid grid-cols-2 gap-x-5 gap-y-2 @lg:grid-cols-3">
          {states.map((state) => (
            <li key={state.key} className="flex items-center gap-2 text-sm">
              <span className={cn('size-2 shrink-0 rounded-full', roomStateFill(state.key))} />
              <span className="text-muted-foreground">{valueName(state.key)}</span>
              <span className="ml-auto font-semibold tabular-nums">
                {format.number(state.count)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
};
