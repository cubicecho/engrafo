import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { MS_PER_SECOND } from '@/consts';
import { PART_UPLOAD_DEFAULTS, type PartUploadSettings } from '@/defaults';
import { putToBucket, UploadRefusedError } from './upload';

const HTTP_SERVER_ERROR_MIN = 500;
/** The `extensions.code` of an error the server did not expect, which it answers with HTTP 200. */
const SERVER_FAILURE_CODE = 'INTERNAL_SERVER_ERROR';

/** One part of an upload, as the bucket acknowledged it. */
export interface UploadedPart {
  /** Its place in the file, from 1. */
  partNumber: number;
  /** The `ETag` the bucket answered its PUT with, which completing the upload repeats. */
  etag: string;
}

/** How the server cut a file into parts. */
export interface PartPlan {
  /** The size of every part but the last, which is what remains. */
  partSizeBytes: number;
  partCount: number;
}

/** The bucket took a part, but the browser may not read the ETag it answered with. */
export class MissingEtagError extends Error {
  override readonly name = 'MissingEtagError';

  constructor() {
    super(
      "The bucket's CORS rule hides the ETag header, which an upload in parts needs. Whoever runs this server can " +
        'add ETag to the headers the rule exposes; the README\'s "Object storage" section shows how.',
    );
  }
}

/** Sends one part and answers its ETag. */
export type SendPart = (
  url: string,
  part: Blob,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  stallTimeoutSeconds: number,
) => Promise<string>;

/** What {@link uploadParts} needs from its caller. */
export interface UploadPartsOptions {
  /**
   * Asks the server for a URL to PUT one part to. Called right before each try, since a URL expires.
   * Its signal fires when the answer is no longer wanted, or took too long.
   */
  signPart: (partNumber: number, signal: AbortSignal) => Promise<string>;
  /** Called with the fraction of the whole file sent so far, from 0 to 1. It drops when a part starts over. */
  onProgress: (fraction: number) => void;
  /** Stops the upload when it fires. */
  signal: AbortSignal;
  /**
   * Sends one part.
   *
   * @defaultValue `sendPart`
   */
  send?: SendPart;
  /**
   * Replaces some of the settings.
   *
   * @defaultValue `PART_UPLOAD_DEFAULTS`
   */
  settings?: Partial<PartUploadSettings>;
}

/**
 * PUTs one part to the bucket, giving up on it when it stops moving.
 *
 * @param url - The part's presigned URL.
 * @param part - Its bytes, with no type, since a Content-Type is not in the signature.
 * @param onProgress - Called with the fraction of the part sent so far, from 0 to 1.
 * @param signal - Stops it.
 * @param stallTimeoutSeconds - How long it may go without a byte sent, or an answer.
 * @returns The part's ETag.
 * @throws {@link MissingEtagError} When the bucket's CORS rule does not expose it.
 * @throws `Error` When it stalls.
 */
export const sendPart: SendPart = async (url, part, onProgress, signal, stallTimeoutSeconds) => {
  const stall = new AbortController();
  const giveUp = () => stall.abort(new Error('The connection to storage stalled'));
  const stallTimeoutMs = stallTimeoutSeconds * MS_PER_SECOND;
  let timer = setTimeout(giveUp, stallTimeoutMs);
  try {
    const request = await putToBucket(url, part, {
      signal: AbortSignal.any([signal, stall.signal]),
      onProgress: (fraction) => {
        clearTimeout(timer);
        timer = setTimeout(giveUp, stallTimeoutMs);
        onProgress(fraction);
      },
    });
    const etag = request.getResponseHeader('ETag');
    if (!etag) {
      throw new MissingEtagError();
    }
    return etag;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Whether trying again could go better.
 *
 * @param error - What the last try threw, from the bucket or from the server.
 * @returns True for a dropped call or a failure behind it, false for a refusal or an ETag the browser may not read.
 */
function isWorthRetrying(error: unknown): boolean {
  if (error instanceof UploadRefusedError) {
    return error.status >= HTTP_SERVER_ERROR_MIN;
  }
  if (ServerError.is(error)) {
    return error.statusCode >= HTTP_SERVER_ERROR_MIN;
  }
  if (CombinedGraphQLErrors.is(error)) {
    return error.errors.some(({ extensions }) => extensions?.code === SERVER_FAILURE_CODE);
  }
  const hidesEtag = error instanceof MissingEtagError;
  return !hidesEtag;
}

/**
 * Waits.
 *
 * @param delayMs - How long.
 * @param signal - Ends the wait early.
 * @returns A promise that resolves once the time has passed.
 * @throws The signal's reason, as soon as it fires.
 */
function wait(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, delayMs);
    signal.addEventListener('abort', stop, { once: true });
  });
}

/** What {@link withTimeLimit} needs beside the call. */
interface TimeLimitOptions {
  /** How long the call may take. */
  timeoutSeconds: number;
  /** Gives up on the call when it fires. */
  signal?: AbortSignal;
}

