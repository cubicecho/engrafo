// Every value someone might tune, as plain data. Nothing here computes, reads the environment or imports.

/** Settings for the HTTP door. */
export interface HttpSettings {
  /** Port the server listens on. `PORT` overrides it. */
  port: number;
  /** How long shutdown lets open requests finish before it cuts them. */
  drainSeconds: number;
  /** How long shutdown may take in all before a hard exit. Keep it under Docker's 10 s. */
  shutdownDeadlineSeconds: number;
  /** Express `trust proxy`: which hops may set X-Forwarded-For. False trusts none. `TRUST_PROXY` overrides it. */
  trustProxy: boolean | number | string;
}

/** The shipped values of `HttpSettings`. */
export const HTTP_DEFAULTS: Readonly<HttpSettings> = Object.freeze({
  port: 3004,
  drainSeconds: 5,
  shutdownDeadlineSeconds: 8,
  trustProxy: false,
});

/** The sign-in throttle. */
export interface RateLimitSettings {
  /** Attempts allowed per key inside one window. */
  maxAttempts: number;
  /** How long an attempt counts against its key. */
  windowMinutes: number;
  /** Past this many keys, a hit sweeps out the ones whose window has passed. */
  sweepAtKeys: number;
}

/** The shipped values of `RateLimitSettings`. */
export const RATE_LIMIT_DEFAULTS: Readonly<RateLimitSettings> = Object.freeze({
  maxAttempts: 10,
  windowMinutes: 15,
  sweepAtKeys: 10_000,
});

/** Sign-in and credential settings. */
export interface AuthSettings {
  /** How long a sign-in link works. */
  magicLinkTtlMinutes: number;
  /** Shortest signing secret production accepts, in characters. */
  minSecretLength: number;
  /** Where better-auth keeps sessions. `SESSION_STORE` overrides it. */
  sessionStore: 'memory' | 'database';
  /** Whether the network is trusted, so an address alone signs in. `SECURE_LOCAL_NET` overrides it. */
  secureLocalNet: boolean;
  /** Whether signing in means following a link. `AUTH_MAGIC_LINK` overrides it. */
  magicLink: boolean;
  /** Whether the link comes back in the API response outside development. `EXPOSE_MAGIC_LINK` overrides it. */
  exposeMagicLink: boolean;
  /** How long the token an OIDC callback hands the app works: the hop from the callback to `/auth/sso`. */
  oneTimeTokenTtlMinutes: number;
  /** What the login page's OIDC button calls the provider. `OIDC_NAME` overrides it. */
  oidcName: string;
  /** How a confidential OIDC client sends its secret. `OIDC_CLIENT_AUTH` overrides it. */
  oidcClientAuth: 'client_secret_basic' | 'client_secret_post';
  /** How long pairing waits on the provider before calling it unreachable. */
  oidcPairingTimeoutMs: number;
  /** How many OIDC providers may be paired at once, beside the environment's. */
  oidcMaxProviders: number;
  /**
   * How long after the server starts a provider may be paired from the login page while the instance has
   * no accounts. Past it, a restart opens it again; the admin may pair from Settings at any time.
   */
  ssoSetupWindowMinutes: number;
}

/** The shipped values of `AuthSettings`. */
export const AUTH_DEFAULTS: Readonly<AuthSettings> = Object.freeze({
  magicLinkTtlMinutes: 15,
  minSecretLength: 32,
  sessionStore: 'memory',
  secureLocalNet: false,
  magicLink: true,
  exposeMagicLink: false,
  oneTimeTokenTtlMinutes: 3,
  oidcName: 'SSO',
  // heautou's default, and the one the OIDC spec names as the default.
  oidcClientAuth: 'client_secret_basic',
  oidcPairingTimeoutMs: 10_000,
  oidcMaxProviders: 5,
  ssoSetupWindowMinutes: 15,
});

/** What an upload may be and how its row is filled in. */
export interface DocumentSettings {
  /** Largest file accepted, in bytes. `MAX_UPLOAD_BYTES` overrides it. */
  maxUploadBytes: number;
  /** Longest title, in characters. */
  titleMaxLength: number;
  /** Longest original filename kept, in characters. */
  filenameMaxLength: number;
  /** Most documents one `documentDuplicates` call may ask about: an upload panel's worth. */
  duplicateLookupMaxIds: number;
}

