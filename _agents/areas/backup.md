# Export and import

The whole-archive export and its import: `server/src/backup/`.

## The whole-archive export is a link, and it is a tar, streamed

The export is too big for `downloadBlob`, so `createExportLink` mints a token (32 random
bytes, kept in memory only as its sha256, for `BACKUP_DEFAULTS.exportLinkTtlMinutes`) and
the app hands the browser `/export/<token>`, which `server/src/backup/endpoint.ts` mounts before the
static handler. The token is the credential, spent on first use; unknown, spent and
expired are one 404. Tar rather than zip because fflate's streaming `Zip` has no ZIP64 (an
archive past 4 GiB would come out corrupt) and a zip's directory is at its end, so the
import could not read one in a single pass; `server/src/backup/tar.ts` writes ustar with pax for long
or non-ASCII names and reads the same back. `metadata.json` comes first
(`server/src/backup/manifest.ts`, `format` + `version`), then each document's original, archive PDF
and text, each `head`ed for its size and streamed from the bucket into the response, so
memory is one object's chunks. Paths are the tree (`originals/Taxes/2026/<title><ext>`),
with Windows-unsafe characters swapped in the path only. An object missing from the bucket
is left out and logged; a stream that breaks mid-way destroys the response, so a broken
export fails as a download instead of saving short. Only the caller's rows are read, and
`pending_upload` rows are left out.

## An import's archive is uploaded in parts

`server/src/backup/parts.ts::planParts` cuts it into equal parts (R2 refuses unequal ones) of
`BACKUP_DEFAULTS.importPartBytes`, larger only where S3's 10,000 would not be enough. The app
(`app/src/lib/upload-parts.ts::uploadParts`) sends three at a time and asks `signImportPart`
for each URL right before the part goes: a URL works for 15 minutes and an upload may take
hours, and a retry needs a new one. A part is tried again after a network error, a stall, a 5xx
from the bucket or an `INTERNAL_SERVER_ERROR` from the server, never after a refusal. So are
`completeImportUpload`, which takes the parts' ETags, and `importArchive`. A try whose answer
was lost may have worked, so both can be repeated: completing answers true when the bucket no
longer knows the upload but the archive is at its key, and starting answers the caller's latest
run when it is for that key. The app gives each of these calls a time limit
(`PART_UPLOAD_DEFAULTS` in `app/src/defaults.ts`). `abortImportUpload` drops an upload that
failed or was cancelled, and one already gone is a success, since the services disagree on a
second abort. The server keeps no record of an upload, so a restart
loses none; it recomputes a part's length from the size it is sent, and `importArchive` checks
the stored size against the limit. A closed tab leaves the parts to the bucket's own cleanup
rule (README, "Object storage").

## The import goes through the bucket, and files each document like an upload

`createImportUpload(sizeBytes)` starts a multipart upload to `imports/<userId>/<uuid>.tar`
(capped by `MAX_IMPORT_BYTES`, default 50 GiB), described above; `importArchive(key)`
refuses a key outside the caller's prefix as NOT_FOUND, starts a background run and
returns at once; the app polls `latestImport`. A run is in memory (`server/src/backup/state.ts`), one
at a time per user (one for another key is `CONFLICT`, since two would race the checksum check), and
the uploaded object is deleted when it ends. A run cut off by a restart is finished by
importing the same archive again: it is idempotent by checksum. `server/src/backup/import.ts::importArchive` reads the tar in one pass (gunzipping a `.tar.gz`): `metadata.json`
must be first, folders are made with the watcher's `ensureFolders` (found ignoring case,
made under `lockNames`), and each original is checked against the manifest's checksum,
skipped when that checksum is already filed in the caller's archive (read once before the
run, so two copies inside one export both come in), sniffed with `sniffMimeType`, checked
with `createUploadSchema` and filed with `insertPendingDocument` +
`completePendingDocument`, so a clash is numbered and the pipeline runs as for any upload.
Before completing, the row gets `createdAt` and whatever the manifest marks `user` (the
date, the receipt through `receiptSchema`), which the metadata step then leaves alone;
extracted fields are read again. The archive PDFs and text in the tar are not imported:
the pipeline makes them. `mcpEnabled` is recorded, never restored. Notes are not in the
manifest because there is no notes column yet; add them to both halves when there is.
