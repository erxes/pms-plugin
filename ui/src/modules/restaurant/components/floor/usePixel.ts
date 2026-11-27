import { createContext, use, useState } from 'react';
import type { View } from './geometry.ts';

/** How many grid units one screen pixel is at the drawing's size, so marks stay readable. */
export const PixelContext = createContext(0.05);

export const usePixel = () => use(PixelContext);

/** How many grid units a screen pixel is while the drawing shows `view`, and its ref to measure. */
export const usePixelSize = (view: View) => {
  const [size, setSize] = useState({ width: 0, height: 0 });

  const measure = (svg: SVGSVGElement | null) => {
    if (!svg) return;

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;

      const { width, height } = entry.contentRect;

      // The same size keeps the same state, so observing again never renders again.
      setSize((now) => (now.width === width && now.height === height ? now : { width, height }));
    });

    observer.observe(svg);

    return () => observer.disconnect();
  };

  const pixel =
    size.width && size.height ? Math.max(view.width / size.width, view.height / size.height) : 0.05;

  return { measure, pixel };
};