/**
 * Makes one call to the server, giving up on it when it takes too long.
 *
 * @typeParam T - What the call answers.
 * @param call - The call. The signal it is given fires when it is given up on.
 * @param options - How long it may take, and what else ends it.
 * @returns What the call answers.
 * @throws `Error` When it takes too long.
 * @throws The signal's reason, when it fires.
 */
export async function withTimeLimit<T>(
  call: (signal: AbortSignal) => Promise<T>,
  { timeoutSeconds, signal }: TimeLimitOptions,
): Promise<T> {
  signal?.throwIfAborted();
  const timeout = new AbortController();
  const timer = setTimeout(
    () => timeout.abort(new Error('The server took too long to answer')),
    timeoutSeconds * MS_PER_SECOND,
  );
  const stop = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal;
  // Lets go of the caller's signal, which outlives the thousands of calls made under it.
  const settled = new AbortController();
  const stopped = new Promise<never>((_resolve, reject) => {
    stop.addEventListener('abort', () => reject(stop.reason), { signal: settled.signal });
  });
  try {
    return await Promise.race([call(stop), stopped]);
  } finally {
    clearTimeout(timer);
    settled.abort();
  }
}

/** What {@link retryWhenDropped} needs beside the work. */
interface RetryOptions {
  /** Ends the tries, and the wait between two, when it fires. */
  signal: AbortSignal;
  /** Called after each failed try that is followed by another. */
  onRetry?: () => void;
  /**
   * Replaces some of the settings.
   *
   * @defaultValue `PART_UPLOAD_DEFAULTS`
   */
  settings?: Partial<PartUploadSettings> | undefined;
}

/**
 * Does something over the network, and again after a wait when it is dropped.
 *
 * @typeParam T - What the work answers.
 * @param work - One try.
 * @param options - When to stop, and how often and how long apart to try.
 * @returns What the first try to succeed answered.
 * @throws What the last try threw: a refusal at once, anything else after the last retry.
 * @throws The signal's reason, when it fires.
 */
export async function retryWhenDropped<T>(
  work: () => Promise<T>,
  { signal, onRetry, settings }: RetryOptions,
): Promise<T> {
  const { maxRetries, firstRetryDelayMs, retryDelayGrowth } = { ...PART_UPLOAD_DEFAULTS, ...settings };
  for (let attempt = 0; ; attempt += 1) {
    signal.throwIfAborted();
    try {
      return await work();
    } catch (error) {
      const isFinal = signal.aborted || attempt >= maxRetries || !isWorthRetrying(error);
      if (isFinal) {
        throw error;
      }
      onRetry?.();
      await wait(firstRetryDelayMs * retryDelayGrowth ** attempt, signal);
    }
  }
}

/**
 * Uploads a file to the bucket in parts, a few at a time, sending a part again when it is dropped.
 *
 * @param file - The file. Each part is a slice of it, read by the browser as it is sent.
 * @param plan - How the server cut it up.
 * @param options - How to sign and report, and when to stop.
 * @returns Every part's ETag, in order, to complete the upload with.
 * @throws What the first part to fail for good threw.
 * @throws The signal's reason, when it fires.
 *
 * @remarks
 * No part is still being sent once it throws, so the caller can abort the upload.
 */
export async function uploadParts(
  file: Blob,
  { partSizeBytes, partCount }: PartPlan,
  { signPart, onProgress, signal, send = sendPart, settings }: UploadPartsOptions,
): Promise<UploadedPart[]> {
  const { concurrency, stallTimeoutSeconds, requestTimeoutSeconds } = { ...PART_UPLOAD_DEFAULTS, ...settings };
  // Stops the other parts when one fails for good.
  const failure = new AbortController();
  const stop = AbortSignal.any([signal, failure.signal]);

  const sentBytes = new Array<number>(partCount).fill(0);
  let totalSentBytes = 0;
  const report = (index: number, bytes: number) => {
    totalSentBytes += bytes - (sentBytes[index] ?? 0);
    sentBytes[index] = bytes;
    onProgress(totalSentBytes / file.size);
  };

  const uploadPart = (partNumber: number): Promise<UploadedPart> => {
    const index = partNumber - 1;
    const start = index * partSizeBytes;
    const part = file.slice(start, Math.min(start + partSizeBytes, file.size));
    const reportPart = (fraction: number) => report(index, fraction * part.size);
    const sendOnce = async () => {
      const url = await withTimeLimit((signing) => signPart(partNumber, signing), {
        signal: stop,
        timeoutSeconds: requestTimeoutSeconds,
      });
      const etag = await send(url, part, reportPart, stop, stallTimeoutSeconds);
      return { partNumber, etag };
    };
    return retryWhenDropped(sendOnce, { signal: stop, onRetry: () => reportPart(0), settings });
  };

  const uploaded: UploadedPart[] = [];
  let nextPartNumber = 1;
  const work = async () => {
    try {
      while (nextPartNumber <= partCount) {
        const partNumber = nextPartNumber;
        nextPartNumber += 1;
        uploaded[partNumber - 1] = await uploadPart(partNumber);
      }
    } catch (error) {
      // Only the first call counts, so the reason stays the part that failed, not those it stopped.
      failure.abort(error);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, work));

  stop.throwIfAborted();
  return uploaded;
}
