# Traps

Things in Engrafo that have already caught someone. This file lives at
`_agents/traps.md`. Read the entries for the area you are about to change. When the code
is fixed so a trap can no longer happen, remove its entry.

## Storage

### Services other than RustFS refuse the SDK's defaults

- **Symptom:** B2 or an older MinIO refuses uploads or deletes with a checksum error, or a
  missing object reads as `Unknown` instead of a 404.
- **Cause:** the AWS SDK sends a CRC32 checksum by default, which they refuse, and a
  presigned PUT would carry an empty body's. Some services' bodiless 404 reaches the SDK
  with no error name.
- **Avoid it by:** keeping checksums `WHEN_REQUIRED`; sending Content-MD5 on DeleteObjects
  (`deleteObjectsCommand`); reading a HEAD's status from `$metadata.httpStatusCode`
  (`httpStatus`). Each was learnt on a real service.
- **Where:** `server/src/storage/s3.ts`, `server/src/storage/s3.ts::httpStatus`

## OCR and the image

### The OCR test passes by skipping itself

- **Symptom:** OCR is broken in the image, but `npm test` on a dev host is green.
- **Cause:** `server/src/__tests__/pipeline/ocr.test.ts` skips without ocrmypdf and
  ImageMagick, which a dev host usually lacks.
- **Avoid it by:** running the suite in the Dockerfile's `test` stage
  (`docker build --target test -t engrafo-test . && docker run --rm engrafo-test`), as CI
  does. That stage caught `tesseract-ocr-osd` missing: `--rotate-pages` and `--deskew` load
  it, it is packaged apart from the languages, and without it every OCR run fails with
  "Tesseract couldn't load any languages". Any new `apt` dependency goes in both the `test`
  and `runtime` stages.
- **Where:** `Dockerfile`, `server/src/__tests__/pipeline/ocr.test.ts`

## Server code

### Passages are not scoped by tenancy

- **Symptom:** a new read of passages returns other users' text.
- **Cause:** `document_chunks` is out of the GraphQL schema (`SEARCH_TABLES`), so
  `server/src/graphql/tenancy.ts` never scopes it.
- **Avoid it by:** filtering every read of `document_chunks` by the caller's `user_id`, and
  going through the `documents` subquery so `notTrashed()` applies.
- **Where:** `db/src/models/document-chunks.ts::SEARCH_TABLES`,
  `server/src/search/search.ts`

### A streamed reply that stops early reads as a whole one

- **Symptom:** a document's text ends mid-sentence after a read with the vision model, and
  the step says it succeeded.
- **Cause:** agent-core streams a side task. When the server or a proxy closes the stream
  cleanly partway, `askReply` returns what arrived with `finishReason` undefined, and throws
  nothing.
- **Avoid it by:** treating an undefined `finishReason` as unfinished, as well as
  `FinishReason.Length`, wherever the reply is stored.
- **Where:** `server/src/pipeline/steps/vision.ts`, `server/src/vision/ask.ts::askTextQuestion`

### The Markdown parser can hang on a small file

- **Symptom:** every request stalls while one document's page is open.
- **Cause:** `mdast-util-from-markdown` cannot be interrupted, and its time is not in
  proportion to the text: tens of KiB of unclosed `*` and `_` keep it busy for ten seconds
  or more. A size cap does not prevent it.
- **Avoid it by:** parsing Markdown only through `readTables`, which runs it on a thread and
  stops it after `TABLE_DEFAULTS.timeoutSeconds`.
- **Where:** `server/src/tables/read-tables.ts`, `server/src/tables/worker.ts`

### A word search that misses the index

- **Symptom:** word searches get slow as the archive grows.
- **Cause:** the word index is an expression index on `to_tsvector('simple', content)`,
  because drizzle-graphql has no type for a `tsvector` column. A query written any other
  way does not use it.
- **Avoid it by:** using exactly `to_tsvector('simple', content)` in the query.
- **Where:** `db/src/models/document-chunks.ts`, `server/src/search/search.ts`

### Preflight has to be the first import

- **Symptom:** the server reads a missing or wrong environment before preflight can refuse
  it, and fails somewhere unrelated.
- **Cause:** `@cubicecho/engrafo-db` reads the environment when it is imported.
- **Avoid it by:** keeping `import './core/preflight.ts';` first in `server/src/index.ts`,
  separated by a blank line so Biome's import sorting leaves it there.
- **Where:** `server/src/index.ts`, `server/src/core/preflight.ts`

### `--preserve-symlinks` breaks the db package

