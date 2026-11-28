import type { S3Config } from '../core/config.ts';
import { errorMessage } from '../core/errors.ts';
import { httpStatus, type StorageSet } from './s3.ts';

/** What a status from HeadBucket most likely means, in words an operator can act on. */
const STATUS_MEANINGS: Readonly<Record<number, string>> = Object.freeze({
  301: 'the bucket is in another region: check S3_REGION',
  400: 'the service refused the request: check S3_REGION and S3_FORCE_PATH_STYLE',
  401: "access denied: check S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and the key's permissions on the bucket",
  403: "access denied: check S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and the key's permissions on the bucket",
  404: 'there is no bucket of that name at this endpoint. Engrafo does not create it',
});

/**
 * Says why a bucket could not be reached.
 *
 * @param error - What HeadBucket threw.
 * @returns A short reason. A HEAD has no body, so the status is often all the service said.
 */
function bucketFailure(error: unknown): string {
  const status = httpStatus(error);
  if (status === null) {
    return errorMessage(error);
  }
  return STATUS_MEANINGS[status] ?? `the service answered HTTP ${status}`;
}

/**
 * Checks that both buckets are there and the key may reach them.
 *
 * @param storage - The two buckets.
 * @param config - Their names and where they are, for the sentences.
 * @returns One sentence per bucket that could not be reached; empty when both answered.
 *
 * @remarks
 * Run once at boot and only logged: a bucket that is still starting, or a key that can read
 * objects but not list the bucket, should not stop the server, and every request would fail on
 * its own anyway. What this buys is a line naming the variable at boot, rather than the first
 * upload failing in a way that reads as a bug in the upload form.
 */
export async function checkBuckets(storage: StorageSet, config: S3Config): Promise<string[]> {
  const where = config.endpoint ?? `AWS (${config.region})`;
  const buckets = [
    { role: 'files', name: config.bucket, storage: storage.files, variable: 'S3_BUCKET' },
    { role: 'text', name: config.textBucket, storage: storage.text, variable: 'S3_TEXT_BUCKET' },
  ];
  const problems = await Promise.all(
    buckets.map(async (bucket) => {
      try {
        await bucket.storage.headBucket();
        return null;
      } catch (error) {
        return `cannot reach the ${bucket.role} bucket "${bucket.name}" (${bucket.variable}) at ${where}: ${bucketFailure(error)}.`;
      }
    }),
  );
  return problems.filter((problem) => problem !== null);
}
