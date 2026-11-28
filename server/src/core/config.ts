// Everything is read at call time so a test — or a reload — sees the current
// environment.

import { createRequire } from 'node:module';
import { DATABASE_DEFAULTS } from '@cubicecho/engrafo-db/defaults';
import {
  DEFAULT_S3_PROVIDER,
  parseS3Provider,
  regionFromB2Endpoint,
  S3_PROVIDER_PRESETS,
  S3_PROVIDERS,
  type S3Provider,
} from '../storage/providers.ts';
import {
  AUTH_DEFAULTS,
  type AuthSettings,
  BACKUP_DEFAULTS,
  type DateOrder,
  DOCUMENT_DEFAULTS,
  HTTP_DEFAULTS,
  METADATA_DEFAULTS,
  OCR_DEFAULTS,
  STORAGE_DEFAULTS,
  TRASH_DEFAULTS,
  WATCH_DEFAULTS,
} from './defaults.ts';
import { MS_PER_SECOND, SECONDS_PER_MINUTE } from './wire.ts';

/** Signs sessions when `BETTER_AUTH_SECRET` is unset. Preflight refuses it in production. */
export const DEV_SECRET = 'dev-secret-change-in-production-0123456789';
/** The value `.env.example` ships, which preflight refuses in production. */
export const PLACEHOLDER_SECRET = 'change-me-to-a-long-random-string';
/** The `SESSION_STORE` value that keeps sessions in process memory. */
export const SESSION_STORE_MEMORY = 'memory';
/** The `SESSION_STORE` value that keeps sessions in the `sessions` table. */
export const SESSION_STORE_DATABASE = 'database';
/** The `TRUST_PROXY` word for trusting no hop, as opposed to a hop count or a subnet list. */
const TRUST_PROXY_OFF = 'false';
/** The `TRUST_PROXY` word for trusting every hop. */
const TRUST_PROXY_ON = 'true';
/** A whole number of proxy hops. */
const HOP_COUNT = /^\d+$/;
/** What `NODE_ENV` is on a deployed instance. */
const PRODUCTION = 'production';

// The exception to "read at call time": this is stamped into the build, not
// configured. The root package.json is the one semantic-release bumps, and the
// Dockerfile copies it to /app alongside the workspaces — so `../../../` finds the
// released version in the image and the working tree's version in development.
const VERSION: string = (() => {
  try {
    return createRequire(import.meta.url)('../../../package.json').version || 'unknown';
  } catch {
    return 'unknown';
  }
})();

/**
 * Names the release this instance is running, for the settings screen and bug reports.
 *
 * @returns The version in the root package.json, or `unknown` when it cannot be read.
 */
export function version(): string {
  return VERSION;
}

/**
 * Reads a truthy env-var value.
 *
 * @param value - The variable as set, if it is. "1", "true" and "yes" count, in any case.
 * @returns false when unset or anything else.
 */
export function envFlag(value: string | undefined): boolean {
  return ['1', 'true', 'yes'].includes((value ?? '').trim().toLowerCase());
}

/** Falsy env-var values: "0", "false", "no" (case-insensitive). */
function envDisabled(value: string | undefined): boolean {
  return ['0', 'false', 'no'].includes((value ?? '').trim().toLowerCase());
}

/**
 * Reads a switch that has a default.
 *
 * @param value - The variable as set, if it is.
 * @param fallback - What the switch is when the variable says neither yes nor no.
 * @returns Whether the switch is on.
 */
function envSwitch(value: string | undefined, fallback: boolean): boolean {
  if (envFlag(value)) {
    return true;
  }
  return envDisabled(value) ? false : fallback;
}

/**
 * Reads a count or a size: a whole number above zero.
 *
 * @param value - The variable as set, if it is.
 * @param fallback - What to use when the variable is unset or is not a positive whole number.
 * @returns The number to use.
 *
 * @remarks
 * Every number configured here is a port, a byte count, a millisecond count or a number of
 * workers. A fraction is a typo in all four, and `OCR_CONCURRENCY=0.5` used to pass.
 */
