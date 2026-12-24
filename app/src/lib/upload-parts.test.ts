import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MS_PER_SECOND } from '@/consts';
import { PART_UPLOAD_DEFAULTS } from '@/defaults';
import { UploadRefusedError } from './upload';
import {
  MissingEtagError,
  retryWhenDropped,
  type SendPart,
  sendPart,
  type UploadPartsOptions,
  uploadParts,
  withTimeLimit,
} from './upload-parts';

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
const hang = (_url: string, _part: Blob, _onProgress: (fraction: number) => void, signal: AbortSignal) =>
  new Promise<string>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

/** A server that takes the question and never answers it, whatever the signal says. */
const neverAnswers = () => new Promise<never>(() => undefined);

/** What Apollo Client throws for an error the server answered with, which comes with HTTP 200. */
const serverError = (code: string) =>
  new CombinedGraphQLErrors({ errors: [{ message: 'The server said no.', extensions: { code } }] });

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
    ['a refusal by the server', serverError('NOT_FOUND')],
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

  it('stops at once when it is cancelled while a part is being signed', async () => {
    const cancel = new AbortController();
    const { done } = upload(async () => '"ok"', { signal: cancel.signal, signPart: neverAnswers });

    cancel.abort();

    await expect(done).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('asks again for a URL that is not signed in time', async () => {
    let asked = 0;
    const { done } = upload(async () => '"ok"', {
      settings: { ...NO_WAIT, requestTimeoutSeconds: 0.01 },
      signPart: () => {
        asked += 1;
        return asked === 1 ? neverAnswers() : Promise.resolve('/part/1');
      },
    });

    expect(await done).toHaveLength(PLAN.partCount);
    expect(asked).toBe(PLAN.partCount + 1);
  });

  it('tells the signing of a part when another part failed for good', async () => {
    const refused = new UploadRefusedError(403);
    const reasons: unknown[] = [];
    const { done } = upload(
      async () => {
        throw refused;
      },
      {
        signPart: (partNumber, signal) => {
          if (partNumber === 1) {
            return Promise.resolve('/part/1');
          }
          signal.addEventListener('abort', () => reasons.push(signal.reason));
          return neverAnswers();
        },
      },
    );

    await expect(done).rejects.toBe(refused);
    expect(reasons).toEqual([refused, refused]);
  });

  it('gives a part the stall timeout it is set to', async () => {
    const timeouts: number[] = [];
    const { done } = upload(
      async (_url, _part, _onProgress, _signal, stallTimeoutSeconds) => {
        timeouts.push(stallTimeoutSeconds);
        return '"ok"';
      },
      { settings: { stallTimeoutSeconds: 7 } },
    );

    await done;

    expect(timeouts).toEqual([7, 7, 7]);
  });
});

describe('retryWhenDropped', () => {
  it('answers what a later try answers when the first is dropped', async () => {
    const signal = new AbortController().signal;
    const work = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new TypeError('Failed to fetch'));
    work.mockResolvedValue('done');

    const answer = await retryWhenDropped(work, { signal, settings: NO_WAIT });

    expect(answer).toBe('done');
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('tries again after a failure behind the server', async () => {
    const signal = new AbortController().signal;
    const work = vi.fn<() => Promise<string>>().mockRejectedValueOnce(serverError('INTERNAL_SERVER_ERROR'));
    work.mockResolvedValue('done');

    const answer = await retryWhenDropped(work, { signal, settings: NO_WAIT });

    expect(answer).toBe('done');
    expect(work).toHaveBeenCalledTimes(2);
  });

  it.each(['BAD_USER_INPUT', 'NOT_FOUND', 'UNAUTHENTICATED', 'CONFLICT'])(
    'does not try again after the server answers %s',
    async (code) => {
      const signal = new AbortController().signal;
      const refusal = serverError(code);
      const work = vi.fn<() => Promise<string>>().mockRejectedValue(refusal);

      const done = retryWhenDropped(work, { signal, settings: NO_WAIT });

      await expect(done).rejects.toBe(refusal);
      expect(work).toHaveBeenCalledTimes(1);
    },
  );
});

describe('withTimeLimit', () => {
  it('gives up on a call that takes too long, and tells the call', async () => {
    let given: AbortSignal | undefined;
    const call = (signal: AbortSignal) => {
      given = signal;
      return neverAnswers();
    };

    await expect(withTimeLimit(call, { timeoutSeconds: 0.01 })).rejects.toThrow('took too long');
    expect(given?.aborted).toBe(true);
  });

  it('makes no call once its signal has fired', async () => {
    const call = vi.fn(async () => 'answer');

    const done = withTimeLimit(call, { timeoutSeconds: 1, signal: AbortSignal.abort() });

    await expect(done).rejects.toMatchObject({ name: 'AbortError' });
    expect(call).not.toHaveBeenCalled();
  });
});

describe('sendPart', () => {
  const STALL_SECONDS = 10;
  const ALMOST_STALLED_MS = STALL_SECONDS * MS_PER_SECOND - 1;

  /** An XMLHttpRequest whose bucket says nothing until the test does. */
  class FakeRequest {
    static last: FakeRequest;
    upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
    onload?: () => void;
    onabort?: () => void;
    onloadend?: () => void;
    status = 200;
    etag: string | null = '"etag"';

    constructor() {
      FakeRequest.last = this;
    }

    open() {}
    send() {}
    getResponseHeader() {
      return this.etag;
    }
    abort() {
      this.onabort?.();
      this.onloadend?.();
    }
    answer() {
      this.onload?.();
      this.onloadend?.();
    }
  }

  const send = () =>
    sendPart('/part/1', new Blob(['aaaa']), () => undefined, new AbortController().signal, STALL_SECONDS);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('drops a part that goes the stall timeout without progress', async () => {
    const stalled = expect(send()).rejects.toThrow('stalled');

    await vi.advanceTimersByTimeAsync(STALL_SECONDS * MS_PER_SECOND);

    await stalled;
  });

  it('starts the stall timeout over whenever bytes move', async () => {
    const done = send();

    await vi.advanceTimersByTimeAsync(ALMOST_STALLED_MS);
    FakeRequest.last.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
    await vi.advanceTimersByTimeAsync(ALMOST_STALLED_MS);
    FakeRequest.last.answer();

    expect(await done).toBe('"etag"');
  });

  it('says so when the bucket hides the ETag', async () => {
    const done = send();

    FakeRequest.last.etag = null;
    FakeRequest.last.answer();

    await expect(done).rejects.toThrow(MissingEtagError);
  });
});
