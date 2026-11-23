import { useConfirm } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SETTINGS_SECTIONS } from '@/settings/utils/sections.ts';

export const useLeaveGuard = (dirty: boolean) => {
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
        href === '/pms/settings' ||
        SETTINGS_SECTIONS.some(({ id }) => href === `/pms/settings/${id}`)
      )
        return;

      event.preventDefault();
      event.stopPropagation();

      void confirm({
        message: t('leave-title', 'Leave without saving?'),
        options: {
          description: t('leave-description', 'Your changes to settings will be lost.'),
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
  }, [dirty, confirm, navigate, t]);
};