export function envPositiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Whether this is a deployed instance rather than a development or test one.
 *
 * @returns true when `NODE_ENV` is `production`.
 */
export function isProduction(): boolean {
  return process.env.NODE_ENV === PRODUCTION;
}

/**
 * How long boot waits for Postgres before exiting.
 *
 * @returns `DB_CONNECT_TIMEOUT_MS`, or `DATABASE_DEFAULTS.connectTimeoutMs`, in milliseconds.
 */
export function dbConnectTimeoutMs(): number {
  return envPositiveInteger(process.env.DB_CONNECT_TIMEOUT_MS, DATABASE_DEFAULTS.connectTimeoutMs);
}

/**
 * Reads the Postgres connection string, which preflight has already refused to boot without.
 *
 * @returns `DATABASE_URL`, or an empty string when unset.
 */
export function databaseUrl(): string {
  return process.env.DATABASE_URL ?? '';
}

/**
 * Reads what better-auth signs sessions and hashes magic-link tokens with.
 *
 * @returns `BETTER_AUTH_SECRET`, or `DEV_SECRET` when unset.
 */
export function authSecret(): string {
  return process.env.BETTER_AUTH_SECRET || DEV_SECRET;
}

/**
 * Reads where better-auth keeps sessions.
 *
 * @returns `SESSION_STORE` when it is one of the two known values, otherwise the default.
 *
 * @remarks
 * In memory, a restart signs everyone out; in the database they survive one, and more than one
 * replica can share them.
 */
export function sessionStore(): AuthSettings['sessionStore'] {
  const value = (process.env.SESSION_STORE ?? '').trim().toLowerCase();
  if (value === SESSION_STORE_MEMORY || value === SESSION_STORE_DATABASE) {
    return value;
  }
  return AUTH_DEFAULTS.sessionStore;
}

/**
 * Reads what Express trusts `X-Forwarded-For` from, which decides whose address `req.ip` is.
 *
 * @returns false or true, a hop count, or a subnet list passed through as written.
 *
 * @remarks
 * The sign-in throttle counts by `req.ip`: wrong, every client shares the proxy's address and
 * is locked out together.
 */
export function trustProxy(): boolean | number | string {
  const value = (process.env.TRUST_PROXY ?? '').trim();
  if (value === '') {
    return HTTP_DEFAULTS.trustProxy;
  }
  if (value === TRUST_PROXY_OFF) {
    return false;
  }
  if (value === TRUST_PROXY_ON) {
    return true;
  }
  return HOP_COUNT.test(value) ? Number(value) : value;
}

/**
 * Whether this instance trusts the network it is on.
 *
 * @returns `SECURE_LOCAL_NET`, or `AUTH_DEFAULTS.secureLocalNet`.
 *
 * @remarks
 * `SECURE_LOCAL_NET` is the ecosystem-wide spelling of "there is nothing hostile between the
 * browser and this port, so do not make people prove who they are". Here that means sign-in
 * needs no link.
 */
export function secureLocalNet(): boolean {
  return envSwitch(process.env.SECURE_LOCAL_NET, AUTH_DEFAULTS.secureLocalNet);
}

/**
 * Whether signing in requires following a magic link at all.
 *
 * @returns false when `SECURE_LOCAL_NET` is on or the narrower `AUTH_MAGIC_LINK` is off.
 *
 * @remarks
 * Off, `requestSignIn` hands back a live session for whatever address it is given. That is a
 * deliberate convenience for a private self-hosted instance, and must never be set on one
 * exposed to the internet: the email address becomes the entire credential.
 */
export function magicLinkRequired(): boolean {
  const isLinkSwitchedOn = envSwitch(process.env.AUTH_MAGIC_LINK, AUTH_DEFAULTS.magicLink);
  return secureLocalNet() === false && isLinkSwitchedOn;
}

