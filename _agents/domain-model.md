# Domain model

What Engrafo is made of: its concepts, who may change them, and what always holds. This
file lives at `_agents/domain-model.md` and describes the code **as it is on this branch**.
Proposed changes are `M` items in `_agents/coding-standards-todos.md` and in the pull
request that makes them; they are written in here by the commit that makes them true. Use
these terms, and only these, in code, tests, docs and reviews.

Code is named as a path from the repo root or as `path::Symbol`, so tools can follow each
reference to the code.

## Purpose

A minimal self-hosted document archive. Goals, users and non-goals are in
[vision.md](vision.md); where the code is, in [map.md](map.md).

## Flow

```mermaid
flowchart LR
  upload[Upload] --> doc[Document]
  watch[Watched folder] --> doc
  merge[Merge] --> doc
  import[Import] --> doc
  doc --> pipeline[Pipeline steps]
  pipeline --> text[Text]
  pipeline --> fields[Document date and receipt]
  text --> passages[Passages]
  text -. read when asked .-> tables[Tables]
  passages --> search[Search]
  doc --> folder[Folder]
  folder --> mcp[MCP client]
  search --> mcp
  pipeline -. document processed .-> suggester[Merge suggester] --> suggestion[Merge suggestion] --> merge
```

- **Upload:** a document is created before its bytes exist, the browser puts the file in
  the bucket, and completing the upload starts the pipeline.
- **Filing:** every document sits in a folder or at the top level, under a name unique
  there.
- **Reading:** the pipeline's steps produce the document's text, its archive PDF, its
  extracted fields, its passages and its thumbnail.
- **Finding:** search ranks the caller's documents by their passages and titles; browse
  lists them under the same filters.
- **Merging:** the merge suggester proposes split scans; a person merges them into a new
  document.
- **Sharing:** a shared folder is readable by an MCP client holding its owner's API key.

Dependencies point from the edges to the document: search, merge, trash, backup and MCP
know about documents and folders; documents know nothing of them. The pipeline knows only
the step contract (`server/src/pipeline/runner.ts::createPipeline`).

## Actors

Who can change things, and through what.

| Actor | Is | Reaches the system through | May change |
|---|---|---|---|
| User | A signed-in person | A GraphQL session | Their own documents, folders, saved searches, API keys and merge suggestions' status; nothing of anyone else's |
| Admin | The first account (`users.is_admin`) | A GraphQL session | What a user may, plus the instance's vision settings and OIDC providers |
| Anyone, before the first account | Whoever installed the instance | The login page's "Set up sign-in" tab | OIDC providers, while no account exists and the setup window is open |
| MCP client | An AI agent | `/mcp` with an API key | Nothing: it reads the key owner's shared folders |
| Watched folder | Files dropped on a share | `WATCH_DIR`, polled by the server | Files new documents and folders into the `WATCH_OWNER` account; deletes a file only after it is stored |
| Pipeline runner | The server's background work | `document.uploaded` events | A document's status, error, object keys, text, extracted fields (never one the user set), passages and step rows |
| Merge suggester | The server's background job | `document.processed` events, and "Check again" | `merge_suggestions` rows: their links, scores, reasons, the model's verdicts, and deleting open rows no longer found |
| Trash purger | A timer in the server | `TRASH_RETENTION_DAYS` | Purges documents trashed longer than the retention |
| OIDC provider | An identity provider | Its sign-in callback | Signs in, or creates, the account whose address it vouches for |
| Vision model | An OpenAI-compatible endpoint the admin set up | Asked by the server | Nothing directly: its answers become text, a suggested title, or a verdict the code applies |

## Lifecycles

### Document

```mermaid
stateDiagram-v2
  [*] --> pending_upload: createDocumentUpload, by a user (or the watcher, a merge, an import)
  pending_upload --> uploaded: completeDocumentUpload, once the object is in the bucket
  pending_upload --> [*]: deleteDocument, at once with its object
  uploaded --> processing: the runner takes it
  processing --> ready: every step succeeded or was skipped
  processing --> failed: a step failed
  failed --> uploaded: retryDocumentProcessing, by a user
  ready --> uploaded: reprocessDocument or readDocumentWithVision, by a user
  failed --> uploaded: reprocessDocument or readDocumentWithVision, by a user
  ready --> uploaded: catchUp at boot, for a step it has no row for
```

**Trashed** is not a status: it is `deleted_at` set beside any status but
`pending_upload`. `deleteDocument` sets it (`server/src/trash/trash.ts::trashDocument`),
`restoreDocument` clears it (`server/src/trash/trash.ts::restoreDocument`), and a purge
deletes the row and its objects (`server/src/trash/trash.ts::purgeTrash`). A trashed
document is out of every read but the trash's (`server/src/trash/trash.ts::notTrashed`).

