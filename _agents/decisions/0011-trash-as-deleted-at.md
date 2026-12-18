---
status: accepted
date: 2026-10-23
decision-makers: the owner
---

# Deleting puts a document in the trash, as a column, not drizzle-graphql's soft delete

## Context and Problem Statement

A delete that removes the objects at once cannot be undone. drizzle-graphql has a
`softDelete` option, but it generates a restore mutation whatever `features` says, and a
restore here has to follow the folder name rule and restart the pipeline.

## Considered Options

| Option | Why not |
|---|---|
| `documents.deleted_at`, hand-written trash, restore and purge, and a purge timer | Chosen |
| drizzle-graphql's `softDelete` | Generates a restore that skips the name rule and the pipeline |
| Delete at once | Nothing to restore |

## Decision Outcome

Chosen option: "a `deleted_at` column", because the row, its objects and its passages stay,
so a restore is the column back to null with no re-index. Every read but the trash's leaves a
trashed row out (`server/src/trash/trash.ts::notTrashed`, and the `documents` scope in
`server/src/graphql/tenancy.ts`). A trashed document holds no name, so a restore numbers
itself if the name was taken since. Purges run after `TRASH_RETENTION_DAYS`.

### Consequences

* Good, because a delete can be undone for 30 days.
* Bad, because every new hand-written read of `documents` must use `notTrashed()`.
  `server/src/__tests__/trash/reads.test.ts` fails on one that does not.
