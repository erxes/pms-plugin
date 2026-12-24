import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

/** The page's first paint with the answers in `cache`; the rest of its queries still wait. */
export const paint = (cache: QueryClient, page: ReactNode) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: cache },
      createElement(NuqsTestingAdapter, null, createElement(MemoryRouter, null, page)),
    ),
  );
