import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { describe, expect, it } from 'vitest';
import { PART_UPLOAD_DEFAULTS } from '@/defaults';
import { UploadRefusedError } from './upload';
import { MissingEtagError, type SendPart, type UploadPartsOptions, uploadParts } from './upload-parts';

const PART_BYTES = 4;
/** Three parts: 4, 4 and 2 bytes. */
const FILE = new Blob(['aaaabbbbcc']);
const PLAN = { partSizeBytes: PART_BYTES, partCount: 3 };
const NO_WAIT = { firstRetryDelayMs: 0 };

/** Runs an upload of `FILE` through `send`, recording what was signed and reported. */
function upload(send: SendPart, options: Partial<UploadPartsOptions> = {}) {
  const signed: number[] = [];
  const progress: number[] = [];
  const done = uploadParts(FILE, PLAN, {
    // Every URL is new, as a real signature's date makes it.
    signPart: async (partNumber) => {
      signed.push(partNumber);
      return `/part/${partNumber}?signature=${signed.length}`;
    },
    onProgress: (fraction) => progress.push(fraction),
    signal: new AbortController().signal,
    settings: NO_WAIT,
    send,
    ...options,
  });
  return { done, signed, progress };
}

/** Never answers, until it is stopped. */
const hang: SendPart = (_url, _part, _onProgress, signal) =>
  new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

const partOf = (url: string) => Number(url.match(/part\/(\d+)/)?.[1]);

describe('uploadParts', () => {
  it('sends each slice of the file and answers the ETags in order', async () => {
    const bodies = new Map<number, string>();
    const types = new Set<string>();
    const { done, progress } = upload(async (url, part, onProgress) => {
      const partNumber = partOf(url);
      // The first part finishes last.
      await new Promise((resolve) => setTimeout(resolve, partNumber === 1 ? 10 : 0));
      bodies.set(partNumber, await part.text());
      types.add(part.type);
      onProgress(1);
      return `"${partNumber}"`;
    });

    expect(await done).toEqual([1, 2, 3].map((partNumber) => ({ partNumber, etag: `"${partNumber}"` })));
    expect([bodies.get(1), bodies.get(2), bodies.get(3)]).toEqual(['aaaa', 'bbbb', 'cc']);
    // A type would become a Content-Type header, which the URL was not signed for.
    expect([...types]).toEqual(['']);
    expect(progress.at(-1)).toBe(1);
  });

  it('sends no more parts at once than it is set to', async () => {
    let running = 0;
    let most = 0;
    const file = new Blob(['x'.repeat(10)]);
    const parts = await uploadParts(
      file,
      { partSizeBytes: 1, partCount: 10 },
      {
        signPart: async () => '/part/1',
        onProgress: () => undefined,
        signal: new AbortController().signal,
        send: async () => {
          running += 1;
          most = Math.max(most, running);
          await new Promise((resolve) => setTimeout(resolve, 1));
          running -= 1;
          return '"x"';
        },
      },
    );
    expect(parts).toHaveLength(10);
    expect(most).toBe(PART_UPLOAD_DEFAULTS.concurrency);
  });

  it.each([
    ['a dropped connection', new Error('Could not reach storage')],
    ['a server error', new UploadRefusedError(503)],
  ])('sends only the part again after %s, to a new URL', async (_name, error) => {
    const urls: string[] = [];
    let failures = 0;
    const { done, signed, progress } = upload(async (url, _part, onProgress) => {
      urls.push(url);
      if (partOf(url) === 2 && failures < 2) {
        failures += 1;
        onProgress(0.5);
        throw error;
      }
      onProgress(1);
      return '"ok"';
    });

    expect(await done).toHaveLength(3);
    expect([...signed].sort()).toEqual([1, 2, 2, 2, 3]);
    expect(new Set(urls).size).toBe(urls.length);
    // What the failed tries sent is not counted twice.
    expect(Math.max(...progress)).toBe(1);
    expect(progress.at(-1)).toBe(1);
  });

  it('tries again when the server could not be asked for a URL', async () => {
    let asked = 0;
    const { done } = upload(async () => '"ok"', {
      signPart: async () => {
        asked += 1;
        if (asked === 1) {
          throw new TypeError('Failed to fetch');
        }
        return '/part/1';
      },
    });
    expect(await done).toHaveLength(3);
  });

  it('gives up after the last retry, and stops the other parts first', async () => {
    let tries = 0;
    let stopped = 0;
    const { done } = upload(async (url, part, onProgress, signal) => {
      if (partOf(url) === 1) {
        tries += 1;
        throw new Error('Could not reach storage');
      }
      return hang(url, part, onProgress, signal).finally(() => {
        stopped += 1;
      });
    });
    await expect(done).rejects.toThrow('Could not reach storage');
    expect(tries).toBe(1 + PART_UPLOAD_DEFAULTS.maxRetries);
    expect(stopped).toBe(2);
  });

  it.each([
    ['a refusal', new UploadRefusedError(403)],
    ['an ETag the browser may not read', new MissingEtagError()],
    ['an answer from the server', new CombinedGraphQLErrors({ errors: [{ message: 'That upload is not there.' }] })],
  ])('does not try again after %s', async (_name, error) => {
    let tries = 0;
    const { done } = upload(async (url, part, onProgress, signal) => {
      if (partOf(url) === 1) {
        tries += 1;
        throw error;
      }
      return hang(url, part, onProgress, signal);
    });
    await expect(done).rejects.toBe(error);
    expect(tries).toBe(1);
  });

  it('stops at once when it is cancelled, even while waiting to try again', async () => {
    const cancel = new AbortController();
    const { done } = upload(
      async (url, part, onProgress, signal) => {
        if (partOf(url) === 1) {
          throw new Error('Could not reach storage');
        }
        return hang(url, part, onProgress, signal);
      },
      { signal: cancel.signal, settings: { firstRetryDelayMs: 60_000 } },
    );
    setTimeout(() => cancel.abort(), 5);
    await expect(done).rejects.toMatchObject({ name: 'AbortError' });
  });
});