/** The shipped values of `DocumentSettings`. */
export const DOCUMENT_DEFAULTS: Readonly<DocumentSettings> = Object.freeze({
  // 100 MiB.
  maxUploadBytes: 104_857_600,
  titleMaxLength: 500,
  filenameMaxLength: 1000,
  duplicateLookupMaxIds: 200,
});

/** Folders and the names of what is filed in them. */
export interface FolderSettings {
  /** The longest folder name, in characters. Short enough to sit in a URL path later. */
  nameMaxLength: number;
  /** The most folders deep a folder upload may make under the one it goes into. */
  uploadPathMaxDepth: number;
}

/** The shipped values of `FolderSettings`. */
export const FOLDER_DEFAULTS: Readonly<FolderSettings> = Object.freeze({
  nameMaxLength: 64,
  uploadPathMaxDepth: 32,
});

/** API keys, which MCP clients send instead of a session. */
export interface ApiKeySettings {
  /** Characters of a key kept after its prefix, so the settings page can tell keys apart. */
  shownCharacters: number;
  /** The longest name a key may be given, in characters. */
  nameMaxLength: number;
}

/** The shipped values of `ApiKeySettings`. */
export const API_KEY_DEFAULTS: Readonly<ApiKeySettings> = Object.freeze({
  shownCharacters: 8,
  nameMaxLength: 60,
});

/** The MCP door: what one tool call may hand an agent. */
export interface McpSettings {
  /** The largest JSON body `/mcp` accepts. Tool calls are small; this is only a ceiling. */
  bodyLimit: string;
  /** Documents `engrafo_search` returns when not told how many. */
  defaultSearchResults: number;
  /** Documents `engrafo_list` returns when not told how many. */
  defaultListDocuments: number;
  /** The most documents `engrafo_list` returns in one call. */
  maxListDocuments: number;
  /** The most characters of text `engrafo_read` returns in one call; the rest is a later call. */
  readMaxChars: number;
}

/** The shipped values of `McpSettings`. */
export const MCP_DEFAULTS: Readonly<McpSettings> = Object.freeze({
  bodyLimit: '1mb',
  defaultSearchResults: 8,
  defaultListDocuments: 100,
  maxListDocuments: 1000,
  readMaxChars: 20_000,
});

/** The ocr step and the pipeline around it. */
export interface OcrSettings {
  /** Whether OCR is allowed on this instance. `OCR_ENABLED` overrides it. */
  enabled: boolean;
  /** Whether the upload form's toggle starts on. `OCR_DEFAULT` overrides it. */
  requestedByDefault: boolean;
  /** Tesseract language codes joined with `+`. `OCR_LANGUAGES` overrides it. */
  languages: string;
  /** How many documents are processed at once. `OCR_CONCURRENCY` overrides it. */
  concurrency: number;
  /** When a run is given up on as wedged. A long scan on one core takes minutes, so this is not an estimate. */
  timeoutMinutes: number;
  /** Resolution assumed for an image, which usually carries none and img2pdf refuses to guess. */
  imageDpi: number;
  /**
   * What ocrmypdf converts an unusual colour space to, so the PDF/A conversion does not refuse
   * the file with ColorConversionNeededError. Paperless-ngx's default.
   */
  colorConversionStrategy: 'RGB';
  /** How much of ocrmypdf's output is buffered before the run is abandoned, in bytes. */
  maxOutputBytes: number;
  /** How many lines from the end of stderr become the failure message. */
  errorTailLines: number;
  /**
   * The Python that turns a WebP or GIF into a PNG for ocrmypdf, with Pillow. Not a dependency of
   * its own: ocrmypdf is Python and needs Pillow, so wherever it runs this does too.
   */
  pngConverter: string;
  /** When turning an image into a PNG is given up on. It is one decode and one encode. */
  pngTimeoutMinutes: number;
}

/** The shipped values of `OcrSettings`. */
export const OCR_DEFAULTS: Readonly<OcrSettings> = Object.freeze({
  enabled: true,
  requestedByDefault: true,
  languages: 'eng',
  concurrency: 1,
  timeoutMinutes: 30,
  imageDpi: 300,
  colorConversionStrategy: 'RGB',
  // 16 MiB.
  maxOutputBytes: 16_777_216,
  errorTailLines: 5,
  pngConverter: 'python3',
  pngTimeoutMinutes: 5,
});

