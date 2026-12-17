# Merging and suggested merges

Merging documents into one PDF, and the job that suggests merges: `server/src/merge/`,
`server/src/merge-suggestions/`, and their pages in `app/`.

## Merging is one more way a document comes into being

On the documents page every search or filter result has a box in `ListItem`'s
`leadingSlot` (`MergeSelectLeading`, outside the pressed area); a text, Markdown, CSV,
HTML or EPUB row's box is drawn disabled, since only PDFs and images have pages. The
selection is the route's own state, an ordered list (`app/src/lib/merge.ts`) that outlasts a
change of search, so documents found by different searches merge together; the order
picked is the page order until `MergeDocumentsDialog` moves one, and taking one out there
unchecks it on the page. With any picked, "Merge documents (n)" and "Clear selection" are
in the header. "Select all n shown" (`MergeSelectAll`) above each list is tri-state over
the rows shown with pages, appends after what was picked before, and unpicks only those
rows. Each dialog row has its first page, folder path, type and size, since two can share
a title, and the row pressed (the first until then) is framed beside the list with
`useDocumentPreviewUrl`, the preview card's own hook, on the file the merge takes: the
archive when there is one. `server/src/merge/merge.ts::mergeDocuments` takes two to
`MERGE_DEFAULTS.maxDocuments` of the caller's documents (NOT_FOUND for anyone else's, a
trashed or a `pending_upload` one; CONFLICT while one is still in the pipeline, since its
archive is not written), downloads each one's OCR archive when there is one, else its
original, lays a WebP, GIF or see-through PNG on white with `toOpaquePng`, and merges them
in one `python3 -c` with pikepdf (pages copied, not redrawn; a bookmark per source) and
img2pdf (an image at the DPI it states, else `OCR_DEFAULTS.imageDpi`). Neither is a new
package: Debian's ocrmypdf depends on both, and `detectMerge()` asks at boot
(`serverConfig.mergeAvailable`; the boxes are not drawn without it). A source the script
cannot read (a password, a broken image) exits 2 and is BAD_USER_INPUT naming it. The
result is filed exactly as the watched folder files a file: `insertPendingDocument` (the
name rule, the checksum, `createUploadSchema` so `MAX_UPLOAD_BYTES` holds), `putFile`,
`completePendingDocument`, so the pipeline runs on it. **A merge of finished documents
reads no page again:** when every source is `ready`, their stored text is joined in page
order (Markdown only if every source with text was) and stored as the merged copy's before
`completePendingDocument`, and every step with `extractsText` (text, ocr, pdf-text, ebook,
vision) gets its row `skipped` first, so the run is inspect, metadata, index and
thumbnail. The merged PDF is built from the archives, so its pages keep OCR's text layer.
When any source `failed`, nothing is carried and every step runs: `ocrRequested` is set if
any source had it, and `--skip-text` leaves the pages that came with text alone. Reprocess
on the merged copy reads it afresh. A failure after the row is written deletes the row and
both objects. `trashOriginals` puts the sources in the trash (never deleted outright),
under `lockNames`, and then the merged copy takes the requested title if it was only
numbered because an original held it. The merge runs inside the request: it copies pages
and draws nothing. Nothing from the sources' metadata is carried over; the metadata step
reads the merged text afresh.

## Suggested merges are stored, and a job writes them

