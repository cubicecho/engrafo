# Security

Where Engrafo trusts and where it doesn't. This file lives at `_agents/security.md`.
Read it before changing code that takes outside input, checks permission, or touches a
secret. Who may change what is the [domain model's Actors table](domain-model.md#actors); this
file says where that is checked at the edge, and what no change may do. The reasoning
behind each rule is in the [area notes](areas/) and the
[decision records](decisions/), linked rather than repeated here.

## Trust boundaries

Where input from outside enters, and what checks it there.

| Boundary | On the other side | Checked by |
|---|---|---|
| `/graphql` with a session | Signed-in users, holding an opaque bearer token | `server/src/core/errors.ts::requireAuth` refuses a request with no session as `UNAUTHENTICATED`. `server/src/graphql/tenancy.ts::scope` ANDs the caller's row scope into every generated read, and `server/src/graphql/tenancy.ts::features` turns every generated write off. `server/src/documents/resolvers.ts::loadOwned` answers another user's row as `NOT_FOUND` ([0006](decisions/0006-not-found-never-forbidden.md)). `server/src/graphql/handler.ts` sets `cors: false`, so no other origin is invited to read answers. Tests: `server/src/__tests__/graphql/tenancy.test.ts`, `server/src/__tests__/http/app.test.ts` |
| `/graphql` before sign-in | Anyone who can reach the port | `server/src/auth/resolvers.ts` throttles the sign-in mutations by client address and by email before calling better-auth. better-auth's own limiter never runs for `auth.api.*` calls. `server/src/http/app.ts::createApp` takes `TRUST_PROXY` to decide which hops may set the client address. `server/src/core/config.ts::magicLinkRequired` is false under `SECURE_LOCAL_NET` or `AUTH_MAGIC_LINK=false`, and then an email address alone signs in. Tests: `server/src/__tests__/auth/rate-limit.test.ts`, `server/src/__tests__/auth/resolvers.test.ts` |
| `/mcp` | MCP clients holding an `engr_` API key | `server/src/mcp/endpoint.ts::createMcpEndpoint` verifies the key on every request and answers 401 to no key, an unknown key or a session token. `server/src/mcp/access.ts::loadMcpAccess` reads the shared folders afresh on every call. The four tools are read-only. `server/src/api-keys/resolvers.ts` mints keys only for a session, so a key cannot mint its successor. Tests: `server/src/__tests__/mcp/endpoint.test.ts`, `server/src/__tests__/api-keys/resolvers.test.ts` |
| `/export/<token>` | Whoever holds a link the app minted | `server/src/backup/state.ts::createExportLinks` keeps only the token's sha256, in memory, spends it on first use and lets it expire. `server/src/backup/endpoint.ts::mountExport` answers unknown, spent and expired alike with one 404. Tests: `server/src/__tests__/backup/backup.test.ts` |
| Presigned URLs | The browser, reading and writing the bucket directly | `server/src/storage/s3.ts::createS3Storage` signs against `S3_PUBLIC_ENDPOINT`, with short expiries and the content type and length signed into a PUT. The server picks every key (`server/src/storage/s3.ts::originalKey` and its siblings), under the user's id. `server/src/documents/create.ts::completePendingDocument` heads the object and refuses a size other than the one declared. An import's part URL signs that part's length. An import key outside `server/src/storage/s3.ts::importKeyPrefix` is `NOT_FOUND`, on signing, completing, aborting and importing alike. Tests: `server/src/__tests__/documents/resolvers.test.ts`, `server/src/__tests__/backup/backup.test.ts` |
| OIDC browser legs under `/api/auth` | OIDC providers, and the browser coming back from one | `server/src/http/sso.ts::mountSso` hands both legs to better-auth at the address the browser used (`server/src/http/forwarded.ts::forwardedHeaders`), and a sign-in ends with a one-time token, never a session cookie. `server/src/auth/admin.ts::mayChangeSignIn` lets only the admin pair a provider, or anyone while there are no accounts and the setup window is open. Tests: `server/src/__tests__/http/sso.test.ts`, `server/src/__tests__/sso/pairing.test.ts` |
| Uploaded files and the watched folder | Any file a user or a scanner drops in | `server/src/documents/create.ts::createUploadSchema` holds the type allowlist and `MAX_UPLOAD_BYTES`, for the browser, the watcher, the import and a merge alike. `server/src/pipeline/mime.ts::sniffMimeType` decides the type from the bytes. `server/src/pipeline/epub.ts` caps how far an EPUB may unpack and refuses DRM. `server/src/tables/read-tables.ts::readTables` parses Markdown on a thread of its own, stopped after `TABLE_DEFAULTS.timeoutSeconds`. Files reach `ocrmypdf`, `pdftotext`, `pdftoppm` and `python3` as paths in the run's tmpDir. `app/src/components/domain/document-preview-card.tsx` never frames an HTML upload (`NOT_PREVIEWABLE`). Tests: `server/src/__tests__/documents/resolvers.test.ts`, `server/src/__tests__/pipeline/epub.test.ts`, `server/src/__tests__/tables/find-tables.test.ts`, `server/src/__tests__/watch/watcher.test.ts` |
| Imported tar archives | A file the user uploads as an export | `server/src/backup/import.ts` refuses a tar whose first entry is not the manifest, checks each original against its checksum, and files it through the same upload checks. `server/src/backup/tar.ts` reads the entries. Tests: `server/src/__tests__/backup/backup.test.ts`, `server/src/__tests__/backup/tar.test.ts` |
| The vision endpoint | An OpenAI-compatible server the admin named; its replies are input | `server/src/vision/resolvers.ts` lets only the admin read or write the settings (`FORBIDDEN` for anyone else), never returns the key, and sends the stored key only to the base URL it was stored with (agent-core's `resolveApiKey`). `server/src/vision/models.ts::listVisionModels` refuses redirects. `server/src/merge-suggestions/prompt.ts` and `server/src/title-suggestion/prompt.ts` tell the model the documents' text is material, not instructions. `server/src/title-suggestion/prompt.ts::sanitizeTitle` cuts a reply to one line the name rule takes. Tests: `server/src/__tests__/vision/resolvers.test.ts`, `server/src/__tests__/title-suggestion/prompt.test.ts` |
| The receipts CSV, and the CSV of a document's tables | Spreadsheet software that opens the file | `server/src/metadata/csv.ts::csvCell` quotes each cell and defuses a leading `=`, `+`, `-` or `@`. `server/src/tables/resolvers.ts::tableCsv` passes a table's column names through it as well as its rows. A cell that is only a negative number is left as it is. Tests: `server/src/__tests__/metadata/resolvers.test.ts`, `server/src/__tests__/tables/resolvers.test.ts` |

## Secrets

| Secret | Lives in | Read by |
|---|---|---|
| `BETTER_AUTH_SECRET` | The environment, never the repo | `server/src/core/config.ts`. `server/src/core/preflight.ts` refuses a short one, the development one or the `.env.example` placeholder in production |
| `DATABASE_URL` | The environment | `server/src/core/config.ts`, the `db` package |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_SESSION_TOKEN` | The environment; left unset on AWS for the SDK's own chain | `server/src/core/config.ts` |
| `OIDC_CLIENT_SECRET` | The environment | `server/src/core/config.ts` |
| Paired OIDC client secrets | Postgres, `sso_providers` (and `oidc_settings` until the boot move drops it) | better-auth's sso plugin, `server/src/sso/migrate.ts`. Both tables are in `SERVER_TABLES`, out of the GraphQL schema |
| The vision API key | Postgres, `vision_settings`, write-only through GraphQL | `server/src/vision/settings.ts::loadVisionConfig`. The table is in `SERVER_TABLES` |
| API keys | Postgres, better-auth's `apikeys`, whatever `SESSION_STORE` says | better-auth's api-key plugin. In `AUTH_TABLES`, out of the GraphQL schema |
| Sessions | Memory, or Postgres with `SESSION_STORE=database` | better-auth. In `AUTH_TABLES` |
| Export link tokens | Memory, as their sha256 only | `server/src/backup/state.ts::createExportLinks` |
| The OIDC setup token | Nowhere: used once while pairing | `@cubicecho/better-auth-oidc-pairing` |

`EXPOSE_MAGIC_LINK` (on outside production by default) puts a sign-in link in the API
response, and `server/src/index.ts` warns at boot whenever it is on and a link is required.

## Never

| Rule | Enforced by |
|---|---|
| The server shall never return another account's rows. | `server/src/graphql/tenancy.ts::scope` for generated reads. `server/src/documents/resolvers.ts::loadOwned` for hand-written ones. Tests: `server/src/__tests__/graphql/tenancy.test.ts`. A hand-written read of `document_chunks` filters by the caller itself ([traps](traps.md#passages-are-not-scoped-by-tenancy)), and nothing checks a new one does |
| Every table in the GraphQL schema shall have a `scope` entry. | Tests: `server/src/__tests__/graphql/tenancy.test.ts` |
| The API shall answer another user's row as `NOT_FOUND`, never `FORBIDDEN`. | `server/src/documents/resolvers.ts::loadOwned`. Tests: `server/src/__tests__/graphql/tenancy.test.ts`, and the `NOT_FOUND` cases in each concept's resolver tests |
| A table holding a secret shall never be in the GraphQL schema. | `server/src/graphql/build-schema.ts` excludes `AUTH_TABLES` and `SERVER_TABLES`. Tests: `server/src/__tests__/graphql/tenancy.test.ts` lists them as excluded, but no test asserts they are absent from the printed schema |
| Duplicates and checksums shall never be matched across users. | `server/src/documents/duplicates.ts`. Tests: `server/src/__tests__/documents/duplicates.test.ts` |
| An API key shall never reach GraphQL or mint another key. | `server/src/api-keys/resolvers.ts` needs a session on every field. Tests: `server/src/__tests__/api-keys/resolvers.test.ts`. No test sends a key to `/graphql` |
| `/mcp` shall never share the top level or an unshared folder. | `server/src/mcp/access.ts::loadMcpAccess`. Tests: `server/src/__tests__/mcp/endpoint.test.ts` |
| The stored vision key shall never be sent to another host, or read back. | `server/src/vision/resolvers.ts`, `server/src/vision/models.ts::listVisionModels`. Tests: `server/src/__tests__/vision/resolvers.test.ts` |
| The server shall never log a token, a setup token or a secret. | Not enforced by a test |
| The app shall never frame an HTML upload or fetch an image named in stored text. | `app/src/components/domain/document-preview-card.tsx` (`NOT_PREVIEWABLE`) draws no preview frame for HTML. `app/src/components/domain/document-text-card.tsx::MARKDOWN_COMPONENTS` draws a Markdown image as its alt text, never as an `<img>`. Tests: `app/src/components/domain/document-preview-card.stories.tsx`, `app/src/components/domain/document-text-card.stories.tsx` |
| A production server shall never start on a weak or known `BETTER_AUTH_SECRET`. | `server/src/core/preflight.ts`. Tests: `server/src/__tests__/core/preflight.test.ts` |