/**
 * Whether the magic link is returned in the API response rather than only logged.
 *
 * @returns true outside production, or when `EXPOSE_MAGIC_LINK` is on.
 */
export function magicLinkExposed(): boolean {
  return isProduction() === false || envSwitch(process.env.EXPOSE_MAGIC_LINK, AUTH_DEFAULTS.exposeMagicLink);
}

/** The id the OIDC provider is registered under in better-auth, and so the last part of its callback path. */
export const OIDC_PROVIDER_ID = 'oidc';
/** The `OIDC_CLIENT_AUTH` values a provider can expect. */
export const OIDC_CLIENT_AUTH_METHODS = ['client_secret_basic', 'client_secret_post'] as const;

/** An OpenID Connect provider to sign in with: heautou, Keycloak, Authentik, … */
export interface OidcConfig {
  /** The issuer URL, no trailing slash. Its discovery document is `/.well-known/openid-configuration` under it. */
  issuer: string;
  clientId: string;
  /** Unset for a public client, which proves itself with PKCE alone. */
  clientSecret: string | undefined;
  /** How a confidential client sends its secret. The provider must expect the same. */
  clientAuth: AuthSettings['oidcClientAuth'];
  /** What the login page's button calls the provider. */
  name: string;
}

/**
 * Reads the OIDC provider to sign in with.
 *
 * @returns The provider when `OIDC_ISSUER` and `OIDC_CLIENT_ID` are both set, otherwise null.
 *
 * @remarks
 * preflight.ts refuses one without the other, and a value of `OIDC_CLIENT_AUTH` it does not know.
 */
export function oidcConfig(): OidcConfig | null {
  const issuer = process.env.OIDC_ISSUER?.trim();
  const clientId = process.env.OIDC_CLIENT_ID?.trim();
  if (!issuer || !clientId) {
    return null;
  }
  const clientAuth = process.env.OIDC_CLIENT_AUTH?.trim();
  return {
    issuer: issuer.replace(/\/+$/, ''),
    clientId,
    clientSecret: process.env.OIDC_CLIENT_SECRET?.trim() || undefined,
    clientAuth: clientAuth === 'client_secret_post' ? clientAuth : AUTH_DEFAULTS.oidcClientAuth,
    name: process.env.OIDC_NAME?.trim() || AUTH_DEFAULTS.oidcName,
  };
}

/**
 * Names the address to register with the OIDC provider as this client's redirect URI.
 *
 * @param [origin] - Where the instance is reached. A request passes the origin it came in on.
 * @returns better-auth's callback for the provider, under that origin.
 */
export function oidcRedirectUri(origin: string = appUrl()): string {
  return `${origin}/api/auth/callback/${OIDC_PROVIDER_ID}`;
}

/**
 * Reads the port the server listens on.
 *
 * @returns `PORT`, or `HTTP_DEFAULTS.port`.
 */
export function port(): number {
  return envPositiveInteger(process.env.PORT, HTTP_DEFAULTS.port);
}

/**
 * Reads where this instance is reached.
 *
 * @returns `APP_URL`, or this server's own origin on `localhost`.
 *
 * @remarks
 * In production the server serves the client itself, so its own origin is the right default,
 * but only for someone browsing from this machine. Set APP_URL to the address users actually
 * type: magic links are built from it, and a link to `localhost` is useless in an inbox.
 */
export function appUrl(): string {
  return configuredAppUrl() ?? `http://localhost:${port()}`;
}

/**
 * Reads `APP_URL` alone, with no fallback.
 *
 * @returns `APP_URL` without a trailing slash, or null when it is unset or empty.
 *
 * @remarks
 * Unset, a request is answered with the origin it came in on (http/origin.ts), which is what
 * the OIDC redirect URI has to be: the provider sends the browser back to exactly that address.
 */
export function configuredAppUrl(): string | null {
  const value = process.env.APP_URL?.trim().replace(/\/+$/, '');
  return value ? value : null;
}

