---
status: accepted
date: 2026-10-23
decision-makers: the owner
---

# Browsing pages by offset

## Context and Problem Statement

With filters and no search, the documents page lists the caller's documents newest by
`documentDate` first (`nulls last`), then by `createdAt`, a page at a time.

## Considered Options

| Option | Why not |
|---|---|
| Offset paging, asking for one row more than `first` to answer `hasMore` | Chosen |
| A cursor | A cursor over a nullable date is case-by-case work that a personal archive's size does not pay for |

## Decision Outcome

Chosen option: "offset", because a personal archive is small enough that an offset costs
nothing noticeable. `server/src/search/browse.ts::browseDocuments` pages this way, and
answers `hasMore` without a count.

### Consequences

* Good, because the query stays one plain read under `filterConditions`.
* Bad, because a document filed while someone pages shifts the list, so a row can show twice.