/**
 * The vision step: an OpenAI-compatible vision model re-reading a PDF's or an image's pages. Where
 * the model is and which one it is are not here: the admin sets them in the app (vision/settings.ts).
 */
export interface VisionSettings {
  /**
   * How long the model may go quiet on a page, the wait for its first word included, when the admin
   * has not said. A page is a prefill of several thousand image tokens before that first word:
   * seconds on a GPU, minutes on a CPU build, and a timeout sized for chat abandons the prefill just
   * before it pays off.
   */
  requestTimeoutSeconds: number;
  /** The shortest per-page timeout the settings accept. */
  minRequestTimeoutSeconds: number;
  /** The longest per-page timeout the settings accept: an hour, past which a page is wedged. */
  maxRequestTimeoutSeconds: number;
  /**
   * Resolution pages are rasterised at. Not the 300 ocrmypdf hands Tesseract: a vision model is
   * billed and prefilled by pixel count, and 300 DPI on US Letter is 8.4 megapixels, which most
   * servers downscale back below this before the encoder sees it.
   */
  pageDpi: number;
  /**
   * The most a page's answer may run to. A dense page of prose or a long table is 1,000 to 2,600
   * tokens, so this leaves room over that and no more: a model that loops repeats itself all the
   * way to it, and at local speeds (~150 tokens/s) 8,192 was a minute a page and 35,000 nearly
   * four. The admin's "longest reply" replaces it when set.
   */
  pageMaxTokens: number;
  /** The shortest "longest reply" the admin may set, in tokens: below it a page of text cannot fit. */
  minPageMaxTokens: number;
  /**
   * The longest "longest reply" the admin may set, in tokens: a model's context, not advice. The
   * settings page suggests staying under 16,384, since a higher limit reads no dense page better
   * and only makes a loop slower.
   */
  maxPageMaxTokens: number;
  /**
   * The sampling temperature a page is read at, unless the admin sets one. Not 0: greedy decoding
   * on a reasoning model loops, repeating a line until the reply hits `pageMaxTokens`, and a little
   * randomness is what breaks the loop. The cost is that the same page may read slightly
   * differently twice.
   */
  temperature: number;
  /** The highest temperature the admin may set. OpenAI's ceiling; past it the output is noise. */
  maxTemperature: number;
  /** How far a presence or frequency penalty may go either way. OpenAI's range, -2 to 2. */
  maxPenalty: number;
  /** The highest repeat penalty the admin may set. 1 is none; llama.cpp's useful range ends well short of 2. */
  maxRepeatPenalty: number;
  /**
   * Past this many pages the step declines rather than spending hours on one document. The
   * pipeline has no queue, so a 600-page scan at half a minute a page is the whole archive stalled
   * for an afternoon. It declines rather than truncating: half a document's text written over text
   * that was complete is worse than not running at all.
   */
  maxPages: number;
  /** When Ghostscript rasterising one document, or Pillow splitting a TIFF, is given up on as wedged. */
  rasterTimeoutMinutes: number;
  /**
   * The longest instruction the admin may write, in characters. It is prefilled with every page,
   * so a long one costs time on each; the built-in Markdown one is under 2,500.
   */
  maxPromptChars: number;
  /** How long an endpoint has to answer the settings page's request for its models. */
  modelsTimeoutSeconds: number;
  /** The most models the settings page is offered from one listing. */
  maxModels: number;
}

/** The shipped values of `VisionSettings`. */
export const VISION_DEFAULTS: Readonly<VisionSettings> = Object.freeze({
  requestTimeoutSeconds: 600,
  minRequestTimeoutSeconds: 10,
  maxRequestTimeoutSeconds: 3600,
  pageDpi: 200,
  pageMaxTokens: 4096,
  minPageMaxTokens: 256,
  maxPageMaxTokens: 131_072,
  temperature: 0.6,
  maxTemperature: 2,
  maxPenalty: 2,
  maxRepeatPenalty: 2,
  maxPages: 200,
  rasterTimeoutMinutes: 10,
  maxPromptChars: 8000,
  modelsTimeoutSeconds: 5,
  maxModels: 500,
});

