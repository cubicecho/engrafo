# Map

Where things are in Engrafo. This file lives at `_agents/map.md` and describes the code
as it is on this branch. What the concepts are is in [domain-model.md](domain-model.md);
why it is shaped this way, in [decisions/](decisions/). Every path in it is written from
the repo root, folders with a trailing slash.

## Running pieces

One container serves the app, the API and the pipeline. The browser talks to it and,
for the bytes, to the bucket directly.

```mermaid
flowchart LR
  browser[Browser] -->|GraphQL, /export| server[Engrafo server]
  browser -->|presigned PUT and GET| bucket[(Files and text buckets)]
  agent[MCP client] -->|/mcp, API key| server
  server -->|SQL| pg[(Postgres + pgvector)]
  server -->|S3| bucket
  server -->|OpenAI-compatible HTTP| vision[Vision model]
  server <-->|OIDC| idp[OIDC provider]
  share[Watched folder] -->|polled| server
  server -->|ocrmypdf, pdftotext, pdftoppm, python3| tools[System tools in the image]
```

## Packages

npm workspaces, ESM throughout. `server/` and `db/` have no build step: Node strips the
types as it loads each file.

| Package | Is | Depends on |
|---|---|---|
| `app/` (`@cubicecho/engrafo-app`) | The web client: a Vite SPA built to `app/dist/`, served by the server | Nothing of this repo's at runtime; its GraphQL types are generated from the server's SDL |
| `server/` (`@cubicecho/engrafo-server`) | The GraphQL API, the pipeline, `/mcp`, `/export` and the background jobs | `db/`, `@cubicecho/agent-core`, `@cubicecho/mcp-host`, `@cubicecho/better-auth-oidc-pairing` |
| `db/` (`@cubicecho/engrafo-db`) | The Drizzle schema, migrations and the connection | Nothing of this repo's |
| `site/` | The project site on GitHub Pages (Eleventy), not a workspace | Nothing of this repo's |

## Folders

### `server/src/`

| Folder | Holds |
|---|---|
| `server/src/core/` | What every folder reads and no one concept owns: boot guards (`preflight.ts`, imported first), env vars (`config.ts`), tunables (`defaults.ts`), unit conversions and `HttpStatus` (`wire.ts`), API errors and `requireAuth` (`errors.ts`), zod checks (`validation.ts`), a counting semaphore (`limiter.ts`), the GraphQL context (`context.ts`), and `.env` loading for codegen (`preload-env.ts`) |
| `server/src/http/` | The Express side: `createApp` (`app.ts`), `/healthz` (`health.ts`), shutdown (`shutdown.ts`), the OIDC browser legs (`sso.ts`), forwarded headers and the public origin (`forwarded.ts`, `origin.ts`). The SPA is served by `createStaticHandler` from `@cubicecho/server-kit/http` |
| `server/src/graphql/` | The served schema: the Yoga handler, `createSchema` (`build-schema.ts`), row scope and switched-off writes (`tenancy.ts`), and the SDL printer for codegen (`write-schema.ts`) |
| `server/src/auth/` | Who the caller is and how they sign in: better-auth, the admin and the setup window, the session store, the sign-in throttle, and the auth resolvers |
| `server/src/sso/` | OIDC providers over the pairing plugin |
| `server/src/api-keys/` | Listing, making and revoking the caller's API keys |
| `server/src/documents/` | How a document comes into being (`create.ts`), the document mutations CRUD cannot express, and duplicates |
| `server/src/folders/` | The name rule and its lock (`names.ts`), and folder writes |
| `server/src/storage/` | The S3 client pair (`s3.ts`), provider presets (`providers.ts`), and the boot-time bucket check (`check.ts`) |
| `server/src/pipeline/` | The runner, its events and step list, and what the steps share: text storage, MIME sniffing, PDF text, EPUB and HTML reading, image conversion, text decoding, thumbnails |
| `server/src/pipeline/steps/` | One file per step: inspect, text, ocr, pdf-text, ebook, vision, metadata, index, thumbnail |
| `server/src/metadata/` | The document date and receipt extractors, the receipts CSV, and the metadata edits |
| `server/src/search/` | Passages (`chunk.ts`), the embedder, indexing, filters, hybrid search, browse |
| `server/src/vision/` | The vision model: its settings row, listing an endpoint's models, a text-only question (`ask.ts`), and its resolvers |
| `server/src/tables/` | The tables in a document's Markdown text: the parser (`find-tables.ts`), the thread it runs on (`read-tables.ts`, `worker.ts`), and the `documentTables` query |
| `server/src/title-suggestion/` | Suggesting a title for a set of documents with the vision model |
| `server/src/merge/` | Merging documents into one PDF (pikepdf and img2pdf through `python3`) |
| `server/src/merge-suggestions/` | Suggested merges: the pure scorer, the model's check, the stored rows, the debounced job, and their resolvers |
| `server/src/trash/` | Trash, restore and purge, and the purge timer |
| `server/src/processing/` | The Processing page's counts and rows, read from the step rows |
| `server/src/watch/` | The watched folder: listing and ignore rules, filing one file, the poller |
| `server/src/mcp/` | `/mcp`: what a key may see (`access.ts`), the `engrafo_*` tools, and the endpoint |
| `server/src/backup/` | Export and import: the tar writer and reader, the manifest, export links and import runs, `/export` |
| `server/src/saved-searches/` | Saving, renaming and deleting saved searches |
| `server/src/__tests__/` | Server tests, in the same folders as `server/src/`; `helpers.ts` at its root |

### `app/src/`

