---
status: accepted
date: 2026-09-15
decision-makers: the owner
---

# Extracted text is stored in its own bucket, not in Postgres

## Context and Problem Statement

A document's text can run to megabytes, no query reads it, and a list of a thousand
documents should not drag it along. The MVP plan put it in a `content` column.

## Considered Options

| Option | Why not |
|---|---|
| A second bucket (`S3_TEXT_BUCKET`), with only the key and size in Postgres | Chosen |
| A `content` column on `documents` | Every row read carries it, and backups of the database grow with every scan |
| The same bucket as the files | Text and originals have different lifetimes and readers; one bucket mixes them |

## Decision Outcome

Chosen option: "a text bucket", because Postgres should hold metadata and nothing bulky.
`server/src/pipeline/content.ts::storeContent` is the only writer; `documents` keeps
`content_key`, `content_bytes` and `content_format`. The browser reads the text over a
presigned URL. Search's passages are the one copy in Postgres, and they are an index
([0009](0009-local-hybrid-search.md)).

### Consequences

* Good, because lists and backups of the database stay small.
* Bad, because a backup needs the database and both buckets, and a self-hoster has two
  buckets to create.
* Revisit if a query ever needs the whole text.
