# Documents and folders

How a document comes into being, how it is filed and named, duplicates, and the trash:
`server/src/documents/`, `server/src/folders/`, `server/src/trash/`.

## A document is created before its bytes exist

`createDocumentUpload` inserts a `pending_upload` row and returns a presigned PUT; the
browser uploads straight to the bucket; `completeDocumentUpload` is what turns it into a
real document. It re-heads the object and refuses if the size does not match what was
declared, because the row was written on the client's word and the object is the only
evidence. It is idempotent — a document already past `pending_upload` is returned
untouched, so a retried call does not queue a second run. Both halves live in
`server/src/documents/create.ts` (`insertPendingDocument`, `completePendingDocument`), and the
watched folder calls the same two with a server-side `putFile` between them, so there is
one way a document comes into being.

## Folders are rows, and a name is unique in its folder

`folders` nests by `parent_id` (null is the top level, where a document with no
`folder_id` sits too) rather than by path strings, so a folder can be empty and a rename
or move is one row. A document's title is its name in its folder: the tree draws `<folder
path>/<title>`, and an MCP client asks for that path. So nothing in one folder shares a
name with anything else there — folder or document, ignoring case — and a title has no
`/`. The two unique indexes hold it within each table (`coalesce(parent, TOP_LEVEL)`;
[traps](../traps.md#a-unique-index-lets-two-names-through-at-the-top-level)); the check across the two tables is
`server/src/folders/names.ts::assertNameFree`, and every write that adds or changes a name takes
`lockNames` (a per-user advisory lock) first, or two requests could both pass it. A rename
or move onto a taken name is `CONFLICT`, never an overwrite; an upload is numbered instead
(`scan (2)`), since the same filename twice is not a mistake. A folder upload sends each
file's directories as `folderPath` on `createDocumentUpload`, and `insertPendingDocument`
makes them under `folderId` with `ensureFolderPath` (found ignoring case, inside the same
lock and transaction as the row, so a refused name leaves no empty folder); the watcher
and the backup import make theirs with it too. The app drops OS junk and leaves out a
folder whose name breaks the rule (`planFolderUpload`), and sends at most
`UPLOAD_DEFAULTS.concurrency` files at once, so a big folder's signed URLs do not expire
while queued in the browser. `deleteFolder` puts everything under it in the trash (see the
trash rule below), under the same lock so an upload into it either goes with the rest or
finds the folder gone; `documents.folder_id` is `ON DELETE RESTRICT` so the database can
never drop a document whose objects are still in the bucket. The behaviour follows
mcp-ragdown's, which is where the folder name rule comes from.

## A duplicate is a warning, matched only within one user's documents

`documentDuplicates(ids)` in `server/src/documents/duplicates.ts` answers, for each of the caller's
documents asked about, the caller's others with the same `checksum_sha256` (served by
`idx_documents_user_checksum`). Never match across users: "someone has this file" is
itself a leak. It is a root query over a list of ids, not a field on `Document`
([traps](../traps.md#a-field-resolver-on-a-generated-type-sees-only-the-selected-columns)).
The `Document`s it returns are plain rows, so the app names a copy by `folderId` and the
archive's folder paths ([traps](../traps.md#a-plain-rows-relation-fields-are-empty)). The checksum is written
by `inspect`, after `completeDocumentUpload` has returned, so `checked` says whether the
answer means anything yet, and the upload panel asks about every finished file in one
query, polling until each is checked or its document failed. Nothing is refused and a
duplicate is processed like any other document: the same file in two folders is sometimes
meant, the upload already numbers a name clash, and a duplicate that skipped steps would
be a document with no text and no search, which deleting the other copy would not repair.

## Deleting is putting in the trash; only a purge removes objects

`deleteDocument` stamps `documents.deleted_at` and touches nothing else, so the row, its
objects in both buckets and its `document_chunks` stay, and `restoreDocument` is the
column back to null — searchable again at once, with no re-index. A trashed row is out of
every read but the trash's: the generated ones through the `documents` entry in
`server/src/graphql/tenancy.ts::scope` (ANDed with the user, built from the `table` argument because a
relation read hands an alias), and every hand-written one through `server/src/trash/trash.ts::notTrashed` — `loadOwned` (so every document mutation answers `NOT_FOUND` for one),
search's three reads (the passage reads always go through the `documents` subquery now),
browse, duplicates, the receipts export, the MCP door's `sharedDocuments`, the watched
folder's checksum dedupe (dropping a trashed file in again files a new copy), and the
runner's `execute`, `resume` and `catchUp`. A new read of `documents` needs it too, and
`server/src/__tests__/trash/reads.test.ts` fails on one that reaches neither `notTrashed()`
nor `documents.deletedAt`, unless its `ALLOWED` table says why. The test cannot see
a table read through `alias(documents, …)`, a relational `with: { documents: … }`, or a
table named only in SQL text. drizzle-graphql's own `softDelete` is not used: it generates
`restoreDocuments` whatever `features` says, and a restore here has to follow the name rule
and restart the pipeline. A trashed document holds no name:
`uq_documents_user_folder_title` is partial (`WHERE deleted_at IS NULL`) and `namesIn`
skips them, so a restore takes `lockNames` and numbers itself with `freeName` (`scan (2)`)
when the name was taken since. `deleteFolder` deletes the folder rows and moves everything
in them to the trash with `folder_id` null (rows already trashed lose their folder too,
since the foreign key is RESTRICT), so a document from a deleted folder restores at the
top level; recording the path it came from would mean a folder that exists only in the
trash. A `pending_upload` row is not a document and is still deleted at once, with its
object. The runner skips a trashed document, so `restoreDocument` re-emits one still
`uploaded` or `processing`. `purgeTrash` deletes objects then rows inside one transaction
holding the rows `FOR UPDATE`, so a restore racing it either wins or finds the row gone.
It is called by `purgeDocument`, `emptyTrash`, and `server/src/trash/purger.ts::createTrashPurger`,
which `server/src/index.ts` starts after listening — once at once, then every
`TRASH_DEFAULTS.purgeIntervalMinutes` — for documents trashed more than
`TRASH_RETENTION_DAYS` (`TRASH_DEFAULTS.retentionDays`, 30) ago, and `stopOnSignals` stops
beside the watcher. The app's Trash page lists `trash { documents }` (plain rows, like
duplicates: relation fields are not loaded, so the folder is named from the archive
query); the nav row's badge is `trash { count }`, refetched by name (`TRASH_QUERY_NAMES`)
after every delete, restore and purge rather than polled.
