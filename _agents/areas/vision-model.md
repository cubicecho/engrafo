# Vision model

The admin's vision model: its settings, the vision step, reading a folder, and title
suggestions: `server/src/vision/`, `server/src/pipeline/steps/vision.ts`,
`server/src/title-suggestion/`.

## The vision model is the admin's setting, read per run, and it replaces only the text

An OpenAI-compatible vision model can re-read a PDF's or image's pages and its transcript
replaces the extracted text; ocrmypdf still writes the PDF/A archive, because that is the
copy meant to outlive this instance and no model emits one. It is configured in Settings,
not the environment: `vision_settings` is a singleton row in `SERVER_TABLES`, written by
`setVisionSettings`, and only the admin reads or writes it (FORBIDDEN for anyone else: an
instance setting, not a row). The API key is write-only — left out keeps the stored one,
`''` clears it — and `visionModels` (what the form's model list is filled from, as soon as
the stored endpoint is known) sends the stored key only to the base URL it was stored
with, and refuses redirects. Both rules are agent-core's: the listing is its
`probeEndpoint`, which asks again every time and remembers nothing, the key goes where its
`resolveApiKey` says, and a base URL is stored as its `normalizeBaseUrl` writes it, so
`HTTP://Box:80/v1/` and `http://box/v1` are one endpoint. `PipelineConfig` is still
decided at boot, but the runner calls `loadVision()` at the start of every run and hands
the steps a `RunConfig` with `vision`, so a change reaches the next document without a
restart. Under Advanced the admin also sets the longest reply (`max_response_tokens`, null
is `VISION_DEFAULTS.pageMaxTokens`) and the image `detail` (`low`, `high`, or `auto`,
which null means and which sends no `detail` at all): a local encoder's prefill grows with
the square of the page's size, and `low` (512×512) is what makes it fast, at the cost of
fine print. The temperature is a setting too (null is `VISION_DEFAULTS.temperature`, 0.6,
not 0: greedy decoding on a thinking model loops until it hits the reply cap). Top P, Top
K, Min P and the presence, frequency and repeat penalties are nullable columns beside it,
and null means not sent, so the server's own default applies: `VisionConfig.sampler` holds
only those set, and `samplerBody` sends them as `ask()`'s `extraBody` under their wire
names (`top_p`, …), which agent-core drops and retries without when an endpoint refuses
one by name. "What it writes" is plain text or Markdown (`text_format`, null is plain):
Markdown sends `TRANSCRIBE_MARKDOWN` instead of `TRANSCRIBE` and takes off a fence wrapped
round a whole answer (`unfence`). Under Advanced the admin can write their own
instructions (`vision_settings.prompt`, at most `VISION_DEFAULTS.maxPromptChars`), which
replace the built-in one whatever the format (`visionInstruction`); null is the built-in,
and the built-in one sent back unchanged is stored as null, so an instance follows
improvements to it. `TRANSCRIBE_MARKDOWN` keeps tables as Markdown, not the HTML the
OCR-tuned models write, because the Text tab draws no HTML. Each page's user turn says
`page N of M` for a document of more than one, since pages are read alone. The `vision`
step sits after `ebook` and before `metadata`, breaking "new steps go last" because it
produces text. It runs when a model is set up, the document is a PDF or an image, and
either `visionRequested` is set or the model is on "Read automatically" and `ocrRequested`
is. "Skip OCR and read automatically" (`vision_settings.skip_ocr`, which a check allows
only with `auto`) is the same with the `ocr` step standing aside
(`visionReadsInsteadOfOcr`), so a page is not read twice: there is no PDF/A archive, the
model is shown the original, and a PDF still gets its own text layer from `pdf-text`
first. Pages are rasterised from the archive (already deskewed and upright) at 200 DPI
with Ghostscript; an image goes as uploaded, WebP, GIF and a see-through PNG as
`toOpaquePng`, and a TIFF as a PNG per frame, so a multi-page scan keeps its later pages.
The step reports each page through `reportProgress(done, total)` on its context, which
writes `processing_steps.progress_done` / `progress_total` (cleared whenever a step
starts). The document page polls while it runs, shows "Page 3 of 12" with a bar on the
step's History row, and swaps the History tab's dot for "Page 3/12"; any step can report,
and the app says only "3 of 12" for one with no `unit` in `app/src/lib/pipeline-steps.ts`.

## All pages or nothing, and who asked decides what a failure means

A page that does not come back, a reply that stopped at the reply limit (`askReply`'s
`finish_reason` is `length`: on a page that is a model looping, not a long page, and saved
it would put the loop over good text), every page blank (a model that did not read, not a
blank document), or more than `VISION_DEFAULTS.maxPages` (declined, never truncated)
writes nothing. On an automatic run the old text stays, a `[vision]` line is logged and
the step succeeds, so an endpoint being down never fails every scan filed meanwhile; when
OCR was skipped for the model, the step runs `ocrStep.run` there and then instead (if OCR
would have run without the model), so the document ends as it would have with no model at
all. On a run someone asked for, the step fails with the reason and Retry runs it again.
`readDocumentWithVision` (the document page's "Read with vision model") takes a ready or
failed PDF or image, claims it conditionally as retry and reprocess do, sets
`visionRequested`, and re-queues `vision`, `metadata`, `index` and any failed steps; it
keeps `archiveKey` and `contentKey`, because the step renders the archive and a failed
read keeps the old text. Re-running metadata and index is safe: metadata keeps user edits
and index swaps passages in one transaction. `visionRequested` sticks, as `ocrRequested`
does, so a later reprocess reads with the model again.

## A folder is read with the vision model from its menu

"Read with vision model…" is on a folder's menu only while `visionAvailable`, behind a
dialog (slow, and it replaces text) whose one switch is whether to go into the folders
inside it. `readFolderWithVision(id, includeSubfolders)` claims every settled PDF and
image in it through `claimForVision`, the same conditional claim and step reset
`readDocumentWithVision` uses, so two at once start one run each, and answers `queued`,
`busy` (still in the pipeline, left alone) and `notReadable`. The tree says what was
queued and links to the Processing page.

## A merged copy's title can be suggested, and the suggestion writes nothing

While `visionAvailable`, the dialog's Title field has "Suggest a title", which asks
`suggestDocumentTitle(ids)` (`server/src/title-suggestion/`), a root query named for any set of
documents so a rename can use it later. It reads them with `loadOwnedDocuments`, the
merge's own read (NOT_FOUND for anyone else's, a trashed or a `pending_upload` one, or a
non-UUID), and asks the admin's vision model, text only, through `askTextQuestion`
(`askReply` with its temperature and sampler): each one's title, `documentDate`, vendor
and the start of its text from the text bucket, read only as far as
`TITLE_SUGGESTION_DEFAULTS` allows (a cap per document, and an even share of a total, so
the last of a long merge is still in it). No model is BAD_USER_INPUT. `sanitizeTitle`
(pure, beside the prompt in `server/src/title-suggestion/prompt.ts`) makes the answer one line the name rule takes:
fences, quotes, bullets and "Title:" off, `/` a dash, capped at `titleMaxChars`. An answer
with nothing left, or one that hit the reply limit, is BAD_USER_INPUT saying so, never an
empty string. The answer only fills the field, still editable; a failure is an Alert under
it and leaves what was typed.
