# Pipeline

The in-process runner, its step rows, failures, the thumbnail step, the Processing page
and the stored text's format: `server/src/pipeline/`, `server/src/processing/`.

## The pipeline is an in-process event, and that is deliberate

There is no queue: `completeDocumentUpload` emits `document.uploaded` and returns.
`createPipeline` holds an in-flight map keyed by document id, so the same document emitted
twice runs once, and a counting limiter (`OCR_CONCURRENCY`) bounds how many run at all —
OCR is CPU-bound and a dropped folder would otherwise fork one `ocrmypdf` per file.
Swapping in a real queue later means changing `server/src/pipeline/events.ts` and the boot call; the step
contract stays. Why: [0002](../decisions/0002-in-process-pipeline.md).

## `processing_steps` is the only pipeline state, and it is what makes a restart survivable

At boot `pipeline.resume()` re-emits every document still in `uploaded` or `processing`;
steps already `succeeded` or `skipped` are not re-run. The runner also inserts any step
rows that are missing (`onConflictDoNothing`), which is what lets a step added in a later
release reach documents that were mid-pipeline when the server upgraded. Documents that
had already *finished* are reached by `pipeline.catchUp()` at boot: a `ready` document
missing a row for any current step is put back to `uploaded` and emitted, and only the
missing steps run. That is how an existing archive gets indexed for search. Adding a step
is one file plus one entry in `STEPS`, at the end, so existing rows keep their positions.

## A step failure is recorded, never thrown

`pipeline.run()` resolves either way: the step and the document are marked `failed` with
the message, and the run stops there. There are no automatic retries —
`retryDocumentProcessing` resets the failed steps to `queued` and re-emits, and it only
accepts a document that is actually `failed`. `reprocessDocument` is the other way back
in: it accepts a `ready` or `failed` document, resets *every* step, optionally turns OCR
on or off, and clears `archiveKey` and `contentKey` and deletes their objects before
re-emitting, so a run that now produces no archive or no text does not leave the last one
showing.

## A thumbnail is the last step, and it never fails a document

The `thumbnail` step, last in `STEPS` (it produces no text, so the rule holds, and a
finished document reaches it through `catchUp()`), draws a JPEG
`THUMBNAIL_DEFAULTS.widthPx` wide and stores it at `thumbnails/<user>/<id>.jpg` in the
files bucket, beside the archive, as `documents.thumbnailKey`. `server/src/pipeline/thumbnail.ts::thumbnailSource` decides from what: a PDF's first page from its OCR archive when
there is one, else the original, with `pdftoppm` (poppler-utils, already in both Docker
stages for `pdftotext`); an image from the original, resized by Pillow through `python3
-c` the way `toOpaquePng` converts (first frame, EXIF turned, laid on white, cut at
`maxHeightPx` so a receipt roll is not a strip); an EPUB from the cover its package names
(`cover-image`, else `<meta name="cover">`, nothing guessed, `server/src/pipeline/epub.ts::readEpubCover`). Text, Markdown, CSV and HTML get none, and the app draws a type icon.
`detectThumbnailTools()` asks for both tools at boot (`config.thumbnailTools`); a missing
one makes the step `skipped` for what it would draw, not failed. A render that throws is a
`[thumbnail]` line and the step succeeds with no key: a picture in a list is not worth a
document waiting on a person. `deleteStoredFiles` and `reprocessDocument` delete the
object with the archive. The browser gets the URLs in one query per list,
`documentThumbnailUrls(ids)` (the caller's documents that have one; the rest are left out,
not refused), signed for `urlTtlMinutes` rather than the download's five because rows load
lazily, and `documentFileUrl(variant: THUMBNAIL)` for one. The rows draw it in
`ListItem`'s `leadingSlot` (`DocumentThumbnail`, `loading="lazy"`, the icon again if the
image fails). The tree has no thumbnail: `FileTree` has no hover slot, and `meta` is
inside the row's pressed area.

## The Processing page is read from the rows, not the runner

A document is `uploaded` from the moment it is handed to the runner until a slot frees,
`processing` until its last step, then `ready` or `failed`, so `processing { counts,
entries(state) }` (`server/src/processing/queue.ts`) needs nothing in memory and is right across a
restart. RUNNING and QUEUED list oldest first, the order the runner takes them; FAILED and
FINISHED (within `PROCESSING_DEFAULTS.finishedWithinHours`, by the last step's
`finishedAt`) newest first, each capped at `listLimit` while the counts stay exact. Every
read is the caller's and `notTrashed()`. The page is a `StatTile` per state as the filter,
the chosen one in `?view=`, with a row per document that links to it, a bar for a step
that reports progress, and Retry on a failed one. It polls at `POLLING_DEFAULTS` while
anything is running or queued and at `PROCESSING_PAGE_DEFAULTS.idleIntervalMs` otherwise,
never off, because work starts elsewhere. The nav row's count is what is moving, taken
from the archive's query, which the sidebar already polls. There is no cancel: the runner
cannot stop a step partway, and a button that only looked like it could would be worse
than none.

## Stored text says how it is written

`documents.content_format` is `plain` or `markdown`, and `storeContent` sets it with the
key: from the type by default (`hasHeadings`: Markdown, EPUB and HTML are stored with
headings), or as the vision step passes it. The index cuts by headings (`chunkSections`)
when it is `markdown`, not by the type, so a scan read as Markdown is searched by section;
`mayBeReceipt` still goes by the type, since a scan is a receipt however it was read. The
text download and the export name it `.md`. The Text tab draws it with cubeui's `Markdown`
(formatted) or a `CodeBlock` (plain), opening on formatted only for Markdown, because
Markdown joins an OCR sidecar's lines into one paragraph. An image in the text is drawn as
its alt text and never fetched, for the reason the preview never frames an HTML upload.
