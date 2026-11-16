import { IconBuilding } from '@tabler/icons-react';
import { Breadcrumb, Button, buttonVariants, Empty, PageContainer, PageHeader } from 'erxes-ui';
import { type ElementType, Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Outputs } from '../lib/api.ts';
import { PropertySelect, useProperty } from '../lib/property.tsx';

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
  <PageHeader>
    <PageHeader.Start>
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
    {actions && <PageHeader.End>{actions}</PageHeader.End>}
  </PageHeader>
);

export const Page = ({
  icon,
  crumbs,
  actions,
  children,
}: {
  icon: ElementType;
  crumbs: Crumb[];
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <PageContainer>
    <Header icon={icon} crumbs={crumbs} actions={actions} />
    <div className="min-h-0 flex-1 overflow-auto">{children}</div>
  </PageContainer>
);

export type ActiveProperty = Outputs['property']['list']['items'][number];

export const ScopedPage = ({
  icon,
  crumbs,
  actions,
  children,
}: {
  icon: ElementType;
  crumbs: Crumb[];
  actions?: (property: ActiveProperty) => ReactNode;
  children: (property: ActiveProperty) => ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const { property, loading, error } = useProperty();

  return (
    <Page
      icon={icon}
      crumbs={crumbs}
      actions={
        <>
          <PropertySelect />
          {property && actions?.(property)}
        </>
      }
    >
      <ErrorText error={error} />
      {property && children(property)}
      {!property && !loading && !error && (
        <Empty className="h-full">
          <Empty.Header>
            <Empty.Media variant="icon">
              <IconBuilding />
            </Empty.Media>
            <Empty.Title>{t('no-property', 'Add a property first')}</Empty.Title>
            <Empty.Description>
              {t('no-property-hint', 'Rooms, prices and reservations belong to a property.')}
            </Empty.Description>
          </Empty.Header>
          <Empty.Content>
            <Link to="/pms/properties" className={buttonVariants({ variant: 'default' })}>
              {t('Properties')}
            </Link>
          </Empty.Content>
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
  <section className="flex flex-col gap-3">
    <header className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
    {children}
  </section>
);

export const ErrorText = ({ error }: { error: { message: string } | null | undefined }) =>
  error ? (
    <p role="alert" className="p-4 text-sm text-destructive">
      {error.message}
    </p>
  ) : null;

export const Field = ({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-2">
    <label htmlFor={htmlFor} className="text-sm font-medium">
      {label}
    </label>
    {children}
  </div>
);

export const Stat = ({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) => (
  <div className="flex flex-col gap-1 rounded-lg border p-4">
    <span className="text-xs text-muted-foreground">{label}</span>
    <span className="text-xl font-semibold">{value}</span>
    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
  </div>
);

export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
    {rows.map(([name, value]) => (
      <div key={name} className="flex flex-col gap-1">
        <dt className="text-xs text-muted-foreground">{name}</dt>
        <dd className="text-sm">{value}</dd>
      </div>
    ))}
  </dl>
);
