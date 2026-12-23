import { parentPort, workerData } from 'node:worker_threads';
import { type FoundTable, findTables, TooManyCellsError } from './find-tables.ts';

// The thread `readTables` starts: reads one text's tables, answers once and ends.

/** What the thread is started with. */
export interface TablesJob {
  text: string;
  maxCells: number;
}

/** What the thread answers: the tables, or null when they come to more than `maxCells` cells. */
export type TablesAnswer = FoundTable[] | null;

const { text, maxCells }: TablesJob = workerData;

/** Too many cells is an answer, since an error's class does not survive the trip between threads. */
function answer(): TablesAnswer {
  try {
    return findTables(text, { maxCells });
  } catch (error) {
    if (error instanceof TooManyCellsError) {
      return null;
    }
    throw error;
  }
}

parentPort?.postMessage(answer());
