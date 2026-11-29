import { Badge } from 'erxes-ui';
import { otaName } from '@/channels/utils/otaNames.ts';

/** The OTA a reservation came from and the number the guest knows, as "Trip.com 1128890452". */
export const OtaBadge = ({ ota, reference }: { ota: string; reference: string | null }) => (
  <Badge variant="info">{[otaName(ota), reference].filter(Boolean).join(' ')}</Badge>
);