### Processing step

```mermaid
stateDiagram-v2
  [*] --> queued: the document is completed, or the runner finds the row missing
  queued --> running: the runner reaches it
  queued --> skipped: the step does not apply to this document
  running --> succeeded
  running --> failed: the step threw
  failed --> queued: retry or reprocess, by a user
  succeeded --> queued: reprocess, by a user
  skipped --> queued: reprocess, by a user
```

The steps run in the order of `server/src/pipeline/step-list.ts::STEPS`. A step cut off by
a shutdown is left `running` and run again by `resume()` at the next boot.

### Merge suggestion

```mermaid
stateDiagram-v2
  [*] --> open: a rescore finds a new set
  open --> [*]: a rescore no longer finds it
  open --> dismissed: dismissMergeSuggestion, by a user
  open --> merged: mergeDocuments with exactly its documents
```

**Shown** is an open suggestion whose documents are all still the user's, `ready` and out
of the trash (`server/src/merge-suggestions/store.ts::membersAreLive`), and whose
confidence clears `minConfidence` (`server/src/merge-suggestions/store.ts::isShown`). An
open row under it is one the model rejected; it stays so it is not asked about again.

### Import run

`running`, then `done` or `failed`, in memory only, one at a time per user
(`server/src/backup/state.ts::createImportJobs`). A restart forgets it; importing the
same archive again finishes it, since a document already filed is skipped by checksum.
Starting the user's latest run again, by its upload's key, answers that run.

## Invariants

| Invariant | Enforced by |
|---|---|
| The system shall scope every generated read to the caller's rows. | `server/src/graphql/tenancy.ts::scope`. Tests: `server/src/__tests__/graphql/tenancy.test.ts` (fails when a table has no entry) |
| The system shall never answer FORBIDDEN for a row the caller does not own; it answers NOT_FOUND. | `server/src/documents/resolvers.ts::loadOwned`. FORBIDDEN is only for an instance setting (`server/src/sso/resolvers.ts`, `server/src/vision/resolvers.ts`) |
| The system shall never give two filed things in one folder the same name, ignoring case. | `uq_documents_user_folder_title` in `db/src/models/documents.ts` and `uq_folders_user_parent_name` in `db/src/models/folders.ts`. `server/src/folders/names.ts::assertNameFree` checks across the two tables, under `server/src/folders/names.ts::lockNames` |
| When a document is completed, the system shall check that the stored object's size matches what was declared. | `server/src/documents/create.ts::completePendingDocument` |
| If a document is already past `pending_upload`, then completing it again shall change nothing. | `server/src/documents/create.ts::completePendingDocument` |
| If a step fails, then the system shall record the failure on the step and the document and stop the run, never throw. | `server/src/pipeline/runner.ts::createPipeline` |
| The system shall never overwrite a document date or receipt the user set. | `server/src/pipeline/steps/metadata.ts::metadataPatch` |
| The system shall leave a trashed document out of every read but the trash's. | `server/src/graphql/tenancy.ts::scope` for generated reads. `server/src/trash/trash.ts::notTrashed` in each hand-written read. `server/src/__tests__/trash/reads.test.ts` fails on a read that reaches neither it nor `documents.deletedAt` and is not in its `ALLOWED` table |
| The system shall never store a document's text in `documents`; in Postgres, its passages are the only copy. | `server/src/pipeline/content.ts::storeContent` is the only writer of text, and writes it to the text bucket. `db/src/models/documents.ts` has no text column. |
| The system shall delete the original of a document past `pending_upload` only when it purges the document. | `server/src/trash/trash.ts::purgeTrash`, the one caller of `deleteStoredFiles` for such a document. `documents.folder_id` is `ON DELETE RESTRICT`, so deleting a folder cannot drop the row |
| If the vision model does not return every page, then the system shall write none of its text. | `server/src/pipeline/steps/vision.ts` (`transcribe` throws, and the step stores nothing) |
| The system shall never fail a document because its thumbnail could not be drawn. | `server/src/pipeline/steps/thumbnail.ts` (a failed render is a `[thumbnail]` line and no key) |
| The watched folder shall never file the same file twice. | `server/src/watch/ingest.ts::ingestFile`, by the file's checksum on the pending row |
| The watched folder shall delete a file only after its document is completed, and only if its size and mtime are unchanged. | `server/src/watch/watcher.ts` (`remove`) |
| The system shall match duplicates only within one user's documents. | `server/src/documents/duplicates.ts` |
| The system shall let `/mcp` read only folders shared by the key's owner, and their subfolders. | `server/src/mcp/access.ts::loadMcpAccess`, read afresh on every tool call. Tests: `server/src/__tests__/mcp/endpoint.test.ts` |
| The system shall never merge documents without a person asking. | `server/src/merge/merge.ts::mergeDocuments` is reached only from the `mergeDocuments` mutation |
| An API key shall never mint another API key. | `server/src/api-keys/resolvers.ts` (`createApiKey` takes a GraphQL session through `requireAuth`, and `/mcp` has no GraphQL context) |
| The system shall send the vision model's stored API key only to the base URL it was stored with. | `server/src/vision/resolvers.ts` (`visionModels`, through agent-core's `resolveApiKey`) |
| While no admin exists, the first account created shall become the admin. | `server/src/auth/admin.ts::claimFirstAdmin` |

