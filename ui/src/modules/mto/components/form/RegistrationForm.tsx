import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconDeviceFloppy,
  IconSend,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, toast } from 'erxes-ui';
import { useAtom } from 'jotai';
import { type RefObject, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toastError } from '~/lib/errors.ts';
import { useLeaveGuard } from '~/lib/leaveGuard.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import {
  type Answers,
  asksBranches,
  BRANCH_QUESTION,
  choseBranches,
  type Form,
  groupShown,
  invalidTabs,
  type Tab,
} from '@/mto/forms/answers.ts';
import { registrationDraftState, type SavedDraft } from '@/mto/forms/draft.ts';
import type { MtoRegistration } from '@/mto/hooks/useMto.ts';
import { AnswerGroup, type FormTools } from './AnswerGroup.tsx';
import { BranchPicker } from './BranchPicker.tsx';
import { FormStepper } from './FormStepper.tsx';

const holdsBranches = (tab: Tab) =>
  tab.groups.some((group) => group.fields.some(({ key }) => key === BRANCH_QUESTION));

const useDraft = (initial: Answers, branchIds: string[], saved: SavedDraft | null) => {
  const [draft, setDraft] = useState(() =>
    saved
      ? { answers: saved.answers, branchIds: saved.branchIds }
      : { answers: initial, branchIds },
  );

  const [dirty, setDirty] = useState(false);

  return {
    ...draft,
    dirty,
    sent: () => setDirty(false),
    onEdit: (update: (answers: Answers) => Answers) => {
      setDirty(true);
      setDraft((previous) => {
        const answers = update(previous.answers);

        return { answers, branchIds: choseBranches(answers, 'No') ? [] : previous.branchIds };
      });
    },
    onBranches: (ids: string[]) => {
      setDirty(true);
      setDraft((previous) => ({ ...previous, branchIds: ids }));
    },
  };
};

const useSend = (renewal: boolean, onSent: () => void) => {
  const { t } = useTranslation('pms');

  const after = useAfterChange(() => {
    onSent();
    toast({
      variant: 'success',
      title: renewal
        ? t('mto-renewal-sent-toast', 'Renewal form sent to MTO')
        : t('mto-registration-sent', 'Registration sent to MTO'),
    });
  });

  const registration = useMutation(orpc.mto.submitRegistration.mutationOptions(after));
  const renewing = useMutation(orpc.mto.submitRenewal.mutationOptions(after));

  return renewal ? renewing : registration;
};

const issuesIn = (tabs: Tab[], answers: Answers) => {
  const invalid = invalidTabs({ tabs }, answers);

  return tabs.flatMap((tab, index) => (invalid.includes(tab.key) ? [index] : []));
};

