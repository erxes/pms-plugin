import { IconBuilding, IconRefresh } from '@tabler/icons-react';
import {
  AppBreadcrumb,
  Button,
  buttonVariants,
  cn,
  type Crumb,
  Empty,
  PageContainer,
  PageHeader,
  ScrollArea,
  Separator,
} from 'erxes-ui';
import { type ComponentType, type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ReadOnlyNotice } from '~/lib/access.tsx';
import { toastError, useErrorText } from '~/lib/errors.ts';
import { type useProperty, useScopeProblem } from '~/lib/property.tsx';
import { type ActiveProperty, ScopedPropertyContext } from '~/lib/scopedProperty.ts';

/** The page's title bar. `nav` follows the breadcrumb, after a rule: the page's own tabs. */
export const Header = ({
  icon: Icon,
  crumbs,
  nav,
  actions,
}: {
  icon: ComponentType<{ className?: string }>;
  crumbs: Crumb[];
  nav?: ReactNode;
  actions?: ReactNode;
}) => (
  <>
    <PageHeader variant="wrap">
      <PageHeader.Start variant="flush" className="min-w-0 flex-initial flex-wrap">
        <AppBreadcrumb
          items={crumbs.map((crumb, index) => (index === 0 ? { ...crumb, icon: Icon } : crumb))}
        />
        {nav && (
          <>
            <Separator orientation="vertical" className="hidden h-4 sm:block" />
            {nav}
          </>
        )}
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
  nav,
  actions,
  children,
  fixed = false,
}: {
  icon: ComponentType<{ className?: string }>;
  crumbs: Crumb[];
  nav?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  fixed?: boolean;
}) => (
  <PageContainer>
    <Header icon={icon} crumbs={crumbs} nav={nav} actions={actions} />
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

const BODY_WIDTHS = {
  /** Work screens that use the whole width: POS, kitchen, front desk, calendar, floor plans. */
  full: '',
  /** Dashboards, the day close and reports, as core's home page. */
  wide: 'max-w-6xl',
  /** Settings, registration and onboarding forms, as core's settings pages. */
  form: 'max-w-4xl',
};

/** A page's content under its header: one gutter and one gap, at one of three widths. */
export const PageBody = ({
  width,
  className,
  children,
}: {
  width: keyof typeof BODY_WIDTHS;
  className?: string;
  children: ReactNode;
}) => (
  <div
    className={cn(
      'mx-auto flex w-full min-w-0 flex-col gap-4 p-4 lg:p-6',
      BODY_WIDTHS[width],
      className,
    )}
  >
    {children}
  </div>
);

export type { ActiveProperty };

export const ScopedPage = ({
  scope,
  icon,
  crumbs,
  nav,
  actions,
  children,
  fixed,
}: {
  scope: ReturnType<typeof useProperty>;
  icon: ComponentType<{ className?: string }>;
  crumbs: Crumb[];
  nav?: ReactNode;
  actions?: ReactNode;
  children: (property: ActiveProperty) => ReactNode;
  fixed?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { property, loading, error } = scope;
  const problem = useScopeProblem(scope);

  return (
    <Page
      icon={icon}
      fixed={fixed}
      crumbs={crumbs}
      nav={property && nav}
      actions={property && actions}
    >
      <ErrorText error={error} />
      {property && (
        <ScopedPropertyContext value={property}>{children(property)}</ScopedPropertyContext>
      )}
      {!property && !loading && !error && (
        <Empty className="flex-1">
          <Empty.Header>
            <Empty.Media variant="icon">
              <IconBuilding />
            </Empty.Media>
            <Empty.Title>{problem.title}</Empty.Title>
            <Empty.Description>{problem.hint}</Empty.Description>
          </Empty.Header>
          {problem.toList && (
            <Empty.Content>
              <Link to="/pms" className={buttonVariants({ variant: 'default' })}>
                {t('Properties')}
              </Link>
            </Empty.Content>
          )}
        </Empty>
      )}
    </Page>
  );
};

/**
 * Why a read or a save failed, scrolled into view when it appears. With `tries`, a form's count
 * of Save presses, it is also a toast, again after each press it answers; with `onRetry`, a
 * button to read again beside it.
 */
export const ErrorText = ({
  error,
  lead,
  tries,
  onRetry,
  retrying = false,
}: {
  error: unknown;
  /** What failed, said before the error itself. */
  lead?: string;
  tries?: number;
  onRetry?: () => void;
  retrying?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();
  const message = error ? errorText(error) : '';
  const ref = useRef<HTMLParagraphElement>(null);

  // A failure below the fold of a long form would otherwise go unseen.
  useEffect(() => {
    if (!message) return;

    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    if (tries !== undefined) toastError(message);
  }, [message, tries]);

  if (!message) return null;

  const text = (
    <p ref={ref} role="alert" className={cn('text-sm text-destructive-text', !onRetry && 'p-4')}>
      {lead && `${lead} `}
      {message}
    </p>
  );

  if (!onRetry) return text;

  return (
    <div className="flex flex-wrap items-center gap-2 p-4">
      {text}
      <Button type="button" variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
        <IconRefresh />
        {t('Retry')}
      </Button>
    </div>
  );
};
