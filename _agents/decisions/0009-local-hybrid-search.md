---
status: accepted
date: 2026-10-20
decision-makers: the owner
---

# Search is hybrid and local: a CPU embedding model and Postgres full-text, fused by RRF

## Context and Problem Statement

People search an archive both by meaning ("the boiler warranty") and by exact words (an
invoice number). Engrafo runs on a self-hoster's machine, often with no GPU, and should not
send documents to an outside service to be searchable.

## Considered Options

| Option | Why not |
|---|---|
| granite-embedding-small (ONNX, CPU) in pgvector, Postgres full-text, merged by reciprocal rank fusion | Chosen |
| Full-text only | Misses a search by meaning |
| A hosted embedding API | Sends every document off the machine |
| A separate search engine (Meilisearch, Elasticsearch) | Another service to run |

## Decision Outcome

Chosen option: "local hybrid search", because both kinds of search matter and both fit in the
Postgres Engrafo already has. The `index` step cuts text into passages and embeds each with
the title in front. `server/src/search/search.ts::searchDocuments` runs three reads (nearest
passages by cosine, passages by words, titles by words) for the caller only, fuses them with
k = 60, and a passage found only by meaning must clear a cosine of 0.8. The numbers are
mcp-ragdown's, measured on its benchmark.

### Consequences

* Good, because search works offline and on any CPU.
* Bad, because the image carries the model (about 50 MB) and the database needs the
  pgvector image.
* Bad, because the vector read is an exact scan, since a vector index filtered by user can
  drop rows.
* Revisit if archives grow large enough for the exact scan to be slow.