/** Reading the text layer a PDF already has, with pdftotext. */
export interface PdfTextSettings {
  /** When pdftotext is given up on. It reads a text layer and renders nothing, so this is generous. */
  timeoutMinutes: number;
  /** How much text is buffered before the run is abandoned, in bytes. */
  maxOutputBytes: number;
}

/** The shipped values of `PdfTextSettings`. */
export const PDF_TEXT_DEFAULTS: Readonly<PdfTextSettings> = Object.freeze({
  timeoutMinutes: 5,
  // 64 MiB.
  maxOutputBytes: 67_108_864,
});

/** The thumbnail step: a small picture of a document's first page, for lists. */
export interface ThumbnailSettings {
  /** How wide a thumbnail is drawn, in pixels. Twice a list row's picture, for a sharp one on a dense screen. */
  widthPx: number;
  /**
   * The tallest a thumbnail may be, in pixels: a receipt roll or a long screenshot is cut to
   * this rather than drawn as a strip nobody can see in a row.
   */
  maxHeightPx: number;
  /** JPEG quality, 1-95 as Pillow and pdftoppm read it. */
  jpegQuality: number;
  /** When rendering one is given up on. One page, one decode, one encode. */
  timeoutMinutes: number;
  /**
   * The Python that resizes an image with Pillow. Not a dependency of its own: ocrmypdf is Python
   * and needs Pillow, so wherever OCR runs this does too.
   */
  resizer: string;
  /** The most an EPUB's cover image may unpack to, in bytes. */
  maxCoverBytes: number;
  /** How long a thumbnail's URL works. Longer than a download's, since a list is read for a while. */
  urlTtlMinutes: number;
  /** Most documents one `documentThumbnailUrls` call may ask about: a page of a list. */
  lookupMaxIds: number;
}

/** The shipped values of `ThumbnailSettings`. */
export const THUMBNAIL_DEFAULTS: Readonly<ThumbnailSettings> = Object.freeze({
  widthPx: 320,
  maxHeightPx: 640,
  jpegQuality: 80,
  timeoutMinutes: 2,
  resizer: 'python3',
  // 32 MiB.
  maxCoverBytes: 33_554_432,
  urlTtlMinutes: 60,
  lookupMaxIds: 200,
});

/** Saved searches, listed in the sidebar. */
export interface SavedSearchSettings {
  /** The longest name, in characters: it has to fit a sidebar row. */
  nameMaxLength: number;
}

/** The shipped values of `SavedSearchSettings`. */
export const SAVED_SEARCH_DEFAULTS: Readonly<SavedSearchSettings> = Object.freeze({
  nameMaxLength: 64,
});

/** Reading ebooks. */
export interface EbookSettings {
  /**
   * The most an EPUB's text files may unpack to, in bytes. A zip is small on the wire and can
   * be enormous inside it, and every chapter is held in memory while it is read.
   */
  maxUnpackedBytes: number;
}

/** The shipped values of `EbookSettings`. */
export const EBOOK_DEFAULTS: Readonly<EbookSettings> = Object.freeze({
  // 256 MiB.
  maxUnpackedBytes: 268_435_456,
});

/** How a text upload that is not UTF-8 is read. */
export interface TextSettings {
  /**
   * How many bytes from the start of a file the encoding is guessed from. The guess is
   * statistical and costs time in proportion; a file's first 64 KiB says as much as all of it.
   */
  encodingSampleBytes: number;
  /** The encoding taken when nothing else says: what Windows writes for Western languages. */
  fallbackEncoding: string;
}

/** The shipped values of `TextSettings`. */
export const TEXT_DEFAULTS: Readonly<TextSettings> = Object.freeze({
  encodingSampleBytes: 65_536,
  fallbackEncoding: 'windows-1252',
});

/** How a numeric date with nothing to tell its parts apart is read: `03/04/2025`. */
export type DateOrder = 'DMY' | 'MDY' | 'YMD';

