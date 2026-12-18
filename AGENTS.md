# AGENTS.md — Engrafo

A minimal self-hostable document archive: one monorepo (npm workspaces) of `app/`,
`server/` and `db/`, served by one container. What it is for and what it won't do is in
[the vision](_agents/vision.md).

## Commands

```bash
npm ci                   # install all three workspaces
npm run dev              # server (3004) + Vite dev server (3000, proxies /graphql and the OIDC routes)
npm run db:up            # Postgres on ${DEV_BIND:-127.0.0.1}:5436, RustFS on 9000/9001
npm run db:generate      # new migration from a schema change
npm run db:migrate       # apply migrations
npm run codegen          # GraphQL types for both server and app
npm run check            # codegen + biome + tsc --noEmit, all three workspaces
npm test                 # Vitest — node, dom and storybook projects
npm run storybook        # Storybook on 6006
npm run build-storybook  # Static Storybook to app/storybook-static
docker build --target test -t engrafo-test . && docker run --rm engrafo-test   # the suite, with OCR installed
```

`npm run check` is the gate. Run it before saying a change is done.

## Tech Stack

| Layer    | Technology                                                    |
| -------- | ------------------------------------------------------------- |
| Frontend | React 19, Vite 7, react-router, Apollo Client 4               |
| UI       | Tailwind CSS v4, cubeui (shadcn registry), TanStack Form      |
| API      | graphql-yoga 5 on Express 5, GraphQL                          |
| Database | Drizzle ORM + PostgreSQL (`postgres-js`)                      |
| Storage  | `@aws-sdk/client-s3` against RustFS, MinIO, AWS S3, B2, R2 or any S3-compatible bucket (`S3_PROVIDER`) |
| OCR      | `ocrmypdf` (Tesseract + Ghostscript), shelled out to; optionally a vision model over `@cubicecho/agent-core` |
| Search   | pgvector + Postgres full-text, `@huggingface/transformers` running granite-embedding-small (ONNX, CPU) |
| Testing  | Vitest, PGlite as an in-memory Postgres fixture, Storybook + Playwright |
| Linting  | Biome (formatter + linter)                                    |
| Runtime  | Node.js 26, ESM (`"type": "module"` throughout)               |

## Layout

- `app/`: the web client, a Vite SPA the server serves.
- `server/`: the GraphQL API, the pipeline, `/mcp`, `/export` and the background jobs.
- `db/`: the Drizzle schema, migrations and the connection.
- `site/`: the project site on GitHub Pages, not a workspace.
- `_agents/`: the project notes below.

Every source folder, entry point, outside system, generated path and deployment is in
[the map](_agents/map.md).

## Boundaries

**Always**

