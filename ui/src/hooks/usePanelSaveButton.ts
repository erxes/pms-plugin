import { useCallback, useLayoutEffect } from 'react';

/** PanelFormLayout owns the footer. Disable just its native submit button, keeping Cancel and
 * Escape available on a pristine form. Pickers change hidden fields without an input event. */
export const usePanelSaveButton = (
  element: () => HTMLFormElement | null,
  disabled: () => boolean,
  watchFields: boolean,
) => {
  const refresh = useCallback(() => {
    const button = element()?.querySelector<HTMLButtonElement>(
      '[data-save-bar] button[type="submit"]',
    );

    if (!button) return;

    const next = disabled();

    if (button.disabled !== next) button.disabled = next;
  }, [element, disabled]);

  useLayoutEffect(() => {
    const form = element();

    if (!form) return;

    refresh();

    if (!watchFields) return;

    const observer = new MutationObserver(refresh);
    observer.observe(form, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['name', 'value', 'checked', 'selected', 'disabled', 'aria-checked'],
    });
    form.addEventListener('input', refresh);
    form.addEventListener('change', refresh);

    return () => {
      observer.disconnect();
      form.removeEventListener('input', refresh);
      form.removeEventListener('change', refresh);
    };
  }, [element, refresh, watchFields]);

  return refresh;
};