/** The fields read from a document's text: its date, and a receipt's vendor, total and currency. */
export interface MetadataSettings {
  /**
   * How an ambiguous numeric date is read. `DATE_ORDER` overrides it. Day first is Paperless's
   * default and most of the world's; a US archive wants `MDY`.
   */
  dateOrder: DateOrder;
  /** A date before this year is not taken for the document's: a birth date, a founding year. */
  oldestYear: number;
  /**
   * How far past today a date may be and still be the document's, in days. One, for a receipt
   * printed in a zone ahead of the server's; a due date further out is not the document's date.
   */
  futureToleranceDays: number;
  /** How much of the text is read for a date, in characters. The date on a document is near its top. */
  dateScanChars: number;
  /** How much of the text is read for a receipt's fields, in characters. A receipt is short. */
  receiptScanChars: number;
  /** The longest vendor kept, in characters. A longer first line is a sentence, not a shop's name. */
  vendorMaxLength: number;
  /** How many of the first lines are looked at for a vendor's name. */
  vendorScanLines: number;
}

/** The shipped values of `MetadataSettings`. */
export const METADATA_DEFAULTS: Readonly<MetadataSettings> = Object.freeze({
  dateOrder: 'DMY',
  oldestYear: 1900,
  futureToleranceDays: 1,
  dateScanChars: 20_000,
  receiptScanChars: 20_000,
  vendorMaxLength: 80,
  vendorScanLines: 5,
});

/** The search index and the queries over it. The retrieval numbers are mcp-ragdown's, measured there. */
export interface SearchSettings {
  /** The longest passage embedded, in characters: about 400 tokens, inside the model's window. */
  chunkMaxChars: number;
  /** How many passages are embedded in one call. */
  embedBatchSize: number;
  /** How many passages each side (meaning, words) hands the fusion. */
  candidatePoolSize: number;
  /** Reciprocal rank fusion's constant: a hit at rank r scores 1 / (k + r). */
  rrfK: number;
  /**
   * The cosine under which a passage found only by meaning is dropped. Nearest neighbours always
   * exist, so without a floor a query about nothing returns the whole archive in some order.
   * granite-small's unrelated prompts topped out at 0.75 and on-topic questions sat above 0.86.
   */
  minCosine: number;
  /** How many documents a search returns when not told. */
  defaultResults: number;
  /** The most a search may ask for. */
  maxResults: number;
  /** The longest query accepted, in characters. */
  queryMaxChars: number;
  /** How much of the best passage a hit shows, in characters. */
  snippetChars: number;
  /** How much of a snippet comes before the first word that matched, as a fraction of it. */
  snippetLeadFraction: number;
  /** How many documents a filtered list with no search returns at a time when not told. */
  browsePageSize: number;
  /** The most a filtered list may ask for at a time. */
  browseMaxPageSize: number;
}

/** The shipped values of `SearchSettings`. */
export const SEARCH_DEFAULTS: Readonly<SearchSettings> = Object.freeze({
  chunkMaxChars: 1500,
  embedBatchSize: 16,
  candidatePoolSize: 50,
  rrfK: 60,
  minCosine: 0.8,
  defaultResults: 20,
  maxResults: 50,
  queryMaxChars: 500,
  snippetChars: 240,
  snippetLeadFraction: 0.3,
  browsePageSize: 50,
  browseMaxPageSize: 200,
});

/** The watched folder: a directory, such as a scanner's share, that files whatever lands in it. */
export interface WatchSettings {
  /** How often the directory is listed. `WATCH_POLL_SECONDS` overrides it. */
  pollSeconds: number;
  /**
   * How long a file's size and modification time must stay the same before it counts as written.
   * Scanners and SMB copies write slowly. `WATCH_STABLE_SECONDS` overrides it.
   */
  stableSeconds: number;
}

/** The shipped values of `WatchSettings`. */
export const WATCH_DEFAULTS: Readonly<WatchSettings> = Object.freeze({
  pollSeconds: 5,
  stableSeconds: 10,
});

/** The trash: where a deleted document waits, restorable, until it is purged. */
export interface TrashSettings {
  /** How long a document stays in the trash before it is deleted for good. `TRASH_RETENTION_DAYS` overrides it. */
  retentionDays: number;
  /** How often the trash is checked for documents past their time. Also once at boot. */
  purgeIntervalMinutes: number;
}

/** The shipped values of `TrashSettings`. */
export const TRASH_DEFAULTS: Readonly<TrashSettings> = Object.freeze({
  retentionDays: 30,
  purgeIntervalMinutes: 60,
});

