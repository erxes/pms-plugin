import {
  IconExternalLink,
  IconPlayerPause,
  IconPlayerPlay,
  IconRefresh,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DetailAction } from '~/components/Actions.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { ChannelDetail } from '@/channels/types/channel.ts';

/** The languages Channex's own screens speak. Any other gets English. */
const SCREEN_LANGUAGES = new Set(['en', 'pt', 'es', 'ru', 'de', 'el', 'it', 'hu', 'th']);

const screenLanguage = (language: string) => {
  const code = language.slice(0, 2);

  return SCREEN_LANGUAGES.has(code) ? code : 'en';
};

/**
 * Opens Channex's screen for adding OTAs in a new tab. The tab opens inside the click, so a
 * popup blocker lets it through, and loads the screen once its one-time address arrives.
 */
const useOpenScreen = (id: string) => {
  const { i18n } = useTranslation();
  const screen = useMutation(orpc.channel.screen.mutationOptions(useAfterChange()));

  return () => {
    const tab = window.open('', '_blank');

    if (tab) tab.opener = null;

    screen.mutate(
      { id, language: screenLanguage(i18n.language) },
      {
        onSuccess: ({ url }) => {
          if (tab) tab.location.assign(url);
          else window.open(url, '_blank', 'noopener');
        },
        onError: () => tab?.close(),
      },
    );
  };
};

/** What a manager does with a connection: start or stop selling, send everything again. */
export const useChannelActions = (channel: ChannelDetail): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const manages = useAccess().can('pms.channel.manage');
  const activate = useMutation(orpc.channel.activate.mutationOptions(useAfterChange()));
  const pause = useMutation(orpc.channel.pause.mutationOptions(useAfterChange()));
  const sync = useMutation(orpc.channel.sync.mutationOptions(useAfterChange()));
  const openScreen = useOpenScreen(channel.id);
  const { id, status } = channel;
  const selling = status === 'active' || status === 'failing';

  return [
    {
      key: 'activate',
      label: t('Activate'),
      icon: IconPlayerPlay,
      hidden: !manages || selling,
      run: () => activate.mutate({ id }),
    },
    {
      key: 'otas',
      label: t('Add OTAs'),
      icon: IconExternalLink,
      hidden: !manages,
      run: openScreen,
    },
    {
      key: 'sync',
      label: t('Send again'),
      icon: IconRefresh,
      hidden: !manages || status === 'mapping',
      run: () => sync.mutate({ id }),
    },
    {
      key: 'pause',
      label: t('Pause'),
      icon: IconPlayerPause,
      hidden: !manages || !selling,
      destructive: true,
      run: () =>
        void confirm({
          message: t(
            'pause-channel',
            'Stop selling on the OTAs? They get no rooms until you activate the connection again.',
          ),
          options: confirmLabels,
        }).then(() => pause.mutate({ id })),
    },
  ];
};
