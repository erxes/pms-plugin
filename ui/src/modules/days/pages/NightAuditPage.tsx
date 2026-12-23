import { IconLockOpen, IconMoonStars } from '@tabler/icons-react';
import { Button, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DayBar } from '~/components/DayBar.tsx';
import { type ActiveProperty, ErrorText, PageBody, ScopedPage } from '~/components/Page.tsx';
import { Section } from '~/components/Section.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { ScopedPropertyContext } from '~/lib/scopedProperty.ts';
import { AuditChecklist } from '@/days/components/AuditChecklist.tsx';
import { CloseDay, useCloseReason } from '@/days/components/CloseDay.tsx';
import { DayAlert } from '@/days/components/DayAlert.tsx';
import { DayExport, DayNumbers, DayReport } from '@/days/components/DayReport.tsx';
import { ReopenForm } from '@/days/components/ReopenForm.tsx';
import { type DayClose, useDayClose } from '@/days/hooks/useDayClose.ts';
import type { Audit } from '@/days/types.ts';
import type { AuditGroups } from '@/days/utils/auditGroups.ts';

interface DayProps {
  property: ActiveProperty;
  audit: Audit;
  state: DayClose;
}

/** An open day's checklist: what stops the close, what to look at, and how far along it is. */
const OpenDay = ({ property, audit, groups, state }: DayProps & { groups: AuditGroups }) => {
  const { t } = useTranslation('pms');
  const reason = useCloseReason(audit, groups.reason);

  const progress = t('audit-progress', '{{clear}} / {{total}} ready', {
    clear: groups.clearCount,
    total: groups.total,
  });

  return (
    <Section title={t('Audit checks')} description={reason ? `${progress} · ${reason}` : progress}>
      <AuditChecklist
        scope={{ propertyId: property.id, day: audit.day, currency: audit.currency }}
        groups={groups.groups}
        onTick={state.tick}
      />
      <p className="border-t px-4 py-3 text-sm text-muted-foreground">
        {t(
          'audit-open-hint',
          'A day nobody closes closes on its own at {{time}} once nothing stops it, unless it was reopened.',
          { time: audit.dayClosesAt },
        )}
      </p>
    </Section>
  );
};

/** The header's actions: close an open day; export, print or reopen a closed one. */
const DayActions = ({ property, audit, state }: DayProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const groups = state.groups;
  const reason = useCloseReason(audit, groups ? groups.reason : null);

  if (!audit.locked) {
    return (
      <CloseDay propertyId={property.id} audit={audit} ticked={state.ticked} reason={reason} />
    );
  }

  const reopenable =
    audit.close !== null &&
    audit.close.day === audit.closedThrough &&
    audit.reopenAsked === null &&
    can('pms.day.reopen');

  return (
    <ScopedPropertyContext value={property}>
      {audit.close && <DayExport property={property} audit={audit} />}
      {reopenable && (
        <Button
          size="sm"
          variant="outline"
          disabled={state.reopening}
          onClick={() => state.setReopening(true)}
        >
          <IconLockOpen aria-hidden />
          {t('Reopen')}
        </Button>
      )}
    </ScopedPropertyContext>
  );
};

const DayBody = ({ property, state }: { property: ActiveProperty; state: DayClose }) => {
  const { audit, groups } = state;

  return (
    <PageBody width="wide" className="@container">
      <ErrorText error={audit.error} />
      {audit.isPending && <Skeleton className="h-56" />}
      {audit.data && (
        <>
          <DayAlert propertyId={property.id} audit={audit.data} onPick={state.pick} />
          {state.reopening && audit.data.close && (
            <ReopenForm
              propertyId={property.id}
              closeId={audit.data.close.id}
              onDone={() => state.setReopening(false)}
            />
          )}
          {audit.data.locked && <DayReport propertyId={property.id} audit={audit.data} />}
          {!audit.data.locked && groups && (
            <>
              <OpenDay property={property} audit={audit.data} groups={groups} state={state} />
              <DayNumbers propertyId={property.id} audit={audit.data} />
            </>
          )}
        </>
      )}
    </PageBody>
  );
};

/**
 * The day close: an open day's checklist with a fix on each row and the one action that closes
 * it; a closed day's report, to export, print or reopen.
 */
export const NightAuditPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();
  const state = useDayClose(scope.property?.id);
  const audit = state.audit.data;

  return (
    <ScopedPage
      scope={scope}
      icon={IconMoonStars}
      crumbs={[{ label: t('Night audit') }]}
      nav={
        audit && (
          <DayBar
            day={audit.day}
            today={audit.nextDay}
            last={audit.nextDay}
            todayLabel={t('Business day')}
            setDay={state.pick}
          />
        )
      }
      actions={
        scope.property &&
        audit && <DayActions property={scope.property} audit={audit} state={state} />
      }
    >
      {(property) => <DayBody property={property} state={state} />}
    </ScopedPage>
  );
};