- **Symptom:** Node refuses to load `@cubicecho/engrafo-db`, complaining about stripping
  types.
- **Cause:** the flag resolves the workspace package to its path inside `node_modules`, and
  Node refuses to strip types from anything there.
- **Avoid it by:** never adding `--preserve-symlinks`.
- **Where:** `server/package.json`, `db/package.json`

### A test's auth instance deletes the real OIDC row

- **Symptom:** after a test or a script builds an auth instance, the environment's OIDC
  provider is gone.
- **Cause:** passing `pinned: null` deletes the `oidc` row; leaving `pinned` out leaves it
  alone.
- **Avoid it by:** passing `pinned` only from `server/src/index.ts`. In tests, every instance
  on one database agrees on it (`createTestAuth(db, { pinned })`).
- **Where:** `server/src/auth/better-auth.ts::createAuth`,
  `server/src/__tests__/helpers.ts::createTestAuth`

### A field resolver on a generated type sees only the selected columns

- **Symptom:** a field added to `Document` reads `undefined` for the parent's id or
  checksum, depending on what the query happened to select.
- **Cause:** drizzle-graphql reads only the columns a selection names, so the parent row
  holds nothing the query did not ask for. A field would also be one query per row in a list.
- **Avoid it by:** answering with a root query over a list of ids instead, as
  `documentDuplicates(ids)` does.
- **Where:** `server/src/documents/duplicates.ts`

### A plain row's relation fields are empty

- **Symptom:** `folder` (or another relation) is null on a `Document` returned by a
  hand-written resolver, though the document has one.
- **Cause:** only drizzle-graphql's generated reads load relation fields. Duplicates, the
  trash and suggested merges return plain rows.
- **Avoid it by:** naming a folder in the app by `folderId` and the archive's folder paths,
  never by a relation field on those rows.
- **Where:** `server/src/documents/duplicates.ts`, `server/src/trash/resolvers.ts`,
  `server/src/merge-suggestions/resolvers.ts`

### A unique index lets two names through at the top level

- **Symptom:** two folders, or two documents, with the same name at the top level.
- **Cause:** a unique index treats every NULL as distinct, and the top level is a null
  `parent_id` or `folder_id`.
- **Avoid it by:** indexing `coalesce(parent, TOP_LEVEL)`, as both name indexes do.
- **Where:** `db/src/models/top-level.ts::TOP_LEVEL`, `db/src/models/folders.ts`,
  `db/src/models/documents.ts`

### Yoga's headers are not `Headers`

- **Symptom:** code that builds a URL from the request's headers takes the wrong branch, or
  finds no forwarded host, under Yoga only.
- **Cause:** Yoga's headers are not the global `Headers` class.
- **Avoid it by:** reading them through `forwardedHeaders(ctx.origin, …)`, and never
  checking `instanceof Headers`.
- **Where:** `server/src/http/forwarded.ts`

### better-auth limits the wrong calls

- **Symptom:** sign-in can be hammered without limit, while an agent's API key stops
  working after a handful of calls a day.
- **Cause:** better-auth's own rate limiter never runs for `auth.api.*` calls, which is how
  the sign-in mutations reach it. The api-key plugin's default limit is ten a day.
- **Avoid it by:** calling `throttle` first in every sign-in mutation, and minting keys with
  `rateLimitEnabled: false`.
- **Where:** `server/src/auth/resolvers.ts::throttle`, `server/src/auth/rate-limit.ts`,
  `server/src/api-keys/resolvers.ts`

## Tooling

### Comments in `biome.json`

- **Symptom:** Biome reports a confusing "nested root configuration" error.
- **Cause:** `biome.json` is parsed as strict JSON here.
- **Avoid it by:** writing no comments in it.
- **Where:** `biome.json`

### `npm run check` fails in a fresh checkout

- **Symptom:** `npm run check` stops at codegen with "DATABASE_URL is required", before
  Biome or tsc run.
- **Cause:** codegen prints the schema by importing the server, and `@cubicecho/engrafo-db`
  reads `DATABASE_URL` when it is imported. A new worktree has no `.env`.
- **Avoid it by:** copying `.env.example` to `.env`, or setting any `DATABASE_URL` for the
  run: codegen never connects.
- **Where:** `db/src/index.ts`, `server/src/graphql/write-schema.ts`

### A Biome override turns the linter back on for vendored files

- **Symptom:** `npx biome ci .` reports errors in `app/src/components/ui/` and the other
  vendored files after a new override is added.
