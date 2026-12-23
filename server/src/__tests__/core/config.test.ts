import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dateOrder,
  envPositiveInteger,
  maxImportBytes,
  s3Config,
  s3ConfigProblem,
  watchConfig,
} from '../../core/config.ts';
import { BACKUP_DEFAULTS, METADATA_DEFAULTS, WATCH_DEFAULTS } from '../../core/defaults.ts';
import { BYTES_PER_GIBIBYTE } from '../../core/wire.ts';
import { DEFAULT_S3_PROVIDER, S3_PROVIDER_PRESETS } from '../../storage/providers.ts';

const FALLBACK = 7;

describe('envPositiveInteger', () => {
  it('reads a whole number', () => {
    expect(envPositiveInteger('3', FALLBACK)).toBe(3);
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['zero', '0'],
    ['negative', '-2'],
    ['a fraction', '0.5'],
    ['a fraction above one', '1.5'],
    ['not a number', 'many'],
    ['infinite', 'Infinity'],
  ])('falls back when the value is %s', (_name, value) => {
    expect(envPositiveInteger(value, FALLBACK)).toBe(FALLBACK);
  });
});

describe('maxImportBytes', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is 50 GiB when MAX_IMPORT_BYTES is unset', () => {
    vi.stubEnv('MAX_IMPORT_BYTES', undefined);
    expect(maxImportBytes()).toBe(BACKUP_DEFAULTS.maxImportBytes);
    expect(maxImportBytes()).toBe(50 * BYTES_PER_GIBIBYTE);
  });

  it('is what MAX_IMPORT_BYTES says when it is set', () => {
    vi.stubEnv('MAX_IMPORT_BYTES', '1024');
    expect(maxImportBytes()).toBe(1024);
  });
});

/** Every storage variable, unset, so a case names only what it is about. */
const NO_STORAGE_ENV = [
  'S3_PROVIDER',
  'S3_ENDPOINT',
  'S3_PUBLIC_ENDPOINT',
  'S3_REGION',
  'S3_BUCKET',
  'S3_TEXT_BUCKET',
  'S3_FORCE_PATH_STYLE',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_SESSION_TOKEN',
];

/** Stubs the storage variables: those named, and every other one unset. */
function stubStorageEnv(values: Record<string, string>): void {
  for (const name of NO_STORAGE_ENV) {
    vi.stubEnv(name, values[name]);
  }
}

describe('s3Config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is RustFS by default, path-style in us-east-1, as every compose file here runs it', () => {
    stubStorageEnv({ S3_ENDPOINT: 'http://rustfs:9000', S3_BUCKET: 'engrafo' });
    expect(s3Config()).toMatchObject({
      provider: DEFAULT_S3_PROVIDER,
      endpoint: 'http://rustfs:9000',
      publicEndpoint: 'http://rustfs:9000',
      region: 'us-east-1',
      textBucket: 'engrafo-text',
      forcePathStyle: true,
      credentials: null,
    });
  });

  it('turns path-style off with S3_FORCE_PATH_STYLE=false', () => {
    stubStorageEnv({ S3_FORCE_PATH_STYLE: 'false' });
    expect(s3Config().forcePathStyle).toBe(false);
  });

  it('ignores a path-style value that is neither yes nor no', () => {
    stubStorageEnv({ S3_FORCE_PATH_STYLE: 'maybe' });
    expect(s3Config().forcePathStyle).toBe(S3_PROVIDER_PRESETS[DEFAULT_S3_PROVIDER].forcePathStyle);
  });

  it('addresses AWS by host, with no endpoint, and leaves the key to the SDK when none is set', () => {
    stubStorageEnv({ S3_PROVIDER: 'S3', S3_REGION: 'eu-west-1', S3_BUCKET: 'docs' });
    expect(s3Config()).toMatchObject({
      provider: 's3',
      endpoint: null,
      publicEndpoint: null,
      region: 'eu-west-1',
      forcePathStyle: false,
      credentials: null,
    });
  });

  it('lets S3_FORCE_PATH_STYLE win over the preset', () => {
    stubStorageEnv({ S3_PROVIDER: 's3', S3_FORCE_PATH_STYLE: 'true' });
    expect(s3Config().forcePathStyle).toBe(true);
  });

  it('reads the region out of a B2 endpoint', () => {
    stubStorageEnv({ S3_PROVIDER: 'b2', S3_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com' });
    expect(s3Config().region).toBe('us-west-004');
  });

  it('signs R2 for the region auto', () => {
    stubStorageEnv({ S3_PROVIDER: 'r2', S3_ENDPOINT: 'https://abc.r2.cloudflarestorage.com' });
    expect(s3Config().region).toBe('auto');
  });

  it('carries a session token with the key', () => {
    stubStorageEnv({ S3_ACCESS_KEY_ID: 'id', S3_SECRET_ACCESS_KEY: 'secret', S3_SESSION_TOKEN: 'token' });
    expect(s3Config().credentials).toEqual({ accessKeyId: 'id', secretAccessKey: 'secret', sessionToken: 'token' });
  });
});

