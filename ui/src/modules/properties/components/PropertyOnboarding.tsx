import { Section } from '~/components/Section.tsx';
import { IconArrowRight, IconCheck } from '@tabler/icons-react';
import { Button, Input, Label, useOpenRecord } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PageBody } from '~/components/Page.tsx';
import { useLabel } from '~/lib/format.ts';
import { RECORDS } from '~/lib/records.ts';
import type { PropertyDraft } from '@/properties/types/form.ts';
import { PROPERTY_TYPES } from '@/properties/utils/propertyValues.ts';

export interface PropertySetupProps {
  draft: PropertyDraft;
  onChange: (draft: PropertyDraft) => void;
}

export const PropertyOnboarding = ({ draft, onChange }: PropertySetupProps) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const { openNew } = useOpenRecord();
  const nameId = useId();
  const name = draft.name.trim();

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <PageBody width="form">
        <Section title={t('property-setup', 'Set up your first property')}>
          <form
            className="flex flex-col gap-6 p-4"
            onSubmit={(event) => {
              event.preventDefault();

              if (name) openNew(RECORDS.property.type, { ...draft, name, firstProperty: true });
            }}
          >
            <div className="space-y-2">
              <Label htmlFor={nameId}>{t('setup-property-name', 'Property name')}</Label>
              <Input
                id={nameId}
                required
                variant="bordered"
                autoComplete="off"
                placeholder={t('setup-name-example', 'e.g. Khentii Lodge')}
                value={draft.name}
                onChange={(event) => onChange({ ...draft, name: event.target.value })}
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                {t('setup-property-type', 'Property type')}
              </legend>
              <div className="flex flex-wrap gap-2">
                {PROPERTY_TYPES.map((type) => (
                  <label key={type} className="cursor-pointer">
                    <input
                      type="radio"
                      name="propertyType"
                      value={type}
                      checked={type === draft.type}
                      className="peer sr-only"
                      onChange={() => onChange({ ...draft, type })}
                    />
                    <span className="flex items-center gap-1 rounded-md border px-3 py-2 text-sm peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:text-primary-text peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                      {draft.type === type && <IconCheck aria-hidden className="size-3" />}
                      {label(type)}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="space-y-3">
              <Button type="submit" disabled={!name}>
                {t('Continue')} <IconArrowRight aria-hidden />
              </Button>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t('setup-next-details', 'Next, choose your currency and time zone.')}
              </p>
            </div>
          </form>
        </Section>
      </PageBody>
    </div>
  );
};
