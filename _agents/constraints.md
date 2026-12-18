# Constraints

What every change to Engrafo must stay inside. This file lives at
`_agents/constraints.md`. Why the project exists is in [vision.md](vision.md); how its
code is written, in [conventions.md](conventions.md). Change a target only with the
owner's agreement. A target chosen among alternatives links its decision record instead
of repeating the reasoning.

## Fixed

Limits imposed from outside, which the project can't choose.

| Constraint | Imposed by | Checked by |
|---|---|---|
| Node 26 or later for `app/`, `server/` and `db/`. `server/` and `db/` have no build step and rely on Node stripping types with no flag. `site/` is not a workspace and builds on Node 22 | Node's type stripping; the image | `package.json` (`engines`). `Dockerfile` (`node:26-slim` in every stage). `.github/workflows/ci.yml` and `.github/workflows/release.yml` (`node-version: 26`) |
| Postgres with the pgvector extension | Search stores passage embeddings as vectors ([0009](decisions/0009-local-hybrid-search.md)) | `db/drizzle/20261020174808_document_search/migration.sql` runs `CREATE EXTENSION IF NOT EXISTS vector`, so a Postgres without pgvector fails the migration at boot. Every compose file runs `pgvector/pgvector:pg17` |
| Any S3-compatible bucket, reached by the server and by the browser | Self-hosters bring their own storage (RustFS, MinIO, AWS S3, B2, R2) | `server/src/storage/providers.ts` holds the presets. `server/src/storage/s3.ts` keeps checksums `WHEN_REQUIRED` and sends Content-MD5 on DeleteObjects ([traps](traps.md#services-other-than-rustfs-refuse-the-sdks-defaults)). Tests: `server/src/__tests__/storage/s3.test.ts`, `server/src/__tests__/core/config.test.ts`. The bucket's CORS is set in each compose file, and nothing checks it ([traps](traps.md#the-bucket-answers-no-cors-unless-told-to)) |
| Plain HTTP on a LAN address, which is not a secure context | Self-hosted instances on a NAS, without TLS | `app/src/lib/id.ts::clientId` stands in for `crypto.randomUUID`. Not checked: nothing stops a new use of a secure-context API ([traps](traps.md#browser-crypto-and-clipboard-are-undefined-on-a-lan-address)) |
| One container serving the app, the API, `/mcp` and the pipeline, with no queue or worker | The quickstart compose file; the in-process pipeline ([0002](decisions/0002-in-process-pipeline.md)) | `Dockerfile`, `docker-compose.quickstart.yml` |
| `ocrmypdf` (with Tesseract, Ghostscript, Python, Pillow, pikepdf and img2pdf) and `poppler-utils` in the image | OCR, PDF text, thumbnails and merging shell out to them ([0005](decisions/0005-ocr-with-paperless-flags.md)) | `Dockerfile`: both the `test` and `runtime` stages install them, and the `test` stage runs the suite with them ([traps](traps.md#the-ocr-test-passes-by-skipping-itself)) |
| The embedding model runs on the CPU, baked into the image, with no outside service | Local search that works offline ([0009](decisions/0009-local-hybrid-search.md)) | `Dockerfile` (the model is copied in and `MODELS_DIR` set). Tests: `server/src/__tests__/search/model.test.ts`, which runs only where the model is present |
| The published image is linux/amd64 only | `.github/workflows/release.yml` builds on `ubuntu-latest` with no `platforms:`, so only the runner's architecture is pushed. The `Dockerfile` itself keeps the ONNX build for whatever `process.arch` it runs on | `.github/workflows/release.yml` |

## Targets

Measurable qualities the project commits to. A target nothing checks is listed as
`not checked`.

| Quality | Target | Checked by | Why |
|---|---|---|---|
| Compatibility | MCP clients of the 2025 era and of 2026-07-28 both work on the one `/mcp` URL | `server/src/__tests__/mcp/endpoint.test.ts` (the tool cases run for both eras) | Agents already pointed at an instance keep working |
| Upgrades | A self-hoster's archive survives an upgrade: schema changes are migrations run at boot, and a new pipeline step reaches finished documents through `catchUp()` | Migrations run at boot from `db/drizzle/`. Tests: `server/src/__tests__/pipeline/runner.test.ts` | The project is in use ([vision.md's Stage](vision.md#stage)) |
| Quickstart | `docker-compose.quickstart.yml` keeps working pasted from its raw URL: no `build:` key, `:latest` from Docker Hub | not checked | Self-hosters paste it into Portainer and TrueNAS ([0008](decisions/0008-docker-hub-primary-registry.md)) |
