# Storage

The two buckets, the two endpoints, and what keeps the S3 client working beyond RustFS:
`server/src/storage/`, `server/src/pipeline/content.ts`.

## Two buckets: files and text

`S3_BUCKET` holds what the user uploaded and what OCR produced; `S3_TEXT_BUCKET` (default
`<bucket>-text`) holds the extracted text. Postgres keeps `contentKey` and `contentBytes`
and nothing else — text runs to megabytes, no query here reads it, and a list of a
thousand documents should not drag it along. `createS3Storage` returns a `StorageSet {
files, text }` sharing one pair of clients; `server/src/pipeline/content.ts::storeContent` is
the only writer, and empty text stores no object at all. The detail page fetches the text
over a presigned `TEXT` URL, and `purgeTrash` deletes from both buckets.

## Two S3 endpoints, on purpose

The server reaches the bucket at `S3_ENDPOINT`; presigned URLs are signed against
`S3_PUBLIC_ENDPOINT` by a second client. A signature covers the host, so a URL cannot be
rewritten after signing — pointing the browser at the wrong one fails as a signature
mismatch, not a DNS error.

## Any S3-compatible service, and a provider is only a preset

`S3_PROVIDER` (`rustfs` by default, `minio`, `s3`, `b2`, `r2`, `generic`) picks a preset
in `server/src/storage/providers.ts` (path style, default region, whether `S3_ENDPOINT` is required),
and `S3_FORCE_PATH_STYLE` and `S3_REGION` still win over it; nothing else in the code is
keyed by provider. A B2 endpoint names its region (`regionFromB2Endpoint`,
s3-artifacts-mcp's). On `s3` the endpoint may be null (the SDK's regional address) and,
with neither key set, `credentials` is null so the SDK's own chain signs (an IAM role,
`AWS_PROFILE`); every other provider needs the key, and `S3_SESSION_TOKEN` rides with one.
`server/src/core/config.ts::s3ConfigProblem` is what preflight refuses with. Three rules keep
the client working beyond RustFS, and each was learnt on a real service: checksums only
`WHEN_REQUIRED` (B2 and older MinIO refuse the SDK's default CRC32, and a presigned PUT
would carry an empty body's); DeleteObjects, the one call that requires a checksum, sends
Content-MD5 instead of CRC32 (`deleteObjectsCommand`, a build-step middleware after the
SDK's checksum and before signing), a single key is a plain `DeleteObject`, and a key in
the response's `Errors` throws; and a HEAD's 404 is read from `$metadata.httpStatusCode`
(`httpStatus`), since some services' bodiless 404 reaches the SDK as `Unknown`. At boot,
once listening, `checkBuckets` heads both buckets and logs a `[storage]` line per failure
naming the variable; it never stops the server.

## The bucket has to answer CORS, and RustFS does not unless told to

Every compose file sets `RUSTFS_CORS_ALLOWED_ORIGINS: "*"`, and
`server/src/__tests__/storage/compose-cors.test.ts` fails on one that does not. An
upload in parts also needs `ETag` exposed, which RustFS and MinIO do on their own and AWS, R2
and B2 only when the rule says so; the app names the missing header
(`app/src/lib/upload-parts.ts::MissingEtagError`).

## A file is streamed, in parts when it is large

`Storage.putFile` reads the file as it sends it, through `@aws-sdk/lib-storage`'s `Upload`: one
PUT up to `STORAGE_DEFAULTS.filePartBytes`, parts past it, so what it holds in memory is
about `filePartBytes` × `filePartConcurrency`, plus the part being cut.
