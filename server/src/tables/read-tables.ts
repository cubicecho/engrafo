import { Worker } from 'node:worker_threads';
import { TABLE_DEFAULTS, type TableSettings } from '../core/defaults.ts';
import { createLimiter } from '../core/limiter.ts';
import { MS_PER_SECOND } from '../core/wire.ts';
import type { FoundTable } from './find-tables.ts';
import type { TablesAnswer, TablesJob } from './worker.ts';

/** A document's tables could not be read within the bounds of `TABLE_DEFAULTS`. */
export class TablesTooLargeError extends Error {
  constructor(reason: string) {
    super(`The tables could not be read: ${reason}.`);
    this.name = 'TablesTooLargeError';
  }
}

/**
 * What every line of dashes has: a pipe, or a colon beside a dash (`:-:`), which marks a table of
 * one column on its own.
 */
const DELIMITER_ROW_MARK = /\||:-|-:/;

/** The message of the plain `RangeError` V8 throws when calls nest too deeply. */
const STACK_OVERFLOW_MESSAGE = 'Maximum call stack size exceeded';

/** The code Node gives the error of a thread stopped for running out of memory. */
const OUT_OF_MEMORY_CODE = 'ERR_WORKER_OUT_OF_MEMORY';

const limit = createLimiter(TABLE_DEFAULTS.concurrency);

/**
 * Reads the tables in Markdown on a thread of its own, stopped when it takes too long.
 *
 * @param text - The Markdown, as stored.
 * @param [overrides] - Settings to change.
 * @returns The tables in reading order.
 * @throws {@link TablesTooLargeError} When they come to too many cells, or the time, stack or memory runs out.
 *
 * @remarks
 * The parser cannot be interrupted, and some short texts keep it busy for ten seconds or
 * more: tens of KiB of unclosed `*` and `_`, for one. On the server's own thread that would
 * stop every other request.
 */
export async function readTables(
  text: string,
  overrides: Partial<Pick<TableSettings, 'maxCells' | 'timeoutSeconds'>> = {},
): Promise<FoundTable[]> {
  // Most documents have no such mark, and need no thread.
  const canHoldTable = DELIMITER_ROW_MARK.test(text);
  if (!canHoldTable) {
    return [];
  }
  const { maxCells, timeoutSeconds } = { ...TABLE_DEFAULTS, ...overrides };
  const tables = await limit(() => runWorker({ text, maxCells }, timeoutSeconds));
  if (tables === null) {
    throw new TablesTooLargeError(`more than ${maxCells} cells`);
  }
  return tables;
}

/** Starts the thread, and resolves with its one answer. */
async function runWorker(job: TablesJob, timeoutSeconds: number): Promise<TablesAnswer> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: job });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<TablesAnswer>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new TablesTooLargeError(`it took over ${timeoutSeconds} s`)),
        timeoutSeconds * MS_PER_SECOND,
      );
      worker.once('message', resolve);
      worker.once('error', (error) => reject(toReadError(error)));
      worker.once('exit', (code) => reject(new Error(`The tables thread ended with code ${code} and no answer`)));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

/**
 * Turns the thread running out of stack or memory into a refusal, since the text caused it.
 *
 * @param error - What the thread ended with.
 * @returns A {@link TablesTooLargeError}, or any other error unchanged.
 */
function toReadError(error: unknown): unknown {
  // V8 tells a stack overflow from its other range errors only by the message.
  const isStackOverflow = error instanceof RangeError && error.message === STACK_OVERFLOW_MESSAGE;
  if (isStackOverflow) {
    return new TablesTooLargeError('it nests too deeply');
  }
  const isOutOfMemory = error instanceof Error && 'code' in error && error.code === OUT_OF_MEMORY_CODE;
  if (isOutOfMemory) {
    return new TablesTooLargeError('it ran out of memory');
  }
  return error;
}
