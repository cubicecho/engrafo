// What each S3-compatible service needs that the others do not. A preset only fills in what
// `S3_FORCE_PATH_STYLE` and `S3_REGION` leave unset and says what has to be set; nothing else
// in the code is keyed by provider. The values follow s3-artifacts-mcp's `buckets/presets.ts`.

/** The services `S3_PROVIDER` names. */
export const S3_PROVIDERS = ['rustfs', 'minio', 's3', 'b2', 'r2', 'generic'] as const;

export type S3Provider = (typeof S3_PROVIDERS)[number];

/** One service's preset. */
export interface S3ProviderPreset {
  /** What a log line calls the service. */
  label: string;
  /** Whether buckets are addressed in the path (`host/bucket`) rather than the host (`bucket.host`). */
  forcePathStyle: boolean;
  /** The region used when `S3_REGION` is unset, or null when the operator has to name one. */
  defaultRegion: string | null;
  /** Whether `S3_ENDPOINT` must be set. Only AWS has an address the SDK can work out by itself. */
  endpointRequired: boolean;
  /** An example endpoint, for the message preflight prints when one is missing. */
  endpointExample: string | null;
}

/** The region MinIO and RustFS answer to unless they are set up otherwise. */
const SELF_HOSTED_REGION = 'us-east-1';

/** A self-hosted service: path-style, because there is rarely wildcard DNS for bucket subdomains. */
function selfHosted(label: string, endpointExample: string): S3ProviderPreset {
  return { label, forcePathStyle: true, defaultRegion: SELF_HOSTED_REGION, endpointRequired: true, endpointExample };
}

/** Every service's preset. */
export const S3_PROVIDER_PRESETS: Readonly<Record<S3Provider, Readonly<S3ProviderPreset>>> = Object.freeze({
  rustfs: Object.freeze(selfHosted('RustFS', 'http://rustfs:9000')),
  minio: Object.freeze(selfHosted('MinIO', 'http://minio:9000')),
  generic: Object.freeze(selfHosted('S3-compatible service', 'https://s3.example.com')),
  // AWS has deprecated path-style, and buckets with dots or made recently may not answer it.
  s3: Object.freeze({
    label: 'AWS S3',
    forcePathStyle: false,
    defaultRegion: null,
    endpointRequired: false,
    endpointExample: null,
  }),
  // The region is the endpoint's second label, so it is read from there when S3_REGION is unset.
  b2: Object.freeze({
    label: 'Backblaze B2',
    forcePathStyle: false,
    defaultRegion: null,
    endpointRequired: true,
    endpointExample: 'https://s3.us-west-004.backblazeb2.com',
  }),
  // R2 signs with the region `auto` and takes both addressing styles; path-style needs no DNS per bucket.
  r2: Object.freeze({
    label: 'Cloudflare R2',
    forcePathStyle: true,
    defaultRegion: 'auto',
    endpointRequired: true,
    endpointExample: 'https://<account id>.r2.cloudflarestorage.com',
  }),
});

/** The provider when `S3_PROVIDER` is unset: what every compose file here runs, so older installs are unchanged. */
export const DEFAULT_S3_PROVIDER: S3Provider = 'rustfs';

/** A Backblaze B2 S3 endpoint's host, whose second label is the region: `s3.us-west-004.backblazeb2.com`. */
const B2_ENDPOINT_HOST = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/;

/**
 * Reads the region out of a Backblaze B2 endpoint.
 *
 * @param endpoint - The endpoint as configured, a URL.
 * @returns The region (`us-west-004`), or null when the endpoint is not a B2 S3 endpoint.
 */
export function regionFromB2Endpoint(endpoint: string): string | null {
  const isUrl = URL.canParse(endpoint);
  if (isUrl === false) {
    return null;
  }
  return B2_ENDPOINT_HOST.exec(new URL(endpoint).hostname)?.[1] ?? null;
}

/**
 * Narrows `S3_PROVIDER` to a provider.
 *
 * @param value - The variable as set, in any case.
 * @returns The provider, the default when unset or empty, or null for a name that is not one.
 */
export function parseS3Provider(value: string | undefined): S3Provider | null {
  const name = (value ?? '').trim().toLowerCase();
  if (name === '') {
    return DEFAULT_S3_PROVIDER;
  }
  return S3_PROVIDERS.find((provider) => provider === name) ?? null;
}
