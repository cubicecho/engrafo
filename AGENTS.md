# AGENTS.md — Engrafo

## Project Overview

Engrafo is a minimal self-hostable document archive — a very small Paperless-ngx.
You upload a file, it lands in an S3-compatible bucket, a pipeline runs over it,
the text it extracts goes to a second bucket, and the metadata lives in Postgres.
One monorepo (npm workspaces) with three packages — `app/` (frontend), `server/`
(GraphQL API and the pipeline), `db/` (schema and connection) — and one container
serves all of it.

Search is hybrid and local: an embedding model on the CPU and Postgres full-text
search, over passages of each document's text. Documents are filed in nested
folders, drawn as a tree in the sidebar, and a folder the user shares is
readable by an MCP client at `/mcp`. There is no tagging, no correspondents, no mail
ingestion. Those are what Paperless is for.

## Project notes

- [Vision](_agents/vision.md): what this is for, and what it won't do.
- [Domain model](_agents/domain-model.md): concepts, actors, invariants, glossary.
- [Map](_agents/map.md): where things are, and where it runs.
- [Decisions](_agents/decisions/): why things are the way they are.
- [Conventions](_agents/conventions.md): where this project differs from the shared
  coding standards. These override them.
- [Traps](_agents/traps.md): read before changing storage, OCR and the Docker image,
  reads of `documents` or passages, boot, the test setup, or the app shell.
- [Ledger](_agents/coding-standards-todos.md): open findings from the standards pass.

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

## Project Structure

Packages, every source folder, entry points, outside systems, generated paths and
deployment are in [the map](_agents/map.md), including why `docker-compose.quickstart.yml`
is a published artifact and which registry is primary.

## Commands

```bash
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

## Code style

- Biome, single quotes, 2-space indent, 120 columns, trailing commas. `npm run check` applies the safe fixes; CI runs `npx biome ci .`, which writes nothing.
- No comments in `biome.json` ([traps](_agents/traps.md)).
- `server/` and `db/` have no build step: Node 26 strips the types as it loads
  each file, with no flag. So **relative imports there carry an explicit `.ts`
  extension**, and the same Node major runs in dev, CI and the image
  (`node:26-slim`). `app/` is
  bundled by Vite and omits it.
- Never add `--preserve-symlinks`, and keep `import './core/preflight.ts';` first in
  `server/src/index.ts` ([traps](_agents/traps.md)).
- Comments explain *why*. The code already says what.

## Generated output

`server/__generated__/`, `app/src/__generated__/` and `.env` are never committed.
Run `npm run codegen` after any schema change; CI regenerates from scratch.

## Git conventions

- Conventional Commits (`feat:`, `fix:`, `chore:`, …). semantic-release reads them.
- **Do not add `Co-Authored-By` trailers.**
- Never commit `.env`, generated code, or `node_modules`.