/**
 * Reads where the embedding model is cached.
 *
 * @returns `MODELS_DIR`, or null for the library's own cache inside node_modules.
 *
 * @remarks
 * The image bakes the model into /models and sets this, so a container starts offline. A dev
 * host downloads it (about 50 MB) on first use.
 */
export function modelsDir(): string | null {
  return process.env.MODELS_DIR?.trim() || null;
}

/**
 * Reads the largest upload accepted.
 *
 * @returns `MAX_UPLOAD_BYTES`, or `DOCUMENT_DEFAULTS.maxUploadBytes`, in bytes.
 *
 * @remarks
 * The browser uploads straight to S3, so this is enforced by the signature, not a body parser.
 */
export function maxUploadBytes(): number {
  return envPositiveInteger(process.env.MAX_UPLOAD_BYTES, DOCUMENT_DEFAULTS.maxUploadBytes);
}

/**
 * The largest archive an import accepts.
 *
 * @returns Bytes, from `MAX_IMPORT_BYTES` or `BACKUP_DEFAULTS.maxImportBytes`.
 */
export function maxImportBytes(): number {
  return envPositiveInteger(process.env.MAX_IMPORT_BYTES, BACKUP_DEFAULTS.maxImportBytes);
}

/**
 * Whether OCR is allowed on this instance.
 *
 * @returns `OCR_ENABLED`, or `OCR_DEFAULTS.enabled`.
 *
 * @remarks
 * Whether it can actually run is `detectOcr`'s question.
 */
export function ocrEnabled(): boolean {
  return envSwitch(process.env.OCR_ENABLED, OCR_DEFAULTS.enabled);
}

/**
 * Whether the upload form's OCR toggle starts on.
 *
 * @returns `OCR_DEFAULT`, or `OCR_DEFAULTS.requestedByDefault`.
 */
export function ocrDefault(): boolean {
  return envSwitch(process.env.OCR_DEFAULT, OCR_DEFAULTS.requestedByDefault);
}

/**
 * Reads the languages OCR recognises.
 *
 * @returns Tesseract language codes joined with `+`, as ocrmypdf's `-l` takes them.
 */
export function ocrLanguages(): string {
  return process.env.OCR_LANGUAGES?.trim() || OCR_DEFAULTS.languages;
}

/**
 * Reads how many documents are processed at once.
 *
 * @returns `OCR_CONCURRENCY`, or `OCR_DEFAULTS.concurrency`.
 *
 * @remarks
 * OCR is CPU-bound, so one is the safe default.
 */
export function pipelineConcurrency(): number {
  return envPositiveInteger(process.env.OCR_CONCURRENCY, OCR_DEFAULTS.concurrency);
}

/** The values `DATE_ORDER` may take. */
export const DATE_ORDERS: readonly DateOrder[] = ['DMY', 'MDY', 'YMD'];

/**
 * Reads how an ambiguous numeric date is read.
 *
 * @returns `DATE_ORDER` in any case, or `METADATA_DEFAULTS.dateOrder` when it is unset. Preflight
 *   refuses any other value, so a typo does not quietly read every date the other way round.
 */
export function dateOrder(): DateOrder {
  const value = (process.env.DATE_ORDER ?? '').trim().toUpperCase();
  return DATE_ORDERS.find((order) => order === value) ?? METADATA_DEFAULTS.dateOrder;
}

/** A static access key, as `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and `S3_SESSION_TOKEN` give it. */
export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  /** Only for temporary credentials (AWS STS); a long-lived key has none. */
  sessionToken?: string;
}