const useSteps = (
  count: number,
  saved: SavedDraft | null,
  top: RefObject<HTMLDivElement | null>,
) => {
  const [step, setStep] = useState(saved?.step ?? 0);
  const [furthest, setFurthest] = useState(saved?.furthest ?? 0);
  const [validate, setValidate] = useState(false);

  const show = (index: number) => {
    setStep(index);
    setFurthest((reached) => Math.max(reached, index));
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return {
    current: Math.min(step, count - 1),
    furthest,
    validate,
    setValidate,
    show,
  };
};

const SaveButton = ({ onSave }: { onSave: () => void }) => {
  const { t } = useTranslation('pms');
  const [saved, setSaved] = useState(false);

  return (
    <Button
      variant="outline"
      onClick={() => {
        onSave();
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
        toast({
          variant: 'success',
          title: t('mto-draft-saved', 'Saved'),
          description: t(
            'mto-draft-saved-hint',
            'Saved in this browser. Send it to MTO when it is complete.',
          ),
        });
      }}
    >
      {saved ? <IconCheck className="text-success" /> : <IconDeviceFloppy />}
      {saved ? t('mto-draft-saved', 'Saved') : t('Save')}
    </Button>
  );
};

const StepFooter = ({
  index,
  last,
  renewal,
  sending,
  onBack,
  onNext,
  onSave,
  onSend,
}: {
  index: number;
  last: boolean;
  renewal: boolean;
  sending: boolean;
  onBack: () => void;
  onNext: () => void;
  onSave: () => void;
  onSend: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background/90 p-3 shadow-lg backdrop-blur">
      <Button variant="ghost" disabled={index === 0} onClick={onBack}>
        <IconArrowLeft />
        {t('Previous')}
      </Button>
      <div className="flex flex-wrap gap-2">
        <SaveButton onSave={onSave} />
        {last ? (
          <Button disabled={sending} onClick={onSend}>
            <IconSend />
            {renewal
              ? t('mto-send-renewal', 'Send the renewal to MTO')
              : t('mto-send-registration', 'Send the registration to MTO')}
          </Button>
        ) : (
          <Button onClick={onNext}>
            {t('Continue')}
            <IconArrowRight />
          </Button>
        )}
      </div>
    </div>
  );
};

const useRegistrationForm = (page: MtoRegistration, form: Form, renewal: boolean) => {
  const { t } = useTranslation('pms');
  const { registration } = page;

  const [stored, store] = useAtom(
    registrationDraftState(renewal ? `${registration.id}:renewal` : registration.id),
  );

  const [saved] = useState(stored);
  const top = useRef<HTMLDivElement>(null);

  const draft = useDraft(
    (renewal ? registration.renewalAnswers : registration.answers) ?? {},
    registration.branchIds,
    saved,
  );

  const send = useSend(renewal, () => {
    draft.sent();
    store(null);
  });

  const [uploaded, setUploaded] = useState<Record<string, string>>({});

  useUnsaved(draft.dirty);
  useLeaveGuard(draft.dirty && !send.isPending, {
    description: t('mto-leave', 'Your answers aren’t sent to MTO yet.'),
  });

  const { answers } = draft;
  const tabs = form.tabs.filter((tab) => tab.groups.some((group) => groupShown(group, answers)));
  const steps = useSteps(tabs.length, saved, top);

  const tools: FormTools = {
    locations: page.locations,
    names: { ...registration.fileNames, ...uploaded },
    onUploaded: (key, name) => setUploaded((names) => ({ ...names, [key]: name })),
    validate: steps.validate,
  };

  const goTo = (index: number) => {
    const [blocked] = issuesIn(tabs.slice(steps.current, Math.max(index, steps.current)), answers);

    if (blocked === undefined) return steps.show(index);

    steps.setValidate(true);
    steps.show(steps.current + blocked);
    toastError(t('mto-check-answers', 'Check the highlighted answers.'));
  };

  const submit = () => {
    const [invalid] = issuesIn(tabs, answers);

    if (invalid !== undefined) {
      steps.setValidate(true);
      steps.show(invalid);
      toastError(t('mto-check-answers', 'Check the highlighted answers.'));

      return;
    }

    const joins = choseBranches(answers, 'Yes');

    send.mutate({
      answers,
      branchIds: asksBranches(form) ? (joins ? draft.branchIds : []) : undefined,
    });
  };

  const save = () => {
    store({
      answers,
      branchIds: draft.branchIds,
      step: steps.current,
      furthest: steps.furthest,
    });
    draft.sent();
  };

  return {
    top,
    draft,
    tabs,
    steps,
    tools,
    goTo,
    submit,
    save,
    sending: send.isPending,
    issues: steps.validate ? issuesIn(tabs, answers) : [],
  };
};

export const RegistrationForm = ({
  page,
  form,
  renewal = false,
}: {
  page: MtoRegistration;
  form: Form;
  renewal?: boolean;
}) => {
  const { top, draft, tabs, steps, tools, goTo, submit, save, sending, issues } =
    useRegistrationForm(page, form, renewal);

  const current = tabs[steps.current];

  if (!current) return null;

  return (
    <div className="flex flex-col gap-5">
      <div ref={top} className="scroll-mt-4">
        <FormStepper
          titles={tabs.map(({ title }) => title)}
          current={steps.current}
          furthest={steps.furthest}
          issues={issues}
          onSelect={goTo}
        />
      </div>
      <section className="flex flex-col gap-5 rounded-xl border bg-background p-5 shadow-xs">
        <h3 className="text-lg leading-snug font-bold">{current.title}</h3>
        {current.groups.map((group) => (
          <AnswerGroup
            key={group.key}
            group={group}
            showTitle={group.title.trim() !== current.title.trim()}
            answers={draft.answers}
            tools={tools}
            onEdit={draft.onEdit}
          />
        ))}
        {holdsBranches(current) && choseBranches(draft.answers, 'Yes') && (
          <BranchPicker
            branches={page.branches}
            value={draft.branchIds}
            onChange={draft.onBranches}
          />
        )}
      </section>
      <StepFooter
        index={steps.current}
        last={steps.current === tabs.length - 1}
        renewal={renewal}
        sending={sending}
        onBack={() => steps.show(steps.current - 1)}
        onNext={() => goTo(steps.current + 1)}
        onSave={save}
        onSend={submit}
      />
    </div>
  );
};