- Run `npm run check` before saying a change is done, and `npm run codegen` after a schema change.
- Give every new table a `scope` entry in `server/src/graphql/tenancy.ts` ([API](_agents/areas/api.md)).
- Add `notTrashed()` to every new read of `documents` ([traps](_agents/traps.md#a-new-read-of-documents-shows-trashed-documents)).
- Filter every read of `document_chunks` by the caller's `user_id` ([traps](_agents/traps.md#passages-are-not-scoped-by-tenancy)).
- Add a new pipeline step at the end of `STEPS`, unless it produces text ([pipeline](_agents/areas/pipeline.md)).
- Put a new `apt` dependency in both Docker stages ([traps](_agents/traps.md#the-ocr-test-passes-by-skipping-itself)).
- Write relative imports in `server/` and `db/` with an explicit `.ts`.
- Update `_agents/domain-model.md` in the commit that changes a concept, a state or an actor's write.
- Write a story with a `play` function beside each component ([stories](_agents/areas/stories.md)).

**Ask first**

- A new dependency, or one that replaces a library in [the conventions' table](_agents/conventions.md#dependencies).
- A change to `_agents/vision.md`.
- A breaking change to the GraphQL schema, the MCP tools or a compose file's environment variables.

**Never**

- Answer `FORBIDDEN` for a row the caller does not own; it is `NOT_FOUND` ([0006](_agents/decisions/0006-not-found-never-forbidden.md)).
- Commit `.env`, generated code (`server/__generated__/`, `app/src/__generated__/`) or `node_modules`.
- Add `Co-Authored-By` trailers.
- Add `--preserve-symlinks`, or move `import './core/preflight.ts';` from first in `server/src/index.ts` ([traps](_agents/traps.md)).
- Write comments in `biome.json` ([traps](_agents/traps.md#comments-in-biomejson)).
- Edit `app/src/components/ui/` or the vendored cubeui shells; they come from the registry ([app](_agents/areas/app.md)).
- Use `crypto.randomUUID()` in `app/`; use `clientId()` ([traps](_agents/traps.md#browser-crypto-and-clipboard-are-undefined-on-a-lan-address)).
- Delete `tenancy.test.ts` to make it pass.

## Project notes

- [Vision](_agents/vision.md): what this is for, and what it won't do.
- [Domain model](_agents/domain-model.md): concepts, actors, invariants, glossary.
- [Map](_agents/map.md): where things are, and where it runs.
- [Constraints](_agents/constraints.md): limits and targets every change must keep.
- [Decisions](_agents/decisions/): why things are the way they are.
- [Conventions](_agents/conventions.md): where this project differs from the shared
  coding standards. These override them.
- [Traps](_agents/traps.md): read before changing storage, OCR and the Docker image,
  reads of `documents` or passages, boot, auth, the test setup, or the app shell.
- [Security](_agents/security.md): read before changing input handling, permissions or
  secrets.
- [Ledger](_agents/coding-standards-todos.md): open findings from the standards pass.

The rules for each area, read before changing it:

- [API and boot](_agents/areas/api.md): the generated schema, row scope, `createApp`, boot and shutdown.
- [Documents and folders](_agents/areas/documents-and-folders.md): uploads, the name rule, duplicates, the trash.
- [Storage](_agents/areas/storage.md): the two buckets, the two endpoints, S3 providers.
- [Pipeline](_agents/areas/pipeline.md): the runner, step rows, failures, thumbnails, the Processing page.
- [File types and OCR](_agents/areas/file-types.md): OCR, PDFs, EPUB, Markdown, CSV, HTML, images, encodings.
- [Metadata](_agents/areas/metadata.md): the document date, receipts and the receipts export.
- [Search](_agents/areas/search.md): passages, hybrid search, filters, browse, saved searches.
- [Vision model](_agents/areas/vision-model.md): its settings, the vision step, title suggestions.
- [Merging](_agents/areas/merge.md): merging documents and suggested merges.
- [Watched folder](_agents/areas/watched-folder.md): filing files dropped on a share.
- [Export and import](_agents/areas/backup.md): the streamed tar and reading it back.
- [MCP](_agents/areas/mcp.md): shared folders and API keys at `/mcp`.
- [Auth](_agents/areas/auth.md): sessions, magic links, OIDC providers, the admin.
- [App](_agents/areas/app.md): the shell, pages, polling, cubeui and the theme.
- [Stories](_agents/areas/stories.md): stories as the frontend tests.

## Code style

- Biome, single quotes, 2-space indent, 120 columns, trailing commas. `npm run check` applies the safe fixes; CI runs `npx biome ci .`, which writes nothing.
- `server/` and `db/` have no build step: Node 26 strips the types as it loads
  each file, with no flag. So **relative imports there carry an explicit `.ts`
  extension**, and the same Node major runs in dev, CI and the image
  (`node:26-slim`). `app/` is bundled by Vite and omits it.
- Comments explain *why*. The code already says what.

## Git conventions

- Conventional Commits (`feat:`, `fix:`, `chore:`, …). semantic-release reads them.
- **Do not add `Co-Authored-By` trailers.**