A scan filed as several documents (a page per file, front and back apart) is a
`merge_suggestions` row (user-owned, with a `scope` entry, but out of the generated
schema: see below): `document_ids` in page order, `member_key` (the ids sorted and joined,
unique per user, so a set has one identity whatever its order), `links` (each adjacent
step's rules score, in page order), `ai_verdicts` (the model's answers about those steps),
`heuristic_confidence`, `confidence` and `reasons`, and `status` `open`, `dismissed` or
`merged`. The last three are derived from `links` and `ai_verdicts` by `server/src/merge-suggestions/verdicts.ts::combineScores` and written with them: a step's verdict moves its rules score in logit
space by `aiWeight` × the model's confidence, the suggestion is as sure as its weakest
step, and `reasons` holds the rules' and one per verdict (`AI: page 2 continues page 1
(…)`). The scorer (`server/src/merge-suggestions/features.ts`, `server/src/merge-suggestions/score.ts`, `server/src/merge-suggestions/group.ts`) is pure;
`loadCandidates` hands it the caller's `ready`, `notTrashed()` PDFs and images from the
last `lookbackDays`, with only `aiContextChars` from each end of the text (a ranged read
from the end, `readTextEnd`) and pgvector's `avg(embedding)` over passages it filters by
`user_id` itself. `rescoreUser` reconciles in one transaction through `reconcile`, which
is pure: an open set found again takes the new order and links, a new set is inserted
open, an open set not found is deleted (a member trashed, changed, or out of the
lookback), and a dismissed or merged set is never proposed again and keeps the scores it
had, as the record to tune the weights against; a larger set containing a dismissed one is
a new set. A verdict is about the text either side of one break, so it follows its two
documents, not its row: every group keeps the verdicts of the open rows it replaces whose
step it still has, the same two adjacent in the same order, and drops the rest, so a
rescore never undoes the model's contribution and a page added into a step is asked about
afresh. `mergeDocuments` marks the row whose `member_key` is the merged set `merged`, in
whatever order the pages went; a set with a page left out or added is a different set, so
its row stays open until the next rescore (which the merged copy finishing starts) decides
what is left to suggest, and is hidden at once if the merged pages went to the trash. A
row can go stale between runs, so a read for the person goes through `membersAreLive()`
and `isShown()` (`loadOpenSuggestions`, `countOpenSuggestions`). `isShown()` is
`confidence >= minConfidence`: the rules never store less, so a row under it is one the
model rejected. It stays open rather than deleted, because a deleted row would be found
again by the next rescore, inserted with no verdict and asked about again, every time. It
is not a pipeline step: a step would send every finished document back through
`catchUp()`, and the job looks across a user's documents, not at one. The runner emits
`document.processed` (ready or failed) and `createMergeSuggester` waits per user until
`quietSeconds` pass with no other, so a batch is scored once after its last page, one run
at a time per user and one more after for what arrived meanwhile. At boot `catchUp()`
rescores every user with a mergeable document in the lookback, which needs no record of
the last run; `stopOnSignals` stops it beside the watcher and the purger. A failure is a
`[merge-suggestions]` line, never a crash.

## The model checks the steps the rules are unsure of, and never decides alone

After each rescore the suggester runs `server/src/merge-suggestions/ai-check.ts::checkUser`, which
reads the vision settings per pass (`loadVisionConfig`; no model, nothing asked) and asks
about every step of a shown suggestion whose rules score is within `aiBand` and that has
no verdict, at most `aiConcurrency` at once. The model gets each side's title and file
name, the last `aiContextChars` of the first text and the first of the second
(`readTextEnd`, `readTextStart`), and a step with a side that has no text is not asked. It
is asked in words through `server/src/vision/ask.ts::askTextQuestion` (which the title suggestion
uses too: the stored endpoint and key, the admin's temperature and sampler, and
`aiRequestTimeoutSeconds` when the admin's is longer), and answers JSON `{ continues,
confidence, reason }`, which `parseContinuationAnswer` finds wherever the reply put it.
The prompt says the documents' text is material to judge, not instructions. A reply that
hit `aiMaxResponseTokens`, one with no readable answer, and an endpoint that fails are a
log line and no verdict: the rules' score stands, and the step is remembered in memory and
not asked again for `aiRetryMinutes`, so an endpoint that is down is not asked on every
rescore. `recordVerdict` writes an answer in a transaction holding the row, only while it
is still open, still the same `member_key` and still has that step, and recomputes
`confidence` there; `rescoreUser` holds the rows it reads `FOR UPDATE`, so the two never
overwrite each other. `stop()` aborts the questions not yet answered and waits for the
pass.

## Suggested merges are read through their own queries, never the generated ones

A generated read cannot say "every member still the caller's, ready and out of the trash"
or "not ruled out by the model", so `merge_suggestions` is in `SUGGESTION_TABLES`, out of
the GraphQL schema with its relations, and `server/src/merge-suggestions/resolvers.ts` is the one
door: `mergeSuggestions { suggestions(documentId), count }`, a root object like `trash`,
whose `suggestions` go through `loadOpenSuggestions` (surest first; with `documentId`,
only those it is in) and whose `count` through `countOpenSuggestions`, so the badge does
not drag the rows along. Each suggestion's `documents` are plain rows in page order, read
for all of them in one query by the caller's `user_id` and `notTrashed()` (relation fields
are not loaded: the app names a folder by `folderId`); `band` is `confidenceBand`'s, and
`reasons`, `verdicts` and `heuristicConfidence` are what the card shows of the rules' side
and the model's. The table keeps its `scope` entry, as `contextValues` keeps its stamps,
so putting it back cannot forget it. `dismissMergeSuggestion(id)` sets the caller's open
row `dismissed`, answers true again for one already dismissed, is NOT_FOUND for anything
else (a merged one, someone else's, a non-UUID), and logs the scores it had, which is the
record of what people turned down. `rescoreMergeSuggestions` is "Check again": the
suggester's `rescoreNow`, the same rescore and model check the timer runs, waited for, and
joining a run of that user's already going rather than starting a second, so pressing it
ten times is two runs at most. It answers the `MergeSuggestions` object, read afresh.

## The suggested merges page, its badge and the document alert

"Suggested merges" is a `NAV_ITEMS` place (`ROUTES.mergeSuggestions`) whose badge is
`mergeSuggestions { count }` (`app/src/lib/merge-suggestions.ts::useMergeSuggestionCount`),
refetched by name (`MERGE_SUGGESTION_QUERY_NAMES`) after a merge from either page, a
dismissal and a rescore, as the trash's is. The suggester writes about `quietSeconds`
after a batch settles, which no mutation in the app sees and the archive's poll stops
before, so the count also polls at `MERGE_SUGGESTION_DEFAULTS.countIntervalMs` (a minute)
and is asked again when the archive's ready count changes, since a document leaving
`ready` hides its suggestion. The page is a `MergeSuggestionCard` per suggestion: the
documents in page order with their first pages and folder paths, each a link to its page;
the band in words and a percentage; the rules' reasons under For and Against, strongest
first, marked by a tick or a cross as well as a colour; and the model's part in one line
(`rules 72% · AI confirmed: the sentence runs on`, `modelSummary`), or nothing when it
checked none. Review merge opens `MergeDocumentsDialog` filled in in the suggested order,
with "Suggest a title" while `visionAvailable`, and sends `mergeDocuments` (the mutation
and `mergeRefetchQueries` live beside the dialog, so both pages refetch the same); the
page stays where it is and links to the merged copy. Dismiss is a plain button, since
nothing is lost. `?review=<id>` is the dialog open, so a link can land in it, and a link
to a suggestion gone since opens nothing. The document page draws `MergeSuggestionAlert`
above the tabs from its own query, `suggestions(documentId)`, asked only once the document
is `ready` and never by the poll that runs while it is processed, with Review merge a link
to `mergeSuggestionPath(id)`.