/** How to reach the two buckets and sign for them. */
export interface S3Config {
  /** Which service, for its preset and for log lines. */
  provider: S3Provider;
  /** Where the server reaches the buckets, or null for AWS's regional address. */
  endpoint: string | null;
  /** Where the browser reaches them, and the host presigned URLs are signed against. */
  publicEndpoint: string | null;
  /** Null only when nothing names one; preflight refuses that. */
  region: string | null;
  /** Holds what the user uploaded and what OCR produced. */
  bucket: string;
  /** Where extracted text goes. Postgres holds the metadata; the text itself is an object. */
  textBucket: string;
  /** Path-style (`host/bucket/key`) instead of virtual-hosted (`bucket.host/key`) addressing. */
  forcePathStyle: boolean;
  /** The key to sign with, or null to leave it to the SDK's chain (an IAM role, `AWS_PROFILE`, `AWS_*` variables). */
  credentials: S3Credentials | null;
}

/** An environment variable with surrounding space taken off, or null when it is unset or empty. */
function envText(value: string | undefined): string | null {
  const text = value?.trim() ?? '';
  return text === '' ? null : text;
}

/**
 * Reads how to reach the buckets.
 *
 * @returns The settings, with `publicEndpoint` falling back to `endpoint`, `textBucket` to the bucket's
 *   name plus a suffix, and path style and region to the provider's preset.
 *
 * @remarks
 * Two endpoints because two parties talk to the bucket. The server reaches it however the
 * deployment wires it (`http://rustfs:9000` on a compose network); the browser needs an address
 * it can resolve, and a presigned URL's signature covers the host, so it has to be signed
 * against that public address, not rewritten afterwards.
 *
 * `S3_PROVIDER` picks a preset (`storage/providers.ts`) and nothing more: `S3_FORCE_PATH_STYLE` and
 * `S3_REGION` still win over it. A B2 endpoint names its region, so B2 needs no `S3_REGION`.
 * An unknown provider reads as the default here; preflight is what refuses it.
 */
export function s3Config(): S3Config {
  const provider = parseS3Provider(process.env.S3_PROVIDER) ?? DEFAULT_S3_PROVIDER;
  const preset = S3_PROVIDER_PRESETS[provider];
  const endpoint = envText(process.env.S3_ENDPOINT);
  const bucket = envText(process.env.S3_BUCKET) ?? '';
  const endpointRegion = provider === 'b2' && endpoint !== null ? regionFromB2Endpoint(endpoint) : null;
  return {
    provider,
    endpoint,
    publicEndpoint: envText(process.env.S3_PUBLIC_ENDPOINT) ?? endpoint,
    region: envText(process.env.S3_REGION) ?? endpointRegion ?? preset.defaultRegion,
    bucket,
    textBucket: envText(process.env.S3_TEXT_BUCKET) ?? `${bucket}${STORAGE_DEFAULTS.textBucketSuffix}`,
    forcePathStyle: envSwitch(process.env.S3_FORCE_PATH_STYLE, preset.forcePathStyle),
    credentials: s3Credentials(),
  };
}

/** The static key, or null when neither half of one is set. Preflight refuses half of one. */
function s3Credentials(): S3Credentials | null {
  const accessKeyId = envText(process.env.S3_ACCESS_KEY_ID);
  const secretAccessKey = envText(process.env.S3_SECRET_ACCESS_KEY);
  if (accessKeyId === null || secretAccessKey === null) {
    return null;
  }
  const sessionToken = envText(process.env.S3_SESSION_TOKEN);
  return sessionToken === null ? { accessKeyId, secretAccessKey } : { accessKeyId, secretAccessKey, sessionToken };
}

/**
 * What is wrong with the storage settings, for preflight to refuse.
 *
 * @returns A sentence naming the variable to fix, or null when the settings can reach a bucket.
 *
 * @remarks
 * Without these every upload would get as far as asking for a presigned URL and fail there,
 * which reads as a bug in the upload form rather than a missing variable.
 */