/** The buckets and the URLs signed for them. */
export interface StorageSettings {
  /** What `S3_BUCKET` gains to name the text bucket. `S3_TEXT_BUCKET` overrides the whole name. */
  textBucketSuffix: string;
  /** How long a presigned upload URL works. */
  uploadUrlTtlMinutes: number;
  /** How long a presigned download URL works. */
  downloadUrlTtlMinutes: number;
  /** The most keys one delete call names. S3's own limit is a thousand. */
  deleteBatchSize: number;
  /**
   * How much of a file the server sends the bucket in one part, in bytes. A smaller file is one PUT. S3
   * and Backblaze B2 refuse a part under 5 MiB that is not the last.
   */
  filePartBytes: number;
  /** How many of a file's parts are sent at once. Each is held in memory while it is. */
  filePartConcurrency: number;
}

/** The shipped values of `StorageSettings`. */
export const STORAGE_DEFAULTS: Readonly<StorageSettings> = Object.freeze({
  textBucketSuffix: '-text',
  uploadUrlTtlMinutes: 15,
  downloadUrlTtlMinutes: 5,
  deleteBatchSize: 1000,
  // 8 MiB.
  filePartBytes: 8_388_608,
  filePartConcurrency: 4,
});

/** Export and import: the whole archive as one tar, out and back in. */
export interface BackupSettings {
  /** How long a minted export link works. Long enough to click, short enough not to leak usefully. */
  exportLinkTtlMinutes: number;
  /** The largest archive an import accepts, in bytes. `MAX_IMPORT_BYTES` overrides it. */
  maxImportBytes: number;
  /**
   * How much of an import's archive the browser sends in one part, in bytes. What a dropped connection
   * costs, so not large. An archive that would need more than S3's 10,000 parts gets larger ones.
   */
  importPartBytes: number;
  /** The largest `metadata.json` read, in bytes: it is held in memory and parsed whole. */
  metadataMaxBytes: number;
  /** How long a finished import's summary stays to be read, in minutes. Only the latest is ever shown. */
  importRetentionMinutes: number;
}

/** The shipped values of `BackupSettings`. */
export const BACKUP_DEFAULTS: Readonly<BackupSettings> = Object.freeze({
  exportLinkTtlMinutes: 5,
  // 50 GiB.
  maxImportBytes: 53_687_091_200,
  // 16 MiB.
  importPartBytes: 16_777_216,
  // 64 MiB.
  metadataMaxBytes: 67_108_864,
  importRetentionMinutes: 1440,
});

/** The processing page: what the pipeline is doing and has just done. */
export interface ProcessingSettings {
  /** How far back "finished" looks, in hours. */
  finishedWithinHours: number;
  /** The most documents one state lists. The counts are exact past it. */
  listLimit: number;
}

/** The shipped values of `ProcessingSettings`. */
export const PROCESSING_DEFAULTS: Readonly<ProcessingSettings> = Object.freeze({
  finishedWithinHours: 24,
  listLimit: 200,
});

/**
 * Points each signal adds to the case that one document continues another, or takes from it
 * when negative. Every key under a signal is a kind that signal can report.
 */
export interface MergeSuggestionWeights {
  /** Where a pair with no evidence either way starts, before the logistic. */
  bias: number;
  timeGap: { close: number; near: number; apart: number; far: number };
  filename: { next: number; series: number; unrelated: number };
  pageMarkers: {
    consecutive: number;
    sameSet: number;
    restart: number;
    complete: number;
    conflict: number;
    none: number;
  };
  identifiers: { shared: number; none: number };
  documentDate: { agree: number; onlyFirst: number; conflict: number; none: number };
  vendor: { agree: number; onlyFirst: number; conflict: number; none: number };
  textFlow: { runsOn: number; freshStart: number; none: number };
  embedding: { similar: number; dissimilar: number; none: number };
}

