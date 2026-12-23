import { usePageHotkey } from 'erxes-ui';
import { useEffect, useRef, useState } from 'react';
import { isPrinting } from '~/lib/printPage.ts';

const requestScreen = () => {
  void document.documentElement.requestFullscreen?.().catch(() => undefined);
};

const exitScreen = () => {
  if (document.fullscreenElement === document.documentElement) {
    void document.exitFullscreen().catch(() => undefined);
  }
};

/** The register fills the app even when the browser cannot grant native fullscreen. */
export const useRegisterFullscreen = () => {
  const [full, setFull] = useState(false);
  const wanted = useRef(false);
  const restore = useRef(false);

  const leave = () => {
    wanted.current = false;
    restore.current = false;
    setFull(false);
    exitScreen();
  };

  useEffect(() => {
    const changed = () => {
      if (document.fullscreenElement || !wanted.current) return;

      if (isPrinting()) {
        restore.current = true;

        return;
      }

      wanted.current = false;
      setFull(false);
    };

    document.addEventListener('fullscreenchange', changed);

    return () => {
      document.removeEventListener('fullscreenchange', changed);

      if (wanted.current) exitScreen();
    };
  }, []);

  usePageHotkey('escape', leave, { when: () => full && !document.fullscreenElement });

  const enter = () => {
    wanted.current = true;
    setFull(true);
    requestScreen();
  };

  return {
    full,
    toggle: full ? leave : enter,
    resume: () => {
      if (!restore.current || !wanted.current || isPrinting()) return;

      restore.current = false;
      requestScreen();
    },
  };
};