export function s3ConfigProblem(): string | null {
  const isKnownProvider = parseS3Provider(process.env.S3_PROVIDER) !== null;
  if (isKnownProvider === false) {
    return `S3_PROVIDER must be one of ${S3_PROVIDERS.join(', ')}.`;
  }
  const config = s3Config();
  const preset = S3_PROVIDER_PRESETS[config.provider];
  if (config.bucket === '') {
    return 'S3_BUCKET is required: the bucket uploads are stored in. Engrafo does not create it.';
  }
  if (config.endpoint === null && preset.endpointRequired) {
    return `S3_ENDPOINT is required for ${preset.label} (S3_PROVIDER=${config.provider}), for example ${preset.endpointExample}.`;
  }
  for (const [name, value] of [
    ['S3_ENDPOINT', config.endpoint],
    ['S3_PUBLIC_ENDPOINT', config.publicEndpoint],
  ] as const) {
    // `rustfs:9000` parses as a URL whose scheme is `rustfs:`, so the scheme is what is checked.
    const isHttpUrl = value === null || /^https?:$/.test(URL.parse(value)?.protocol ?? '');
    if (isHttpUrl === false) {
      return `${name} is not an http(s) URL: ${value}. Include the scheme, as in http://rustfs:9000.`;
    }
  }
  if (config.region === null) {
    const where = config.provider === 'b2' ? ', or use the s3.<region>.backblazeb2.com endpoint B2 shows' : '';
    return `S3_REGION is required for ${preset.label} (S3_PROVIDER=${config.provider})${where}.`;
  }
  const hasKeyId = envText(process.env.S3_ACCESS_KEY_ID) !== null;
  const hasSecret = envText(process.env.S3_SECRET_ACCESS_KEY) !== null;
  if (hasKeyId !== hasSecret) {
    return 'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY go together: set both, or neither to use an IAM role on AWS.';
  }
  const hasSessionToken = envText(process.env.S3_SESSION_TOKEN) !== null;
  if (hasSessionToken && config.credentials === null) {
    return 'S3_SESSION_TOKEN is part of a temporary key: set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY with it.';
  }
  // Only AWS has a credential chain worth falling back to; anywhere else no key is a mistake.
  if (config.credentials === null && config.provider !== 's3') {
    return `S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required for ${preset.label}.`;
  }
  return null;
}

/** The watched folder, as configured. */
export interface WatchConfig {
  /** The directory to file from. */
  dir: string;
  /** The email address of the account the files are filed for, or null when `WATCH_OWNER` is unset. */
  owner: string | null;
  /** How often the directory is listed, in milliseconds. */
  pollMs: number;
  /** How long a file must stay unchanged before it is filed, in milliseconds. */
  stableMs: number;
}

/**
 * Reads the watched folder's settings.
 *
 * @returns The settings, or null when `WATCH_DIR` is unset, which turns the watcher off.
 *
 * @remarks
 * Whether the owner's account exists is the database's to say, and the watcher asks on every
 * pass, so an install can name the owner before the first account is made.
 */
export function watchConfig(): WatchConfig | null {
  const dir = process.env.WATCH_DIR?.trim();
  if (!dir) {
    return null;
  }
  return {
    dir,
    owner: process.env.WATCH_OWNER?.trim().toLowerCase() || null,
    pollMs: envPositiveInteger(process.env.WATCH_POLL_SECONDS, WATCH_DEFAULTS.pollSeconds) * MS_PER_SECOND,
    stableMs: envPositiveInteger(process.env.WATCH_STABLE_SECONDS, WATCH_DEFAULTS.stableSeconds) * MS_PER_SECOND,
  };
}

/** The trash, as configured. */
export interface TrashConfig {
  /** How long a document stays in the trash, in days. */
  retentionDays: number;
  /** How often expired documents are purged, in milliseconds. */
  purgeIntervalMs: number;
}

/**
 * Reads the trash's settings. Always on: a deletion is always recoverable for a while.
 *
 * @returns The settings.
 */
export function trashConfig(): TrashConfig {
  return {
    retentionDays: envPositiveInteger(process.env.TRASH_RETENTION_DAYS, TRASH_DEFAULTS.retentionDays),
    purgeIntervalMs: TRASH_DEFAULTS.purgeIntervalMinutes * SECONDS_PER_MINUTE * MS_PER_SECOND,
  };
}
