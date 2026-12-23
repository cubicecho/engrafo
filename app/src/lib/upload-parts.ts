import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { PART_UPLOAD_DEFAULTS, type PartUploadSettings } from '@/defaults';
import { putToBucket, UploadRefusedError } from './upload';

const MS_PER_SECOND = 1000;
const HTTP_SERVER_ERROR_MIN = 500;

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
) => Promise<string>;

/** What {@link uploadParts} needs from its caller. */
export interface UploadPartsOptions {
  /** Asks the server for a URL to PUT one part to. Called right before each try, since a URL expires. */
  signPart: (partNumber: number) => Promise<string>;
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
 * @returns The part's ETag.
 * @throws {@link MissingEtagError} When the bucket's CORS rule does not expose it.
 */
export const sendPart: SendPart = async (url, part, onProgress, signal) => {
  const stall = new AbortController();
  const giveUp = () => stall.abort(new Error('The connection to storage stalled'));
  const stallTimeoutMs = PART_UPLOAD_DEFAULTS.stallTimeoutSeconds * MS_PER_SECOND;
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
 * Whether sending a part again could go better.
 *
 * @param error - What the last try threw, from the bucket or from signing the URL.
 * @returns False for an answer that will not change: a refusal, or an ETag the browser may not read.
 */
function isWorthRetrying(error: unknown): boolean {
  if (error instanceof UploadRefusedError) {
    return error.status >= HTTP_SERVER_ERROR_MIN;
  }
  if (ServerError.is(error)) {
    return error.statusCode >= HTTP_SERVER_ERROR_MIN;
  }
  const isFinalAnswer = error instanceof MissingEtagError || CombinedGraphQLErrors.is(error);
  return !isFinalAnswer;
}

/** Waits, or rejects with the signal's reason as soon as it fires. */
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

/**
 * Uploads a file to the bucket in parts, a few at a time, sending a part again when it is dropped.
 *
 * @param file - The file. Each part is a slice of it, read by the browser as it is sent.
 * @param plan - How the server cut it up.
 * @param options - How to sign and report, and when to stop.
 * @returns Every part's ETag, in order, to complete the upload with.
 * @throws What the first part to fail for good threw, or the signal's reason. No part is still being
 *   sent by then, so the caller can abort the upload.
 */
export async function uploadParts(
  file: Blob,
  { partSizeBytes, partCount }: PartPlan,
  { signPart, onProgress, signal, send = sendPart, settings }: UploadPartsOptions,
): Promise<UploadedPart[]> {
  const { concurrency, maxRetries, firstRetryDelayMs, retryDelayGrowth } = { ...PART_UPLOAD_DEFAULTS, ...settings };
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

  const uploadPart = async (partNumber: number): Promise<UploadedPart> => {
    const index = partNumber - 1;
    const start = index * partSizeBytes;
    const part = file.slice(start, Math.min(start + partSizeBytes, file.size));
    for (let attempt = 0; ; attempt += 1) {
      stop.throwIfAborted();
      try {
        const url = await signPart(partNumber);
        const etag = await send(url, part, (fraction) => report(index, fraction * part.size), stop);
        return { partNumber, etag };
      } catch (error) {
        const isFinal = stop.aborted || attempt >= maxRetries || !isWorthRetrying(error);
        if (isFinal) {
          throw error;
        }
        report(index, 0);
        await wait(firstRetryDelayMs * retryDelayGrowth ** attempt, stop);
      }
    }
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