/** Suggesting merges of a scan filed as several documents: one file per page, or front and back apart. */
export interface MergeSuggestionSettings {
  /** How far back the suggester looks for documents to compare. */
  lookbackDays: number;
  /** Two documents filed further apart than this are never compared. */
  pairWindowHours: number;
  /** How long the suggester waits after the last finished run before it scores a batch. */
  quietSeconds: number;
  /** A pair below this confidence (0–1) is not linked, and a group with such a link is not suggested. */
  minConfidence: number;
  /** A confidence at or above this is High. */
  highBand: number;
  /** A confidence at or above this, and under `highBand`, is Medium; below is Low. */
  mediumBand: number;
  /** The confidences (0–1, inclusive) the model is asked to confirm when one is set up. */
  aiBand: Readonly<{ min: number; max: number }>;
  /** How much of each document's text the scorer and the model see, in characters from its start and its end. */
  aiContextChars: number;
  /**
   * How far the model's answer moves a step, in the scorer's points per unit of the model's
   * confidence (0–1): added when it says the step continues, taken away when it says not.
   */
  aiWeight: number;
  /** How many steps the model is asked about at once. */
  aiConcurrency: number;
  /** How long a step the model failed on waits before it is asked again, in minutes. */
  aiRetryMinutes: number;
  /** The longest reply the model may write about one step, in tokens. Room for a model that thinks first. */
  aiMaxResponseTokens: number;
  /** How long the model may go quiet on one answer, in seconds, when the admin's own timeout is longer. */
  aiRequestTimeoutSeconds: number;
  /** The longest reason kept from the model's answer, in characters. It is read on a card. */
  aiReasonMaxChars: number;
  /** Filed at most this far apart is "close" in time. */
  closeSeconds: number;
  /** Filed at most this far apart, and further than `closeSeconds`, is "near". */
  nearSeconds: number;
  /** Filed further apart than this is "far", which counts against. */
  farSeconds: number;
  /** A mean-embedding cosine at or above this is similar content. */
  similarCosine: number;
  /** A mean-embedding cosine below this is unrelated content, the only way an embedding counts against. */
  dissimilarCosine: number;
  /** The fewest digits a labelled number needs to count as an identifier, so a quantity or a year does not. */
  minIdentifierDigits: number;
  /** How many of a document's first non-empty lines are read for a letterhead, a date or a greeting. */
  letterheadLines: number;
  /** The largest "of N" a page marker may state before it is taken for some other number. */
  maxPageTotal: number;
  /** How many documents' texts a rescore reads from the text bucket at once. */
  textReadConcurrency: number;
  weights: Readonly<MergeSuggestionWeights>;
}

/**
 * The shipped values of `MergeSuggestionSettings`. The weights were set against the fixtures in
 * `__tests__/merge-suggestions/`; dismissals are logged with their scores so they can be tuned.
 */
export const MERGE_SUGGESTION_DEFAULTS: Readonly<MergeSuggestionSettings> = Object.freeze({
  lookbackDays: 14,
  pairWindowHours: 6,
  quietSeconds: 60,
  minConfidence: 0.5,
  highBand: 0.85,
  mediumBand: 0.65,
  aiBand: Object.freeze({ min: 0.4, max: 0.85 }),
  aiContextChars: 1500,
  // As strong as the strongest signal, a printed page marker: a sure answer (0.9) takes a Medium
  // step (0.73) to High (0.98), or below minConfidence (0.15).
  aiWeight: 3,
  aiConcurrency: 2,
  aiRetryMinutes: 30,
  aiMaxResponseTokens: 2048,
  aiRequestTimeoutSeconds: 120,
  aiReasonMaxChars: 200,
  // A sheet feeder files a page every few seconds; a person turning pages on a flatbed, or
  // photographing them, takes a minute or two. Someone scanning one document after another is a
  // few minutes apart, so "near" is barely a plus.
  closeSeconds: 120,
  nearSeconds: 600,
  farSeconds: 3600,
  // Search's floor for an unrelated prompt is 0.75 on single passages; a mean over a document's
  // passages sits nearer the centre, so similar has to be higher and dissimilar much lower.
  similarCosine: 0.85,
  dissimilarCosine: 0.4,
  minIdentifierDigits: 5,
  letterheadLines: 4,
  maxPageTotal: 500,
  textReadConcurrency: 8,
  weights: Object.freeze({
    // Time and a sequential name together, and nothing else, land in Medium (0.73), where the
    // model is asked: a scanner names two unrelated receipts in sequence just as readily.
    bias: -2.5,
    // Near and a sequential name, and nothing else, stay under minConfidence (0.44).
    timeGap: Object.freeze({ close: 1.5, near: 0.25, apart: 0, far: -1 }),
    filename: Object.freeze({ next: 2, series: 0.5, unrelated: -0.5 }),
    // The strongest signal: a printed "page 2 of 3" is the document saying it continues, and
    // "page 3 of 3" with an unnumbered page after it is one saying it has ended.
    pageMarkers: Object.freeze({ consecutive: 3, sameSet: 1, restart: -2, complete: -1.5, conflict: -2, none: 0 }),
    identifiers: Object.freeze({ shared: 1.5, none: 0 }),
    // A conflicting date is weaker than a conflicting vendor: the first date on a statement's
    // second page is often a transaction's, while a vendor is only read beside a total.
    documentDate: Object.freeze({ agree: 0.5, onlyFirst: 0.5, conflict: -1.5, none: 0 }),
    // Only the first naming a vendor says nothing: a vendor is read beside the total, which is on
    // a document's last page, not its first.
    vendor: Object.freeze({ agree: 0.5, onlyFirst: 0, conflict: -2.5, none: 0 }),
    textFlow: Object.freeze({ runsOn: 2, freshStart: -1.5, none: 0 }),
    // Weak by design: pages of one document and two documents on one subject look alike.
    embedding: Object.freeze({ similar: 0.5, dissimilar: -1, none: 0 }),
  }),
});

