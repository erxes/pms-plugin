import { IconAlertCircle, IconCheck } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

const RING = 2 * Math.PI * 20;

type StepState = 'done' | 'current' | 'issue' | 'idle';

const ProgressRing = ({ done, total }: { done: number; total: number }) => (
  <div className="relative size-14 shrink-0">
    <svg viewBox="0 0 48 48" className="size-14 -rotate-90" aria-hidden>
      <circle cx="24" cy="24" r="20" fill="none" strokeWidth="4" className="stroke-muted" />
      <circle
        cx="24"
        cy="24"
        r="20"
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        className="stroke-success"
        strokeDasharray={RING}
        strokeDashoffset={RING * (1 - done / total)}
      />
    </svg>
    <span className="absolute inset-0 flex items-center justify-center text-xs font-bold">
      {Math.round((done / total) * 100)}%
    </span>
  </div>
);

const StepDot = ({ index, state }: { index: number; state: StepState }) => (
  <span
    className={cn(
      'flex size-8 items-center justify-center rounded-full border-2 text-xs font-bold transition-colors',
      state === 'done' && 'border-success bg-success text-white',
      state === 'current' &&
        'border-primary bg-primary text-primary-foreground ring-4 ring-primary/20',
      state === 'issue' && 'border-destructive bg-background text-destructive-text',
      state === 'idle' &&
        'border-border bg-background text-muted-foreground group-hover:border-primary/50',
    )}
  >
    {state === 'done' && <IconCheck className="size-4" stroke={3} />}
    {state === 'issue' && <IconAlertCircle className="size-4" />}
    {(state === 'current' || state === 'idle') && index + 1}
  </span>
);

const StepItem = ({
  index,
  title,
  state,
  last,
  reached,
  onSelect,
}: {
  index: number;
  title: string;
  state: StepState;
  last: boolean;
  reached: boolean;
  onSelect: (index: number) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <li data-step={index} className="flex items-start">
      <button
        type="button"
        aria-current={state === 'current' ? 'step' : undefined}
        title={state === 'issue' ? t('mto-step-check', 'Check') : undefined}
        onClick={() => onSelect(index)}
        className="group flex w-24 flex-col items-center gap-1.5 text-center"
      >
        <StepDot index={index} state={state} />
        <span
          className={cn(
            'line-clamp-2 text-xs leading-tight',
            state === 'done' && 'font-medium text-success-text',
            state === 'current' && 'font-semibold text-foreground',
            state === 'issue' && 'font-medium text-destructive-text',
            state === 'idle' && 'text-muted-foreground',
          )}
        >
          {title}
        </span>
      </button>
      {!last && (
        <span className="mt-4 h-0.5 w-8 shrink-0 overflow-hidden rounded-full bg-border">
          <span
            className={cn(
              'block h-full w-full origin-left bg-success transition-transform duration-300',
              reached ? 'scale-x-100' : 'scale-x-0',
            )}
          />
        </span>
      )}
    </li>
  );
};

const useCentered = (current: number) => {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const strip = scroller.current;
    const item = strip?.querySelector(`[data-step="${current}"]`);

    if (!strip || !item) return;

    const box = strip.getBoundingClientRect();
    const at = item.getBoundingClientRect();

    strip.scrollTo({
      left: strip.scrollLeft + at.left + at.width / 2 - (box.left + box.width / 2),
      behavior: 'smooth',
    });
  }, [current]);

  return scroller;
};

export const FormStepper = ({
  titles,
  current,
  furthest,
  issues,
  onSelect,
}: {
  titles: string[];
  current: number;
  furthest: number;
  issues: number[];
  onSelect: (index: number) => void;
}) => {
  const { t } = useTranslation('pms');
  const scroller = useCentered(current);
  const total = titles.length;
  const done = Math.min(furthest, total);

  const stateOf = (index: number): StepState => {
    if (index === current) return 'current';

    if (issues.includes(index)) return 'issue';

    return index < furthest ? 'done' : 'idle';
  };

  return (
    <div className="overflow-hidden rounded-xl border bg-background shadow-xs">
      <div className="flex items-center gap-4 bg-linear-to-r from-primary/10 via-primary/5 to-transparent p-4">
        <ProgressRing done={done} total={total} />
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {t('mto-step-of', 'Step {{step}} of {{count}}', { step: current + 1, count: total })}
          </p>
          <h3 className="truncate text-base font-bold">{titles[current]}</h3>
          <p className="text-xs text-muted-foreground">
            {t('mto-steps-done', '{{count}} steps done', { count: done })}
          </p>
        </div>
      </div>
      <div ref={scroller} className="overflow-x-auto px-4 pt-3 pb-4">
        <ol className="flex min-w-max items-start">
          {titles.map((title, index) => (
            <StepItem
              key={title}
              index={index}
              title={title}
              state={stateOf(index)}
              last={index === total - 1}
              reached={index < furthest}
              onSelect={onSelect}
            />
          ))}
        </ol>
      </div>
    </div>
  );
};
