/**
 * The numbers this app could reasonably have chosen differently, in one place.
 *
 * Each group is a frozen value typed by the interface above it, so a page reads a
 * name and a unit rather than a literal. Nothing here is computed and nothing is
 * imported: a value is written out in full, in the unit its name ends with.
 */

/** How the pages keep up with a pipeline that never announces anything. */
export interface PollingSettings {
  /**
   * How often a page asks again while a document is still moving. Long enough
   * not to hammer the server, short enough that a small scan looks live.
   */
  intervalMs: number;
}

/** What the pages poll at unless something says otherwise. */
export const POLLING_DEFAULTS: Readonly<PollingSettings> = Object.freeze({
  intervalMs: 3000,
});

/** How much of the archive the tree asks for. */
export interface DocumentListSettings {
  /**
   * The most documents the tree's query returns. There is no paging past it, and a
   * tree cannot show "and more" the way a list can, so it is set well above an
   * archive's usual size and the query asks for only what a row draws.
   */
  limit: number;
}

/** What the tree asks for unless something says otherwise. */
export const DOCUMENT_LIST_DEFAULTS: Readonly<DocumentListSettings> = Object.freeze({
  limit: 1000,
});

/** How much extracted text the document page will show in the browser. */
export interface TextPreviewSettings {
  /**
   * The largest text object the page fetches to display, 512 KiB. Past it the
   * download button stands in for the text.
   */
  maxBytes: number;
}

/** What the text card will show unless something says otherwise. */
export const TEXT_PREVIEW_DEFAULTS: Readonly<TextPreviewSettings> = Object.freeze({
  maxBytes: 524_288,
});

/** How much of a document's tables the page draws. */
export interface TablePreviewSettings {
  /** The most rows drawn of one table. The copy and the download have every row. */
  maxRows: number;
}

/** What the tables card draws unless something says otherwise. */
export const TABLE_PREVIEW_DEFAULTS: Readonly<TablePreviewSettings> = Object.freeze({
  maxRows: 200,
});

/** How the upload panel sends files. */
export interface UploadSettings {
  /**
   * How many files are signed for and sent at once. A browser opens six connections to one host,
   * so more would only queue there, where a signed URL can expire while it waits.
   */
  concurrency: number;
}

/** What the upload panel sends at unless something says otherwise. */
export const UPLOAD_DEFAULTS: Readonly<UploadSettings> = Object.freeze({
  concurrency: 4,
});

/** How a file too large for one request is sent, in parts. */
export interface PartUploadSettings {
  /** How many parts are sent at once. Under a browser's six connections to one host, so other requests get through. */
  concurrency: number;
  /** How many times a part, or the call that completes the upload or starts its import, is sent again. */
  maxRetries: number;
  /** How long to wait before the first of those tries. */
  firstRetryDelayMs: number;
  /** What each wait is multiplied by to make the next. */
  retryDelayGrowth: number;
  /** How long a part may go without a byte sent, or an answer, before it is dropped and tried again. */
  stallTimeoutSeconds: number;
  /** How long the server may take to start an upload, sign a part's URL, drop an upload or start its import. */
  requestTimeoutSeconds: number;
  /** How long the server may take to complete an upload. The bucket can need minutes for thousands of parts. */
  completeTimeoutSeconds: number;
}

/** What an import's archive is sent at unless something says otherwise. */
export const PART_UPLOAD_DEFAULTS: Readonly<PartUploadSettings> = Object.freeze({
  concurrency: 3,
  maxRetries: 3,
  firstRetryDelayMs: 1000,
  retryDelayGrowth: 4,
  stallTimeoutSeconds: 120,
  requestTimeoutSeconds: 30,
  completeTimeoutSeconds: 600,
});

/** How the processing page keeps up. */
export interface ProcessingPageSettings {
  /**
   * How often the page asks while nothing is running or queued: slower than `POLLING_DEFAULTS`,
   * but still often enough that work started on another page or by the watched folder shows up.
   */
  idleIntervalMs: number;
}

/** What the processing page polls at unless something says otherwise. */
export const PROCESSING_PAGE_DEFAULTS: Readonly<ProcessingPageSettings> = Object.freeze({
  idleIntervalMs: 15_000,
});

/** How the sidebar's count of suggested merges keeps up. */
export interface MergeSuggestionSettings {
  /**
   * How often the count is asked again, whatever else is happening. A suggestion is written about
   * a minute after a batch of documents settles, by a job no page sees, so neither a write made
   * here nor the archive's poll (which stops once nothing is moving) would bring it.
   */
  countIntervalMs: number;
}

/** What the suggested merges' count polls at unless something says otherwise. */
export const MERGE_SUGGESTION_DEFAULTS: Readonly<MergeSuggestionSettings> = Object.freeze({
  countIntervalMs: 60_000,
});