| Folder | Holds |
|---|---|
| `app/src/routes/` | One file per page: login, verify, sso, documents (upload and search), document, processing, merge-suggestions, trash, settings |
| `app/src/components/layouts/` | The signed-in shell with the sidebar (`app-layout.tsx`) and the gate in front of it (`require-auth.tsx`) |
| `app/src/components/domain/` | Engrafo's own components: the archive tree and sidebar, saved searches, the upload panel, the document cards, the merge and suggestion UI, the settings sections, the dialogs |
| `app/src/components/` | cubeui shells (`page-layout.tsx`, `load-state.tsx`, …), vendored |
| `app/src/components/ui/` | cubeui and shadcn primitives, vendored |
| `app/src/consts.ts`, `app/src/defaults.ts` | Facts several modules share, and tunables |
| `app/src/lib/` | Client logic by concept: Apollo, auth, upload, archive and folder tree, search filters, saved searches, trash, merge and suggestions, thumbnails, receipts, routes, `clientId()` (`id.ts`) |
| `app/.storybook/` | Storybook config and the Apollo and mock-bucket setup stories run on |

### `db/`

| Folder | Holds |
|---|---|
| `db/src/models/` | One file per table group: users, documents, folders, processing steps, document chunks, saved searches, merge suggestions, vision settings, SSO providers, and better-auth's tables |
| `db/src/` | The schema index, `relations.ts` (what drizzle-graphql reads), defaults, `waitForDatabase`, `requiresSsl`, the connection |
| `db/drizzle/` | Generated migrations |

## Architecture invariants

| Invariant | Enforced by |
|---|---|
| The linter and formatter shall leave vendored cubeui files as published. | `biome.json` (an override turns both off for `app/src/components/ui/`, `app/src/components/*.tsx` and the vendored files in `app/src/lib/`) |
| The `db` package shall depend on no other package of this repo. | `db/package.json` (its dependencies) |
| Every table in the GraphQL schema shall have a row scope. | `server/src/__tests__/graphql/tenancy.test.ts` |
| Every compose file shall let any origin reach RustFS. | `server/src/__tests__/storage/compose-cors.test.ts` |
| App code shall not call `randomUUID`, `crypto.subtle` or `navigator.clipboard` directly. | `biome.json` (`nursery/noJsRestrictedProperties`, in an override for `app/`) |
| A hand-written read of `documents` shall leave trashed rows out, or say why not. | `server/src/__tests__/trash/reads.test.ts` (with `server/src/__tests__/source-reads.ts`) |

## Entry points

| Entry | Starts or exposes |
|---|---|
| `server/src/index.ts` | Boot: preflight, wait for Postgres, migrate, detect tools, listen, start the watcher, purger and suggester, stop on a signal |
| `server/src/http/app.ts::createApp` | The routes: `/graphql`, `/healthz`, the OIDC legs under `/api/auth/`, `/mcp`, `/export/<token>`, and the SPA |
| `app/src/main.tsx` | The web client: providers and the router |
| `docker-compose.quickstart.yml` | What self-hosters run: the published image with Postgres and RustFS |

## Outside systems

| System | Direction | Through |
|---|---|---|
| Postgres with pgvector | Read and write | `db/src/index.ts`, Drizzle |
| S3-compatible storage (RustFS by default, MinIO, AWS S3, B2, R2) | Read and write; the browser reads and writes through presigned URLs | `server/src/storage/s3.ts` |
| OCR and PDF tools (`ocrmypdf`, Tesseract, Ghostscript, `pdftotext`, `pdftoppm`, Pillow, pikepdf, img2pdf) | Run as processes | `server/src/pipeline/`, `server/src/merge/pdf.ts` |
| Embedding model (granite-embedding-small, ONNX, on the CPU) | Loaded in-process on first use | `server/src/search/embedder.ts` |
| Vision model (OpenAI-compatible) | Asked, when the admin set one up | `server/src/vision/`, through `@cubicecho/agent-core` |
| OIDC providers | Sign-in, client registration and deletion | `server/src/sso/`, `server/src/http/sso.ts` |
| MCP clients | Read from us | `server/src/mcp/` |
| The watched folder | Read, and files deleted once stored | `server/src/watch/` |

## Generated and vendored

Not edited by hand.

| Path | Made by | In git |
|---|---|---|
| `server/__generated__/` | `npm run codegen` | No |
| `app/src/__generated__/` | `npm run codegen` | No |
| `db/drizzle/` | `npm run db:generate` | Yes: migrations run at boot from the image. Marked `linguist-generated` in `.gitattributes` |
| `app/src/components/ui/`, the cubeui shells in `app/src/components/` and the vendored files in `app/src/lib/` | `npx shadcn add @cubeui/<item>` | Yes, kept as published |
| `app/dist/`, `app/storybook-static/` | `npm run build`, `npm run build-storybook` | No |

## Deployment

| Environment | Runs on | Released by |
|---|---|---|
| Self-hosted instances | `vantreeseba/engrafo` on Docker Hub, the primary registry every compose file and the README name; the same build is pushed to `ghcr.io/cubicecho/engrafo` as a copy nothing points at | `.github/workflows/release.yml`: semantic-release on `main`, then the image |
| `docker-compose.quickstart.yml` | Read from its raw URL on `main` and pasted into Portainer and TrueNAS. Its header comments are the install instructions; it pulls `:latest` and never has a `build:` key | A push to `main` |
| The project site | GitHub Pages, from `site/` | `.github/workflows/pages.yml`, on a push to `main` touching `site/` |
| CI | GitHub Actions: `check` (codegen, Biome, tsc, tests), and `image` (builds the image and runs the Dockerfile's `test` stage, with OCR installed) | `.github/workflows/ci.yml`, on every pull request and every push to `main` |
