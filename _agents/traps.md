# Traps

Things in Engrafo that have already caught someone. This file lives at
`_agents/traps.md`. Read the entries for the area you are about to change. When the code
is fixed so a trap can no longer happen, remove its entry.

## Storage

### The bucket answers no CORS unless told to

- **Symptom:** uploads fail in the browser, and the text tab stays empty, while every
  server-side call and every test passes.
- **Cause:** the page and the bucket are on different origins, so the presigned PUT and the
  text fetch are cross-origin. RustFS answers no CORS by default.
- **Avoid it by:** keeping `RUSTFS_CORS_ALLOWED_ORIGINS: "*"` in every compose file (the
  signed URL is the credential, and neither request carries cookies). Every other provider
  needs a CORS rule on the bucket itself; the README's "Object storage" section has one per
  provider. The same files empty `RUSTFS_OBS_LOG_DIRECTORY`, which puts RustFS's log on
  stdout.
- **Where:** `docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.quickstart.yml`
  · Tracked as: a test that the compose files set it (follow-up).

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

### A new read of `documents` shows trashed documents

- **Symptom:** a document the user deleted still appears in a list, a count or a search.
- **Cause:** only generated reads are filtered by the `documents` scope. A hand-written read
  sees trashed rows unless it says otherwise.
- **Avoid it by:** adding `notTrashed()` to every new query on `documents`, and to any query
  that reaches documents through a join or a subquery.
- **Where:** `server/src/trash/trash.ts::notTrashed` · Tracked as: a lint or test that
  every read of `documents` uses it (follow-up).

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

## Tooling

### Comments in `biome.json`

- **Symptom:** Biome reports a confusing "nested root configuration" error.
- **Cause:** `biome.json` is parsed as strict JSON here.
- **Avoid it by:** writing no comments in it.
- **Where:** `biome.json`

### PGlite times out beside the browser tests

- **Symptom:** a database `beforeEach` times out, or a Storybook run dies with "browser
  connection was closed".
- **Cause:** PGlite builds a Postgres per test file and loses when run alongside Chromium;
  parallel browser sessions drop their websocket partway through.
- **Avoid it by:** keeping `node` and `dom` at `groupOrder: 0` and `storybook` at
  `groupOrder: 1`, and `fileParallelism: false` on the storybook project.
- **Where:** `vitest.config.ts`, `app/vitest.config.ts`

### An install writes a private registry into the lockfile

- **Symptom:** `npm ci` fails in CI or the Docker build, fetching a package from a host
  that only resolves on the owner's network.
- **Cause:** where npm's `registry` is a local mirror, `npm install <package>` writes the
  mirror's address as that package's `resolved` URL.
- **Avoid it by:** reading the `package-lock.json` diff after an install, and pointing any
  `resolved` back at `https://registry.npmjs.org/` (the `integrity` is the same).
- **Where:** `package-lock.json`

## App

### Browser crypto and clipboard are undefined on a LAN address

- **Symptom:** `… is not a function` in a click handler on a self-hosted instance, never in
  dev.
- **Cause:** `http://nas.local:3004` is not a secure context (only HTTPS and `localhost`
  are), so `crypto.randomUUID`, `crypto.subtle`, `navigator.clipboard` and the rest are
  undefined. Vite serves dev on `localhost`, which is.
- **Avoid it by:** using `clientId()` instead of `crypto.randomUUID()`, and a feature check
  for anything else in that family.
- **Where:** `app/src/lib/id.ts::clientId` · Tracked as: a Biome rule banning them in
  `app/` (follow-up).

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