/** Merging documents into one PDF, which is filed as a new document. */
export interface MergeSettings {
  /** The most documents one merge may take. It runs inside the request, so it is bounded. */
  maxDocuments: number;
  /**
   * The Python that merges with pikepdf and img2pdf. Neither is a dependency of its own:
   * ocrmypdf is built on both, so wherever OCR is installed this runs too.
   */
  python: string;
  /** When a merge is given up on, in minutes. Copying pages, not drawing them. */
  timeoutMinutes: number;
}

/** The shipped values of `MergeSettings`. An image that states no resolution gets `OCR_DEFAULTS.imageDpi`. */
export const MERGE_DEFAULTS: Readonly<MergeSettings> = Object.freeze({
  maxDocuments: 100,
  python: 'python3',
  timeoutMinutes: 5,
});

/** Asking the vision model, text only, for a title for one or more documents. */
export interface TitleSuggestionSettings {
  /** The most documents one suggestion may read. A merge's worth. */
  maxDocuments: number;
  /** The most of one document's extracted text the model is shown, in characters: its first page or so. */
  textPerDocumentMaxChars: number;
  /**
   * The most extracted text the model is shown across all of them, in characters, shared evenly, so
   * the last document of a long merge is still in it. Kept small: a local model prefills all of it.
   */
  textTotalMaxChars: number;
  /** The longest title suggested, in characters. Far under `DOCUMENT_DEFAULTS.titleMaxLength`: it is read in a tree row. */
  titleMaxChars: number;
  /** The longest reply the model may write, in tokens. Room for a model that thinks before a short answer. */
  maxResponseTokens: number;
  /** How long the model may go quiet, in seconds, when the admin's own timeout is longer: someone is waiting on the button. */
  requestTimeoutSeconds: number;
}

/** The shipped values of `TitleSuggestionSettings`. */
export const TITLE_SUGGESTION_DEFAULTS: Readonly<TitleSuggestionSettings> = Object.freeze({
  maxDocuments: 100,
  textPerDocumentMaxChars: 2000,
  textTotalMaxChars: 8000,
  titleMaxChars: 120,
  maxResponseTokens: 2048,
  requestTimeoutSeconds: 120,
});

/** Reading the tables out of a document's Markdown text. */
export interface TableSettings {
  /** The largest text tables are read from, in bytes. An ordinary one this size takes a second or two. */
  maxTextBytes: number;
  /**
   * The most cells one document's tables may come to, blanks included. Rows are filled out to
   * their header's width, so a small file with a very wide header could ask for billions.
   */
  maxCells: number;
  /** When reading one document's tables is given up on. */
  timeoutSeconds: number;
  /** How many documents' tables are read at once, each on a thread of its own. */
  concurrency: number;
}

/** The shipped values of `TableSettings`. */
export const TABLE_DEFAULTS: Readonly<TableSettings> = Object.freeze({
  // 512 KiB, which is also the most text the app shows.
  maxTextBytes: 524_288,
  maxCells: 100_000,
  timeoutSeconds: 10,
  concurrency: 2,
});
