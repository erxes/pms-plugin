import { z } from 'zod';

/** The plugin's name in core: tables, permissions, events and the UI remote all start with it. */
export const PLUGIN = 'pms';

/** A comma-separated list of `https://` addresses, without trailing slashes. */
const HttpsList = z
  .string()
  .transform((list) =>
    list
      .split(',')
      .map((item) => item.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  )
  .pipe(z.array(z.url({ protocol: /^https$/ })));

/** Every setting the API reads. Nothing else touches `process.env`. */
const Env = z.object({
  PORT: z.coerce.number().int().positive().default(3399),
  /** Postgres as the plugin's own role (`pnpm db:plugin-role pms` in core). */
  DATA_URL: z.url(),
  /** Core's address, without `/core/v1`. */
  CORE_URL: z.url(),
  /** This plugin's secret from core's `CORE_PLUGIN_KEYS`. */
  PLUGIN_SECRET: z.string().min(32),
  /** Where core and browsers reach this API. */
  PUBLIC_URL: z.url().default('http://localhost:3399'),
  /** The UI remote's entry; the built UI is served at `/ui` unless this points elsewhere. */
  UI_ENTRY_URL: z.url().optional(),
  /** The built UI to serve at `/ui` (the image sets it). */
  UI_DIR: z.string().optional(),
  /**
   * Proxies in front of the API, as Express's `trust proxy` takes them: a count (`0`: none) or
   * addresses. A caller's address, for the portal API's limits, is read past them. By default
   * core's or the host's proxy on a private network.
   */
  TRUST_PROXY: z
    .string()
    .trim()
    .min(1)
    .default('loopback, linklocal, uniquelocal')
    .transform((value) => (/^\d+$/.test(value) ? Number(value) : value)),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  VERSION: z.string().default('0.1.0'),
  /** Traces go to this OTLP collector; the SDK reads the other OTEL_* variables itself. */
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  /**
   * The MTO addresses (a connection code's `u`) the plugin sends tourist counts to. Unset: any
   * outside production, none in production.
   */
  MTO_URLS: HttpsList.optional(),
  /** Expo's push access token. Unset: pushes go out unauthenticated, which Expo allows. */
  EXPO_ACCESS_TOKEN: z.string().optional(),
});

const env = Env.parse(process.env);

export const config = {
  port: env.PORT,
  dataUrl: env.DATA_URL,
  coreUrl: env.CORE_URL,
  pluginSecret: env.PLUGIN_SECRET,
  publicUrl: env.PUBLIC_URL.replace(/\/+$/, ''),
  uiEntryUrl: env.UI_ENTRY_URL ?? `${env.PUBLIC_URL.replace(/\/+$/, '')}/ui/remoteEntry.js`,
  uiDir: env.UI_DIR,
  trustProxy: env.TRUST_PROXY,
  logLevel: env.LOG_LEVEL,
  version: env.VERSION,
  tracing: Boolean(env.OTEL_EXPORTER_OTLP_ENDPOINT),
  expoAccessToken: env.EXPO_ACCESS_TOKEN || undefined,
  /** Null: any MTO (development only). */
  mtoUrls: env.MTO_URLS ?? (env.NODE_ENV === 'production' ? [] : null),
};
