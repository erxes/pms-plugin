import { IconBuilding } from '@tabler/icons-react';
import {
  Breadcrumb,
  Button,
  buttonVariants,
  Empty,
  PageContainer,
  PageHeader,
  ScrollArea,
} from 'erxes-ui';
import { type ElementType, Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Outputs } from '~/lib/api.ts';
import { ReadOnlyNotice, useAccess } from '~/lib/access.tsx';
import { ErrorMessage } from '~/lib/errors.ts';
import { PropertySelect, type useProperty } from '~/lib/property.tsx';
import { PROPERTY_SETTINGS } from '@/settings/utils/sections.ts';

export interface Crumb {
  label: string;
  to?: string;
}

export const Header = ({
  icon: Icon,
  crumbs,
  actions,
}: {
  icon: ElementType;
  crumbs: Crumb[];
  actions?: ReactNode;
}) => (
  <>
    <PageHeader variant="wrap">
      <PageHeader.Start variant="flush">
        <Breadcrumb>
          <Breadcrumb.List>
            {crumbs.map((crumb, index) => (
              <Fragment key={`${crumb.label}|${crumb.to ?? ''}`}>
                <Breadcrumb.Item>
                  {crumb.to ? (
                    <Link to={crumb.to} className={buttonVariants({ variant: 'ghost' })}>
                      {index === 0 && <Icon />}
                      {crumb.label}
                    </Link>
                  ) : (
                    <Button variant="ghost" tabIndex={-1}>
                      {index === 0 && <Icon />}
                      {crumb.label}
                    </Button>
                  )}
                </Breadcrumb.Item>
                {index < crumbs.length - 1 && <Breadcrumb.Separator />}
              </Fragment>
            ))}
          </Breadcrumb.List>
        </Breadcrumb>
      </PageHeader.Start>
      {actions && (
        <PageHeader.End>
          <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>
        </PageHeader.End>
      )}
    </PageHeader>
    <ReadOnlyNotice />
  </>
);

export const Page = ({
  icon,
  crumbs,
  actions,
  toolbar,
  children,
  fixed = false,
}: {
  icon: ElementType;
  crumbs: Crumb[];
  actions?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
  fixed?: boolean;
}) => (
  <PageContainer>
    <Header icon={icon} crumbs={crumbs} actions={actions} />
    {toolbar}
    {/* Its viewport takes focus, so the keyboard scrolls a page with nothing else to focus. */}
    {fixed ? (
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    ) : (
      <ScrollArea
        className="min-h-0 flex-1"
        viewportClassName="[&>div]:flex [&>div]:min-h-full [&>div]:flex-col"
      >
        {children}
      </ScrollArea>
    )}
  </PageContainer>
);

export const PageContent = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-4 p-4 sm:p-6">{children}</div>
);

export type ActiveProperty = Outputs['property']['list']['items'][number];

export const ScopedPage = ({
  scope,
  icon,
  crumbs,
  actions,
  toolbar,
  children,
  fixed,
}: {
  scope: ReturnType<typeof useProperty>;
  icon: ElementType;
  crumbs: Crumb[];
  actions?: ReactNode;
  toolbar?: ReactNode;
  children: (property: ActiveProperty) => ReactNode;
  fixed?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { property, loading, error } = scope;
  const { can } = useAccess();

  return (
    <Page
      icon={icon}
      fixed={fixed}
      crumbs={crumbs}
      toolbar={property ? toolbar : undefined}
      actions={
        <>
          <PropertySelect scope={scope} />
          {property && actions}
        </>
      }
    >
      <ErrorText error={error} />
      {property && children(property)}
      {!property && !loading && !error && (
        <Empty className="flex-1">
          <Empty.Header>
            <Empty.Media variant="icon">
              <IconBuilding />
            </Empty.Media>
            <Empty.Title>{t('no-property', 'Add a property first')}</Empty.Title>
            <Empty.Description>
              {t('no-property-hint', 'Rooms, prices and reservations belong to a property.')}
            </Empty.Description>
          </Empty.Header>
          {can(['pms.settings.manage', 'pms.property.view']) && (
            <Empty.Content>
              <Link to={PROPERTY_SETTINGS} className={buttonVariants({ variant: 'default' })}>
                {t('Properties')}
              </Link>
            </Empty.Content>
          )}
        </Empty>
      )}
    </Page>
  );
};

export const Section = ({
  title,
  actions,
  children,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <section className="@container flex flex-col gap-3">
    <header className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
    {children}
  </section>
);

export const ErrorText = ({ error }: { error: unknown }) =>
  error ? (
    <p role="alert" className="p-4 text-sm text-destructive">
      <ErrorMessage error={error} />
    </p>
  ) : null;
