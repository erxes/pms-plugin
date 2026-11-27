import { IconDownload } from '@tabler/icons-react';
import { buttonVariants, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Outlet } from '@/restaurant/types.ts';
import { PrintButton } from './PrintButton.tsx';
import { fileNameOf, useTableQr } from './qr.ts';

/** Where the property's website domain is set; QR codes need it. */
const SiteMissing = () => {
  const { t } = useTranslation('pms');

  return (
    <p className="text-xs text-muted-foreground">
      {t('qr-needs-site', 'Set the website’s domain to make QR codes.')}{' '}
      <Link to="/pms/settings/website" className="underline">
        {t('Website')}
      </Link>
    </p>
  );
};

/**
 * A saved table's QR code and its PNG and SVG downloads. The code holds the table's id, so it
 * keeps working when the table moves or is renamed.
 */
export const TableQr = ({
  outlet,
  tableId,
  name,
  hall,
}: {
  outlet: Outlet;
  tableId: string;
  name: string;
  hall: string;
}) => {
  const { t } = useTranslation('pms');
  const { link, codes } = useTableQr(outlet.siteDomain, tableId);

  if (!link) return <SiteMissing />;

  if (!codes) return <Skeleton className="size-28" />;

  const file = fileNameOf(name);

  return (
    <div className="flex items-start gap-3">
      <img
        src={codes.png}
        alt={t('qr-alt', 'QR code for table {{name}}', { name })}
        className="size-28 rounded-md border"
      />
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <a
            href={codes.png}
            download={`${file}.png`}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            <IconDownload />
            PNG
          </a>
          <a
            href={codes.svgUrl}
            download={`${file}.svg`}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            <IconDownload />
            SVG
          </a>
          <PrintButton outlet={outlet} hall={hall} tables={[{ id: tableId, name }]} single />
        </div>
        <p className="text-xs break-all text-muted-foreground">{link}</p>
      </div>
    </div>
  );
};
