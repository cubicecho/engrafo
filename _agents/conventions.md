# Conventions

How Engrafo does things where the shared standards don't decide, or where it decides
differently. This file lives at `_agents/conventions.md`. `AGENTS.md` links to it, which
makes these the project's written rules: they override the `coding-standards`
preferences for this project.

## Exceptions to the shared standards

| Rule | This project instead | Why |
|---|---|---|
| P21 (folders by concept) | `app/src/components/` is split by role: `ui/` (vendored primitives), the cubeui shells beside it, `layouts/` and `domain/` | It is the cubeui registry's layout, so `shadcn add` writes where the files are |
| P37 (vendored code in `vendor/`) | Vendored cubeui and shadcn files are committed where `shadcn add` writes them, with Biome turned off for them, not in a `vendor/` folder ([the map's list](map.md#generated-and-vendored)) | `shadcn add` updates them in place, so moving them would cut them off from the registry |
| P16 (a `consts` module) | The server's unit conversions and `HttpStatus` live in `server/src/core/wire.ts`; the app's are in `app/src/consts.ts` | The module was named for what it holds before the rule; one module still holds all the server's |
| P39 (comments describe, never argue) | Comments explain why, as `AGENTS.md` asks: "Comments explain *why*. The code already says what." | Much of the code's shape is a deliberate answer to a trap or a service's quirk, and the comment is what stops the next change undoing it |
| `cubicecho_typescript` (relative imports carry `.ts`) | Only in `server/` and `db/`. `app/` omits the extension | `app/` is bundled by Vite; `server/` and `db/` are loaded by Node, which strips types and needs the real file name |
| `cubicecho-backend` (images on GHCR) | Docker Hub is the primary registry, GHCR a copy | [0008](decisions/0008-docker-hub-primary-registry.md) |

## Dependencies

| Job | Use | Avoid | Why |
|---|---|---|---|
| Input validation | `zod`, through `server/src/core/validation.ts::parseOrThrow` | `yup`, `joi`, hand-written checks | One library; a zod failure becomes `BAD_USER_INPUT` |
| Database | `drizzle-orm` with `postgres` (postgres-js); migrations by `drizzle-kit` | `pg`, another ORM | One schema drives the migrations and the GraphQL schema |
| GraphQL server | `graphql-yoga` on Express, the schema from `@vantreeseba/drizzle-graphql` | Apollo Server, hand-written CRUD | [0001](decisions/0001-graphql-schema-generated-from-drizzle.md) |
| GraphQL client | Apollo Client 4, types from graphql-codegen | urql, hand-written fetches | |
| Auth | `better-auth` and its plugins (magic link, `@better-auth/api-key`, `@better-auth/sso`, `@cubicecho/better-auth-oidc-pairing`) | `jose` in app code, hand-rolled tokens | [0007](decisions/0007-better-auth-through-graphql.md). `jose` is a dev dependency for tests only |
| Object storage | `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` and, for a file streamed from disk, `@aws-sdk/lib-storage` | `minio`, provider SDKs | Any S3-compatible service is a preset (`server/src/storage/providers.ts`) |
| Model calls | `@cubicecho/agent-core` (`server/src/vision/ask.ts`) | Calling `openai` directly | It owns endpoint probing, key handling and retries without a refused parameter |
| HTTP plumbing | `@cubicecho/server-kit/http` (so far only `createStaticHandler`, which serves the built client) | A handler of Engrafo's own | Code two cubicecho servers need lives in the kit; its handler answers 500 for a file it cannot read and 404 for a missing hashed bundle |
| MCP | `@cubicecho/mcp-host` | The MCP SDK's server directly | It serves both protocol eras on one URL |
| File type sniffing | `file-type`, through `server/src/pipeline/mime.ts::sniffMimeType` | Trusting the extension or the browser's type | |
| Zip and gzip | `fflate` | `jszip`, `node:zlib` streams for zips | In-process EPUB reading and `.tar.gz` imports |
| HTML parsing | `htmlparser2` (with `domhandler`) | `jsdom`, `cheerio` in the server | Lenient with malformed EPUB XHTML |
| Markdown parsing on the server | `mdast-util-from-markdown` with the GFM table extensions, through `server/src/tables/read-tables.ts::readTables` | A pattern for tables; calling the parser on the server's own thread | Escaped pipes and code; [traps](traps.md#the-markdown-parser-can-hang-on-a-small-file) |
| Text encoding | `chardet`, through `server/src/pipeline/decode.ts::decodeText` | Guessing by hand | |
| Embeddings | `@huggingface/transformers` (ONNX, CPU) | A hosted embedding API | [0009](decisions/0009-local-hybrid-search.md) |
| PDF and images | `ocrmypdf`, `pdftotext`, `pdftoppm`, Pillow, pikepdf and img2pdf, as processes | A new npm PDF or image library | They are already in the image; [0005](decisions/0005-ocr-with-paperless-flags.md) |
| Forms | TanStack Form, through `useAppForm` | `react-hook-form`, uncontrolled forms | |
| UI | cubeui from the shadcn registry, Tailwind v4, `lucide-react` icons through `app/src/components/domain/app-icons.tsx` | Other component kits | |
| Server tests | Vitest with PGlite as an in-memory Postgres | Mocked databases, `vi.mock` of project modules | Dependencies are injected (storage, pipeline, events) |
| Frontend tests | Storybook stories with `play`, run by `@storybook/addon-vitest` in Chromium | A separate browser-driver suite | |
| Lint and format | Biome | ESLint, Prettier | |

## House rules

- Missing lookups and failures: a thrown `GraphQLError` with `extensions.code` from
  `server/src/core/errors.ts`; tests compare against `ErrorCode`, never a string. A row the
  caller doesn't own is `NOT_FOUND` ([0006](decisions/0006-not-found-never-forbidden.md)).
- Input is validated with zod in the resolver, before anything is read.
- Tunables live in `<CONCEPT>_DEFAULTS` objects with the unit in each field name:
  `server/src/core/defaults.ts`, `db/src/defaults.ts`, `app/src/defaults.ts`;
  `server/src/core/config.ts` reads the environment and falls back to them. Only
  `server/src/core/config.ts`, `server/src/core/preflight.ts` and the `db` package read
  `process.env`.
- Statuses are named: `DocumentStatus` and `StepStatus` in `db/src/models/`, the generated
  enums in the app.
- Every log line starts with its `[subsystem]` tag: `[server]`, `[db]`, `[storage]`,
  `[auth]`, `[sso]`, `[trash]`, `[pipeline]`, `[ocr]`, `[vision]`, `[watch]`, `[backup]`, `[mcp]`, `[thumbnail]`,
  `[merge-suggestions]`, `[preflight]`, `[static]`. No emoji.
- The app is built by `server/src/http/app.ts::createApp` and booted by
  `server/src/index.ts`, the only file that opens a port, a connection or a signal handler.
- A story lives next to its component and has a `play` function; there are none under
  `app/src/components/ui/`.
- cubeui components take nodes in `…Slot` props and words in `title`, `description`,
  `label` and `content`. Colours in app code are cubeui token names; "muted" is an opacity.
- Commits are Conventional Commits, with no `Co-Authored-By` trailers.
