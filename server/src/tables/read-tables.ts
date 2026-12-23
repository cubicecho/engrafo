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

const limit = createLimiter(TABLE_DEFAULTS.concurrency);

/**
 * Reads the tables in Markdown on a thread of its own, stopped when it takes too long.
 *
 * @param text - The Markdown, as stored.
 * @param [overrides] - Settings to change.
 * @returns The tables in reading order.
 * @throws {@link TablesTooLargeError} When they come to too many cells, or the time runs out.
 *
 * @remarks
 * The parser cannot be interrupted, and some short texts keep it busy for ten seconds or
 * more: tens of KiB of unclosed `*` and `_`, for one. On the server's own thread that would stop every other request.
 */
export async function readTables(
  text: string,
  overrides: Partial<Pick<TableSettings, 'maxCells' | 'timeoutSeconds'>> = {},
): Promise<FoundTable[]> {
  // Every table has a pipe in its line of dashes, so most documents need no thread.
  if (!text.includes('|')) {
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
      worker.once('error', reject);
      worker.once('exit', (code) => reject(new Error(`[tables] the thread ended with code ${code} and no answer`)));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