- **Cause:** overrides apply in order, and one that sets linter rules for a path also
  enables the linter there, undoing the vendored files' `"linter": { "enabled": false }`
  when it comes after it.
- **Avoid it by:** putting a new override that covers vendored paths before the vendored
  files' override, as the `noJsRestrictedProperties` one for `app/` is.
- **Where:** `biome.json`

### PGlite times out beside the browser tests

- **Symptom:** a database `beforeEach` times out, or a Storybook run dies with "browser
  connection was closed".
- **Cause:** PGlite builds a Postgres per test file and loses when run alongside Chromium;
  parallel browser sessions drop their websocket partway through.
- **Avoid it by:** keeping `node` and `dom` at `groupOrder: 0` and `storybook` at
  `groupOrder: 1`, and `fileParallelism: false` on the storybook project.
- **Where:** `vitest.config.ts`, `app/vitest.config.ts`

### Stories crash the browser on a host with no fonts

- **Symptom:** a Storybook run dies with "browser connection was closed" on any story with a
  text field, every time, even when it runs alone. In a screenshot no text is drawn.
- **Cause:** the host has no fonts installed, so Chromium has none to draw with. Its headless
  shell brings none.
- **Avoid it by:** installing a font (`fonts-dejavu-core`), or pointing `FONTCONFIG_FILE` at a
  config that names a folder holding one.
- **Where:** `app/vitest.config.ts`

### An install writes a private registry into the lockfile

- **Symptom:** `npm ci` fails in CI or the Docker build, fetching a package from a host
  that only resolves on the owner's network.
- **Cause:** where npm's `registry` is a local mirror, `npm install <package>` writes the
  mirror's address as that package's `resolved` URL.
- **Avoid it by:** reading the `package-lock.json` diff after an install, and pointing any
  `resolved` back at `https://registry.npmjs.org/` (the `integrity` is the same).
- **Where:** `package-lock.json`

## App

### A server failure is not a 5xx to the app

- **Symptom:** a call that should be tried again after a server failure is given up on at
  once, with "Unexpected error.".
- **Cause:** Yoga answers a resolver's unexpected error with HTTP 200 and a GraphQL error
  whose code is `INTERNAL_SERVER_ERROR`. Apollo Client throws that as `CombinedGraphQLErrors`,
  the same class as a refusal, and never as `ServerError`.
- **Avoid it by:** reading `extensions.code` to tell a failure from a refusal, not only the
  error's class or the HTTP status.
- **Where:** `app/src/lib/upload-parts.ts`, `server/src/graphql/handler.ts`

### Windows uploads a CSV as an Excel file

- **Symptom:** a `.csv` upload is refused or stored as the wrong type on Windows only.
- **Cause:** Windows calls a `.csv` `application/vnd.ms-excel` when Excel is installed.
- **Avoid it by:** renaming that type for a `.csv` only (`uploadMimeType`), since it is a
  real `.xls`'s type too.
- **Where:** `app/src/lib/upload.ts`

### A full-width page runs to the edge

- **Symptom:** a page's content touches the sidebar and the window's edge.
- **Cause:** cubeui's chassis puts `px-4` on the body only with the `page` and `prose`
  columns; `PageLayout width="full"` pads nothing.
- **Avoid it by:** passing `FULL_WIDTH_BODY` in `contentClassName` on every full-width page.
- **Where:** `app/src/lib/page.ts::FULL_WIDTH_BODY`

### A form submits twice from a dialog footer

- **Symptom:** a dialog's Save runs its mutation twice.
- **Cause:** a `form.SubmitButton` outside its `<form>` submits by itself.
- **Avoid it by:** giving it no `onClick` that calls `handleSubmit()` too.
- **Where:** `app/src/components/app-form.tsx`

### The page header stops sticking

- **Symptom:** a page's body grows instead of scrolling, and its header scrolls away.
- **Cause:** `PageLayout` scrolls its own body, which needs an ancestor with a real height.
  A flex item's floor is its content.
- **Avoid it by:** `h-svh` on the shell and `min-h-0` on every flex ancestor between the
  shell and the page.
- **Where:** `app/src/components/layouts/app-layout.tsx`

### A white flash for dark-mode users

- **Symptom:** every load flashes white before turning dark.
- **Cause:** React mounts after the first paint, so a theme chosen in a component comes too
  late.
- **Avoid it by:** leaving the theme to the inline script in `app/index.html`, which is
  cubeui's `THEME_PRE_PAINT_SCRIPT` pasted in, and pasting it again if
  `app/src/components/ui/theme-picker.tsx` changes its storage keys.
- **Where:** `app/index.html`