## Glossary

### Documents

#### Document

A file you filed: its original, and what Engrafo read from it. Owner:
`db/src/models/documents.ts::documents`.

#### Original

The file exactly as it was uploaded. It is never replaced. Owner: `documents.original_key`
in the files bucket.

#### Archive (archive PDF)

The searchable PDF/A that OCR makes from a scan, kept beside the original. Owner:
`documents.archive_key`, written by `server/src/pipeline/steps/ocr.ts`.

#### Text

What Engrafo read from a document, as plain text or Markdown. Owner: `documents.content_key`
in the text bucket and `documents.content_format`; written only by
`server/src/pipeline/content.ts::storeContent`.

#### Table

A table in a document's text: its column names, its rows, and the heading it sits under.
Engrafo reads it out of the text whenever it is asked for and never stores it, so it is
only as right as the text is. Only text stored as Markdown has any, and not a web page's or
an ebook's. Owner: `server/src/tables/find-tables.ts::findTables`, asked for by
`documentTables`.

#### Thumbnail

A small picture of a document's first page, image or ebook cover, shown in lists. Owner:
`documents.thumbnail_key`, drawn by `server/src/pipeline/steps/thumbnail.ts`.

#### Title

A document's name in its folder. Owner: `documents.title`.

#### Kind

Whether a document is a PDF, an image, text or an ebook, as search filters say. Owner:
`server/src/search/filters.ts::DocumentKind`, from `documents.mime_type`.

#### Duplicate

Another of your documents with exactly the same bytes. Engrafo warns about it and does not
refuse it. Owner: `server/src/documents/duplicates.ts`, by `documents.checksum_sha256`.

#### Trash

Where a deleted document waits, still stored, until you restore it, delete it forever, or
it has been there for the retention period. Owner: `documents.deleted_at`,
`server/src/trash/`.

### Filing

#### Folder

A named place for documents and other folders, nested as deep as you like. Owner:
`db/src/models/folders.ts::folders`.

#### Top level

Where a document or folder with no folder sits. Owner: a null `folder_id` or `parent_id`;
`db/src/models/top-level.ts::TOP_LEVEL` stands in for it in unique indexes.

#### Path

A folder's or document's place in the tree, such as `Taxes/2026/receipt`. Owner:
`server/src/mcp/access.ts::normalizePath` for MCP; `app/src/lib/folder-tree.ts` for the
app.

#### Watched folder

A directory on the server whose files are filed into one account and then removed.
Owner: `server/src/watch/`; `WATCH_DIR`, `WATCH_OWNER`.

### Reading

#### Pipeline

The steps that read an uploaded document, in order. Owner:
`server/src/pipeline/runner.ts::createPipeline`, `server/src/pipeline/step-list.ts::STEPS`.

#### Step (processing step)

One stage of the pipeline for one document, with its status, error and progress. Owner:
`db/src/models/processing-steps.ts::processingSteps`; each step in
`server/src/pipeline/steps/`.

#### OCR

Recognising the text on a scanned page, which also makes the archive PDF. Owner:
`server/src/pipeline/steps/ocr.ts`, through `ocrmypdf`; `documents.ocr_requested`.

#### Vision model

An AI model the admin sets up that can read pages instead of OCR, suggest a title, and
check suggested merges. Owner: `db/src/models/vision-settings.ts`,
`server/src/vision/settings.ts::loadVisionConfig`, `server/src/pipeline/steps/vision.ts`;
`documents.vision_requested`.

#### Document date

The date printed on a document, not the day it was uploaded. Owner: `documents.document_date`,
read by `server/src/metadata/document-date.ts::findDocumentDate`.

#### Receipt

A document's vendor, total and currency. Owner: `documents.vendor`, `total`, `currency`,
read by `server/src/metadata/receipt.ts::extractReceipt`.

