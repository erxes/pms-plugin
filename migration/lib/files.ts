import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';

export const ROOT = join(import.meta.dirname, '..');

export const readJson = <T>(path: string, schema: z.ZodType<T>): T =>
  schema.parse(JSON.parse(readFileSync(path, 'utf8')));

const Workspace = z.object({
  orgId: z.string().min(1),
  kind: z.literal('pms'),
  currency: z.string(),
  timezone: z.string(),
  propertyCode: z.string(),
  extraPipelineIds: z.array(z.string()).optional(),
  /** The 3.x PMS branch to move, when the workspace has more than one. */
  branchId: z.string().optional(),
  /** 3.x product categories that are each a restaurant: their subcategories and products are its menu. */
  menuCategoryIds: z.array(z.string()).optional(),
  /** 3.x product categories of goods sold on their own (not rooms, not the menu): core products. */
  goodsCategoryIds: z.array(z.string()).optional(),
  /** Where 3.x serves an uploaded file by its key, e.g. https://<org>.next.erxes.io/gateway/read-file?key= */
  fileUrl: z.string().optional(),
});

export const workspaceOf = (name: string | undefined) => {
  const all = readJson(join(ROOT, 'workspaces.json'), z.record(z.string(), Workspace));
  const found = Object.entries(all).find(([key]) => key === name);

  if (!found) {
    console.error(`Choose a PMS workspace: ${Object.keys(all).join(', ')}`);
    process.exit(2);
  }

  return { ...found[1], name: found[0] };
};

/** Snapshots hold guests' names, phones and payments: only this user may read them. */
export const writeJson = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
};

export const arg = (flag: string) => {
  const at = process.argv.indexOf(flag);

  return at === -1 ? undefined : process.argv[at + 1];
};

export const has = (flag: string) => process.argv.includes(flag);

/**
 * The state file of one destination organisation: its host plus ERXES_SUBDOMAIN when that picks
 * an organisation on a shared host, so no organisation reuses another's ids. A state left by the
 * older loader (`pms-state.json`) names no destination, so it is never guessed: the run stops
 * and says which name to give it.
 */
export const stateFileOf = (folder: string) => {
  const host = new URL(process.env.ERXES_URL ?? 'http://unset').host;
  const subdomain = process.env.ERXES_SUBDOMAIN;
  const name = subdomain ? `${host}.${subdomain}` : host;
  const path = join(folder, `pms-state.${name}.json`);
  const legacy = join(folder, 'pms-state.json');

  if (!existsSync(path) && existsSync(legacy)) {
    throw new Error(
      `${legacy} is from the older loader. If it belongs to ${name}, rename it to ${path} and run again.`,
    );
  }

  return { name, path };
};
