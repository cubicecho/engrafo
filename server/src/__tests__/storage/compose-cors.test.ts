import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// The page and the bucket are on different origins, so the presigned PUT and the text fetch
// are cross-origin, and RustFS answers no CORS unless told to. Without this every upload fails
// in the browser while every server-side call and every other test passes. The signed URL is
// the credential and neither request carries cookies, so any origin may use one. Every other
// provider needs a CORS rule on the bucket itself: the README's "Object storage" section has one
// per provider.

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const RUSTFS_IMAGE = 'rustfs/rustfs';

interface ComposeService {
  image?: string;
  environment?: Record<string, unknown> | string[];
}

interface ComposeFile {
  services?: Record<string, ComposeService>;
}

interface RustfsService {
  name: string;
  environment: ComposeService['environment'];
}

/**
 * Every compose file at the repo root, found by listing it so a new one is covered.
 *
 * @returns The file names, sorted.
 */
function composeFiles(): string[] {
  return readdirSync(REPO_ROOT)
    .filter((name) => /^docker-compose.*\.ya?ml$/.test(name))
    .sort();
}

/**
 * The RustFS services a compose file runs.
 *
 * @param file - A compose file's name at the repo root.
 * @returns Each service whose image is RustFS's, with its environment as written.
 */
function rustfsServices(file: string): RustfsService[] {
  const compose: ComposeFile = parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
  return Object.entries(compose.services ?? {})
    .filter(([, service]) => service.image?.startsWith(`${RUSTFS_IMAGE}:`) ?? false)
    .map(([name, service]) => ({ name, environment: service.environment }));
}

/**
 * Reads one variable from a service's environment, in either form compose accepts.
 *
 * @param environment - The service's `environment`, a map or a list of `KEY=value`.
 * @param key - The variable's name.
 * @returns Its value, or `undefined` when it is not set.
 */
function environmentValue(environment: ComposeService['environment'], key: string): unknown {
  if (Array.isArray(environment)) {
    const entry = environment.find((line) => line.startsWith(`${key}=`));
    return entry?.slice(key.length + 1);
  }
  return environment?.[key];
}

describe('compose files and RustFS CORS', () => {
  it('finds a RustFS service to check', () => {
    const services = composeFiles().flatMap(rustfsServices);
    expect(services.length).toBeGreaterThan(0);
  });

  it.each(composeFiles())('%s lets any origin reach RustFS', (file) => {
    for (const service of rustfsServices(file)) {
      expect(
        environmentValue(service.environment, 'RUSTFS_CORS_ALLOWED_ORIGINS'),
        `${file}: service ${service.name} needs RUSTFS_CORS_ALLOWED_ORIGINS: "*"`,
      ).toBe('*');
    }
  });
});
