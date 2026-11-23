import { LOG_REDACT } from '@erxes/plugin-sdk/logger';
import { pino, type LoggerOptions } from 'pino';
import { config, PLUGIN } from '#/config.ts';

/**
 * Credentials and secret fields never reach a line: the same list core's logger redacts, and
 * the portal token a hotel's website sends.
 */
export const loggerOptions: LoggerOptions = {
  name: PLUGIN,
  level: config.logLevel,
  redact: [...LOG_REDACT, 'req.headers["x-portal-token"]'],
};

/** JSON logs on stdout. With OpenTelemetry on, each line carries its trace id. */
export const logger = pino(loggerOptions);