describe('s3ConfigProblem', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const KEY = { S3_ACCESS_KEY_ID: 'id', S3_SECRET_ACCESS_KEY: 'secret' };

  it.each([
    ['RustFS', { S3_ENDPOINT: 'http://rustfs:9000', S3_BUCKET: 'engrafo', ...KEY }],
    ['AWS with a key', { S3_PROVIDER: 's3', S3_REGION: 'eu-west-1', S3_BUCKET: 'docs', ...KEY }],
    ['AWS with an IAM role', { S3_PROVIDER: 's3', S3_REGION: 'eu-west-1', S3_BUCKET: 'docs' }],
    ['B2', { S3_PROVIDER: 'b2', S3_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com', S3_BUCKET: 'd', ...KEY }],
    ['R2', { S3_PROVIDER: 'r2', S3_ENDPOINT: 'https://abc.r2.cloudflarestorage.com', S3_BUCKET: 'd', ...KEY }],
  ])('accepts %s', (_name, env) => {
    stubStorageEnv(env);
    expect(s3ConfigProblem()).toBeNull();
  });

  it.each([
    ['an unknown provider', { S3_PROVIDER: 'gcs' }, 'S3_PROVIDER must be one of'],
    ['no bucket', { S3_ENDPOINT: 'http://rustfs:9000', ...KEY }, 'S3_BUCKET is required'],
    ['no endpoint off AWS', { S3_BUCKET: 'd', ...KEY }, 'S3_ENDPOINT is required for RustFS'],
    [
      'an endpoint with no scheme',
      { S3_ENDPOINT: 'rustfs:9000', S3_BUCKET: 'd', ...KEY },
      'S3_ENDPOINT is not an http(s) URL',
    ],
    ['AWS with no region', { S3_PROVIDER: 's3', S3_BUCKET: 'd', ...KEY }, 'S3_REGION is required for AWS S3'],
    [
      'B2 at an endpoint that names no region',
      { S3_PROVIDER: 'b2', S3_ENDPOINT: 'https://b2.example.com', S3_BUCKET: 'd', ...KEY },
      'S3_REGION is required for Backblaze B2',
    ],
    ['half a key', { S3_ENDPOINT: 'http://rustfs:9000', S3_BUCKET: 'd', S3_ACCESS_KEY_ID: 'id' }, 'go together'],
    [
      'a session token alone',
      { S3_PROVIDER: 's3', S3_REGION: 'eu-west-1', S3_BUCKET: 'd', S3_SESSION_TOKEN: 't' },
      'S3_SESSION_TOKEN is part of a temporary key',
    ],
    ['no key off AWS', { S3_ENDPOINT: 'http://rustfs:9000', S3_BUCKET: 'd' }, 'are required for RustFS'],
  ])('refuses %s', (_name, env, message) => {
    stubStorageEnv(env);
    expect(s3ConfigProblem()).toContain(message);
  });
});

describe('dateOrder', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults to day first', () => {
    vi.stubEnv('DATE_ORDER', undefined);
    expect(dateOrder()).toBe(METADATA_DEFAULTS.dateOrder);
  });

  it('reads an order in any case', () => {
    vi.stubEnv('DATE_ORDER', ' mdy ');
    expect(dateOrder()).toBe('MDY');
  });
});

describe('watchConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is off without WATCH_DIR', () => {
    vi.stubEnv('WATCH_DIR', '');
    vi.stubEnv('WATCH_OWNER', 'me@example.com');
    expect(watchConfig()).toBeNull();
  });

  it('reads the directory, the owner in lower case, and the intervals in milliseconds', () => {
    vi.stubEnv('WATCH_DIR', '/consume');
    vi.stubEnv('WATCH_OWNER', ' Me@Example.com ');
    vi.stubEnv('WATCH_POLL_SECONDS', '2');
    vi.stubEnv('WATCH_STABLE_SECONDS', undefined);
    expect(watchConfig()).toEqual({
      dir: '/consume',
      owner: 'me@example.com',
      pollMs: 2000,
      stableMs: WATCH_DEFAULTS.stableSeconds * 1000,
    });
  });

  it('leaves the owner null when WATCH_OWNER is unset, for the watcher to refuse', () => {
    vi.stubEnv('WATCH_DIR', '/consume');
    vi.stubEnv('WATCH_OWNER', undefined);
    expect(watchConfig()?.owner).toBeNull();
  });
});
