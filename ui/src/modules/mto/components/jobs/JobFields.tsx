import { IconChecklist, IconGift, IconListCheck } from '@tabler/icons-react';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowDate } from '~/components/DateRows.tsx';
import { RowInput, RowSelect, RowSwitch, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, optional, optionalNumber, pick, text } from '~/lib/form.ts';
import { EMPLOYMENT_TYPES, type MtoJob } from '@/mto/hooks/useMtoJobs.ts';

const linesOf = (form: FormData, name: string) =>
  text(form, name)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

export const offerOf = (form: FormData) => ({
  title: text(form, 'title'),
  employmentType: pick(EMPLOYMENT_TYPES, text(form, 'employmentType'), 'full_time'),
  location: text(form, 'location'),
  deadline: optional(form, 'deadline'),
  summary: text(form, 'summary'),
});

export const jobOf = (form: FormData) => ({
  ...offerOf(form),
  description: text(form, 'description'),
  responsibilities: linesOf(form, 'responsibilities'),
  requirements: linesOf(form, 'requirements'),
  benefits: linesOf(form, 'benefits'),
  salaryMin: optionalNumber(form, 'salaryMin'),
  salaryMax: optionalNumber(form, 'salaryMax'),
  salaryCurrency: text(form, 'salaryCurrency') || 'MNT',
  salaryNegotiable: checked(form, 'salaryNegotiable'),
  companyName: text(form, 'companyName'),
  contactEmail: text(form, 'contactEmail'),
  contactPhone: text(form, 'contactPhone'),
});

export const salaryUpsideDown = ({ salaryMin, salaryMax }: ReturnType<typeof jobOf>) =>
  salaryMin !== null && salaryMax !== null && salaryMin > salaryMax;

export const OfferFields = ({ job }: { job?: MtoJob }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Title')}
        icon={FIELD_ICONS.name}
        name="title"
        required
        maxLength={200}
        defaultValue={job?.title}
      />
      <RowSelect
        label={t('Employment type')}
        icon={FIELD_ICONS.type}
        name="employmentType"
        options={EMPLOYMENT_TYPES}
        defaultValue={job?.employmentType ?? 'full_time'}
      />
      <RowInput
        label={t('Location')}
        icon={FIELD_ICONS.address}
        name="location"
        maxLength={200}
        defaultValue={job?.location}
      />
      <RowDate
        label={t('Deadline')}
        hint={t('mto-job-deadline-hint', 'The last day to apply. Empty: open until taken off')}
        icon={FIELD_ICONS.date}
        name="deadline"
        defaultValue={job?.deadline ?? ''}
      />
      <RowTextarea
        label={t('Summary')}
        icon={FIELD_ICONS.note}
        name="summary"
        maxLength={2000}
        defaultValue={job?.summary}
      />
    </>
  );
};

const Duties = ({ job }: { job: MtoJob }) => {
  const { t } = useTranslation('pms');
  const lines = t('mto-job-lines-hint', 'One a line');

  return (
    <PanelSection title={t('Work')} nested>
      <RowTextarea
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        rows={4}
        maxLength={20_000}
        defaultValue={job.description}
      />
      <RowTextarea
        label={t('Responsibilities')}
        hint={lines}
        icon={IconChecklist}
        name="responsibilities"
        defaultValue={job.responsibilities.join('\n')}
      />
      <RowTextarea
        label={t('Requirements')}
        hint={lines}
        icon={IconListCheck}
        name="requirements"
        defaultValue={job.requirements.join('\n')}
      />
      <RowTextarea
        label={t('Benefits')}
        hint={lines}
        icon={IconGift}
        name="benefits"
        defaultValue={job.benefits.join('\n')}
      />
    </PanelSection>
  );
};

const Salary = ({ job }: { job: MtoJob }) => {
  const { t } = useTranslation('pms');
  const amount = { icon: FIELD_ICONS.amount, type: 'number', min: 0, step: 'any' };

  return (
    <PanelSection title={t('Salary')} nested>
      <RowInput
        {...amount}
        label={t('Salary from')}
        name="salaryMin"
        defaultValue={job.salaryMin ?? ''}
      />
      <RowInput
        {...amount}
        label={t('Salary to')}
        name="salaryMax"
        defaultValue={job.salaryMax ?? ''}
      />
      <RowInput
        label={t('Currency')}
        icon={FIELD_ICONS.currency}
        name="salaryCurrency"
        maxLength={12}
        defaultValue={job.salaryCurrency}
      />
      <RowSwitch
        label={t('Negotiable')}
        icon={FIELD_ICONS.amount}
        name="salaryNegotiable"
        defaultChecked={job.salaryNegotiable}
      />
    </PanelSection>
  );
};

const Contact = ({ job }: { job: MtoJob }) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('Contact')} nested>
      <RowInput
        label={t('Company')}
        hint={t('mto-job-company-hint', 'Empty: the company’s name at MTO')}
        icon={FIELD_ICONS.company}
        name="companyName"
        maxLength={200}
        defaultValue={job.companyName}
      />
      <RowInput
        label={t('Email')}
        icon={FIELD_ICONS.email}
        name="contactEmail"
        type="email"
        maxLength={254}
        defaultValue={job.contactEmail}
      />
      <RowInput
        label={t('Phone')}
        icon={FIELD_ICONS.phone}
        name="contactPhone"
        type="tel"
        maxLength={50}
        defaultValue={job.contactPhone}
      />
    </PanelSection>
  );
};

export const JobFields = ({ job }: { job: MtoJob }) => (
  <>
    <OfferFields job={job} />
    <Duties job={job} />
    <Salary job={job} />
    <Contact job={job} />
  </>
);
