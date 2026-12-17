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
/** RustFS's image under any registry, with a tag, a digest or neither. `rustfs/rc` is its client. */
const RUSTFS_IMAGE = /^(?:[^/]+\/)*rustfs\/rustfs(?:[:@]|$)/;

interface ComposeService {
  image?: string;
  environment?: Record<string, unknown> | string[];
}

interface ComposeFile {
  services?: Record<string, ComposeService>;
}

interface RustfsService {
  file: string;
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
 * Tells RustFS's own image from any other.
 *
 * @param image - A service's `image`, absent when it is built here.
 * @returns Whether the service runs RustFS.
 */
function isRustfsImage(image: string | undefined): boolean {
  return image !== undefined && RUSTFS_IMAGE.test(image);
}

/**
 * The RustFS services a compose file runs.
 *
 * @param file - A compose file's name at the repo root.
 * @returns Each service whose image is RustFS's, with its file and its environment as written.
 */
function rustfsServices(file: string): RustfsService[] {
  const compose: ComposeFile = parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
  return Object.entries(compose.services ?? {})
    .filter(([, service]) => isRustfsImage(service.image))
    .map(([name, service]) => ({ file, name, environment: service.environment }));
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

const services = composeFiles().flatMap(rustfsServices);

describe('compose files and RustFS CORS', () => {
  it('finds a RustFS service to check', () => {
    expect(services.length).toBeGreaterThan(0);
  });

  it.each(services)('$file: $name sets RUSTFS_CORS_ALLOWED_ORIGINS to "*"', ({ environment }) => {
    expect(environmentValue(environment, 'RUSTFS_CORS_ALLOWED_ORIGINS')).toBe('*');
  });
});

describe('isRustfsImage', () => {
  it.each([
    { image: 'rustfs/rustfs', expected: true },
    { image: 'rustfs/rustfs:latest', expected: true },
    { image: 'rustfs/rustfs@sha256:0a1b', expected: true },
    { image: 'docker.io/rustfs/rustfs:latest', expected: true },
    { image: 'localhost:5000/rustfs/rustfs', expected: true },
    { image: 'rustfs/rc:latest', expected: false },
    { image: 'rustfs/rustfs-operator:latest', expected: false },
    { image: undefined, expected: false },
  ])('answers $expected for $image', ({ image, expected }) => {
    expect(isRustfsImage(image)).toBe(expected);
  });
});
