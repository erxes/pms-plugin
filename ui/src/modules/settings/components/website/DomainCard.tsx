import { useMutation } from '@tanstack/react-query';
import { Button, Input, Label } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';

/** The public booking site's host name: the website's own, never sent to core. */
export const DomainCard = ({ domain, propertyId }: { domain: string; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const [value, setValue] = useState(domain);
  const save = useMutation(orpc.website.setDomain.mutationOptions(useAfterChange()));

  useUnsaved(value !== domain);

  return (
    <Section
      id="website"
      title={t('Booking website')}
      description={t('website-domain-card-hint', 'The site where guests book this property.')}
    >
      <form
        className="flex flex-col gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ propertyId, domain: value });
        }}
      >
        <Label htmlFor={id}>{t('website-domain', 'Domain')}</Label>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            className="max-w-xs"
            value={value}
            maxLength={253}
            aria-describedby={`${id}-hint`}
            onChange={(event) => setValue(event.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={save.isPending}>
            {t('Save domain')}
          </Button>
        </div>
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {t('website-domain-hint', 'The public booking site address, such as book.example.mn.')}
        </span>
      </form>
    </Section>
  );
};