#### Source (extracted, set by you)

Whether a field was read from the text or set by you. A field you set is never read again
until you reset it. Owner: `db/src/models/documents.ts::fieldSource`;
`document_date_source`, `receipt_source`.

### Finding

#### Search

Finding your documents by meaning and by their exact words at once. Owner:
`server/src/search/search.ts::searchDocuments`.

#### Passage

A piece of a document's text, searched on its own; a result shows the passage that
matched. Owner: `db/src/models/document-chunks.ts::documentChunks` (the code says chunk),
cut by `server/src/search/chunk.ts`.

#### Filter

What narrows a search or a list: a folder, a kind, a range of document dates, receipts
only. Owner: `server/src/search/filters.ts::filterConditions`.

#### Saved search

A search and its filters kept under a name. Owner:
`db/src/models/saved-searches.ts::savedSearches`.

### Merging

#### Merge

Joining documents' pages into one new PDF, in the order you choose. The originals go to
the trash if you ask. Owner: `server/src/merge/merge.ts::mergeDocuments`.

#### Suggested merge (merge suggestion)

A set of documents Engrafo thinks are one scan filed as several, with how sure it is and
why. Owner: `db/src/models/merge-suggestions.ts::mergeSuggestions`,
`server/src/merge-suggestions/`.

#### Confidence (band)

How sure a suggested merge is, as a percentage and as High, Medium or Low. Owner:
`server/src/merge-suggestions/verdicts.ts::combineScores`.

### Access

#### Account

A person's own archive, signed in by magic link or an OIDC provider. Owner:
`db/src/models/users.ts::users`.

#### Admin

The first account, which sets up sign-in and the vision model. Owner: `users.is_admin`,
`server/src/auth/admin.ts`.

#### Magic link

A sign-in link that proves you can read mail at an address; Engrafo writes it to its log.
Owner: `server/src/auth/better-auth.ts::createAuth`.

#### OIDC provider (sign-in provider)

An identity service you sign in through, set in the environment or paired from Settings.
Owner: `db/src/models/sso-providers.ts`, `server/src/sso/`.

#### Shared folder

A folder, and everything in it, that an MCP client may read. Owner: `folders.mcp_enabled`,
`server/src/mcp/access.ts::loadMcpAccess`.

#### API key

A key an MCP client uses to read your shared folders. Owner: better-auth's `apikeys`
table, `server/src/api-keys/resolvers.ts`.

#### Export (backup)

The whole archive as one tar file of originals, archive PDFs, text and metadata, which
Import reads back. Owner: `server/src/backup/`.

#### Import upload

An export on its way into the files bucket, sent by the browser in parts. It is not there to
import until its last part has arrived and it is completed; cancelled or failed, its parts are
dropped. Owner: the bucket itself, which holds the parts (Engrafo keeps no row or memory of
one), through `server/src/backup/resolvers.ts` and `server/src/backup/parts.ts::planParts`.

### Internals

#### Pending upload

A document row whose bytes have not yet arrived. Owner:
`db/src/models/documents.ts::documentStatus`, `pending_upload`.

#### Files bucket, text bucket

The two buckets: originals, archives and thumbnails in one, text in the other. Owner:
`server/src/storage/s3.ts::createS3Storage` (`StorageSet { files, text }`); `S3_BUCKET`,
`S3_TEXT_BUCKET`.

#### Catch-up

At boot, putting finished documents back through the steps added since they finished.
Owner: `server/src/pipeline/runner.ts::createPipeline`, `catchUp()`.

#### Link and verdict

A link is the rules' score for one page following another in a suggestion; a verdict is
the model's answer about the same step. Owner: `merge_suggestions.links` and
`ai_verdicts`, combined by `server/src/merge-suggestions/verdicts.ts::combineScores`.

#### Row scope

The condition ANDed into every generated read so it returns only the caller's rows.
Owner: `server/src/graphql/tenancy.ts::scope`.

## Explain test

A person signs in to their account and uploads a file: Engrafo writes a pending upload,
the browser puts the original in the files bucket, and completing it starts the pipeline.
Its steps check the bytes, read the text (with OCR or the vision model for a scan, which
also makes the archive), read the document date and receipt unless the person has set
them, cut the text into passages and draw a thumbnail. The document is filed in a folder
under a title unique there, found by search and filters, warned about if it is a
duplicate, and put in the trash when deleted. When a scan arrives as several documents,
the merge suggester proposes a suggested merge with a confidence, which the person may
merge or dismiss. A shared folder is readable by an MCP client with the person's API key,
and an export holds the whole archive.
