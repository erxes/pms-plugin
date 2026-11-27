import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { Blank } from './Blank.tsx';

/** A card, panel or form with no property to belong to: it links to the properties list. */
export const NoProperty = ({ hint }: { hint?: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return (
    <Blank
      icon={FIELD_ICONS.property}
      title={t('no-property', 'Add a property first')}
      hint={hint ?? t('no-property-hint', 'Rooms, prices and reservations belong to a property.')}
      action={
        can('pms.property.view') && (
          <Link to="/pms" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {t('Properties')}
          </Link>
        )
      }
    />
  );
};
