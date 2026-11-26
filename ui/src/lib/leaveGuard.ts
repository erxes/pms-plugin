import { useConfirm } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

/**
 * Asks before unsaved changes are lost: a link to another page asks first, unless `stays` says
 * the changes go with it, and closing or reloading the tab gets the browser's own question.
 * Web's router has no blocker for its back button, so that one leaves without asking.
 */
export const useLeaveGuard = (
  dirty: boolean,
  { description, stays }: { description: string; stays?: (href: string) => boolean },
) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const navigate = useNavigate();

  useEffect(() => {
    if (!dirty) return;

    const warn = (event: BeforeUnloadEvent) => event.preventDefault();

    const intercept = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;

      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      const href = link?.getAttribute('href');

      if (
        !href?.startsWith('/') ||
        href.startsWith('//') ||
        link?.getAttribute('target') === '_blank' ||
        stays?.(href)
      )
        return;

      event.preventDefault();
      event.stopPropagation();

      void confirm({
        message: t('leave-title', 'Leave without saving?'),
        options: {
          description,
          okLabel: t('Leave'),
          cancelLabel: t('stay-here', 'Stay'),
          variants: { ok: 'destructive' },
        },
      }).then(() => void navigate(href));
    };

    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', intercept, true);

    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', intercept, true);
    };
  }, [dirty, description, stays, confirm, navigate, t]);
};
