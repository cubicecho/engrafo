# Watched folder

How files dropped on a share are filed into one account: `server/src/watch/`.

## The watched folder files into one account, and deletes nothing it has not stored

`WATCH_DIR` turns it on; `WATCH_OWNER` names the account by email, and the folder is per
instance, not per user ([0017](../decisions/0017-watched-folder-polls-for-one-account.md)). The owner is looked up on every pass, so a missing `WATCH_OWNER` or an address
with no account is a `[watch]` line said once and no filing, never a crash, and setting it
before the first sign-in works. `server/src/watch/watcher.ts` polls (`WATCH_POLL_SECONDS`) instead of
`fs.watch` ([0017](../decisions/0017-watched-folder-polls-for-one-account.md)), and takes a file only
once its size and mtime have held for `WATCH_STABLE_SECONDS`. Subdirectories are folders,
found ignoring case or made under `lockNames`; a directory name that breaks the folder
name rule, or is a document's, leaves its files alone. A title clash is numbered, as an
upload is. `ingestFile` sniffs the type with `sniffMimeType` (the inspect step's own rule,
with `.txt`, `.md`, `.csv` or `.html` as the claim) and checks `createUploadSchema`, so
the allowlist and `MAX_UPLOAD_BYTES` are the browser's. A refusal (`Rejected`) is logged
once and remembered by size and mtime, so it is tried again only when the file changes or
the server restarts; anything else is retried on the next pass. **Never twice, never
lost:** the file's sha256 goes into `checksumSha256` with the pending row, before the
bytes are stored (the inspect step later writes the same value). A pending row with that
checksum is resumed instead of a second one inserted, and a filed document with it means
the file is already in — so a crash at any point is undone by the next pass, without a
marker file or a table. The file is unlinked only after `completePendingDocument` has
headed the object, and only if its size and mtime are what was read. `stop()` refuses new
files and waits for the one in hand, and runs before `pipeline.stop()` in `stopOnSignals`.
A file whose bytes are already in the owner's archive, uploaded from the browser included,
is removed without a copy being added: Paperless refuses duplicates too.
