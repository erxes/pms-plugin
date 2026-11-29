import { IconAlertTriangle, IconChecklist, IconCircleCheck } from '@tabler/icons-react';
import { Alert, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailSection, Loaded } from '~/components/Panel.tsx';
import { RecordRow } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { TabBody } from '~/components/TabBody.tsx';
import { ListingPreview } from '@/channels/components/ListingPreview.tsx';
import { useChannel, useListingPack } from '@/channels/hooks/useChannel.ts';
import { useIssueText } from '@/channels/hooks/useIssueText.ts';
import type { ListingPack } from '@/channels/types/channel.ts';
import { issuesByTarget, TARGET_RECORDS, targetName } from '@/channels/utils/listingIssues.ts';

const GROUP_TITLES = {
  property: 'Property',
  roomType: 'Room types',
  ratePlan: 'Rate plans',
} as const;

/** Whether the OTAs can sell the property as it is. */
const Verdict = ({ pack }: { pack: ListingPack }) => {
  const { t } = useTranslation('pms');

  if (!pack.ready) {
    return (
      <Alert variant="destructive">
        <IconAlertTriangle />
        <Alert.Title>{t('listing-not-ready', 'The OTAs can’t sell it yet')}</Alert.Title>
        <Alert.Description>
          {t('listing-not-ready-hint', 'Fix the errors below; each one opens where you fix it.')}
        </Alert.Description>
      </Alert>
    );
  }

  return (
    <Alert>
      <IconCircleCheck />
      <Alert.Title>{t('listing-ready', 'The OTAs can sell it')}</Alert.Title>
      {pack.issues.length > 0 && (
        <Alert.Description>
          {t('listing-warnings-hint', 'Fixing the warnings below ranks it higher on the OTAs.')}
        </Alert.Description>
      )}
    </Alert>
  );
};

const Checklist = ({ pack }: { pack: ListingPack }) => {
  const { t } = useTranslation('pms');
  const textOf = useIssueText(pack);

  return issuesByTarget(pack.issues).map(({ target, issues }) => (
    <DetailSection key={target} title={t(GROUP_TITLES[target])} icon={IconChecklist}>
      <ul className="divide-y">
        {issues.map((issue) => {
          const text = textOf(issue);

          return (
            <RecordRow
              key={`${issue.id}:${text}`}
              contentType={TARGET_RECORDS[target]}
              contentId={issue.id}
              name={text}
              amount={<StatusBadge status={issue.severity} />}
              status={targetName(pack, issue)}
            />
          );
        })}
      </ul>
    </DetailSection>
  ));
};

const Listing = ({ propertyId }: { propertyId: string }) => (
  <Loaded query={useListingPack(propertyId)}>
    {(pack) => (
      <>
        <Verdict pack={pack} />
        <Checklist pack={pack} />
        <ListingPreview pack={pack} />
      </>
    )}
  </Loaded>
);

/** What the OTAs ask of the property that it lacks, each opening its fix, then what they get. */
export const ChannelListing = ({ contentId }: TRecordSlotProps) => (
  <TabBody>
    <Loaded query={useChannel(contentId)}>
      {(channel) => <Listing propertyId={channel.propertyId} />}
    </Loaded>
  </TabBody>
);
