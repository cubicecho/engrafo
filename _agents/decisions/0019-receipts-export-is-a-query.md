---
status: accepted
date: 2026-10-23
decision-makers: the owner
---

# The receipts export is a query the app saves

## Context and Problem Statement

A person exports their receipts as CSV for a range of dates. A download is usually a link,
but a session here is a bearer token the app holds, not a cookie.

## Considered Options

| Option | Why not |
|---|---|
| A GraphQL query, `receiptsCsv(from, to, folderId)`, whose text the app saves with `downloadBlob` | Chosen |
| A plain download route | A plain link would arrive signed out |

## Decision Outcome

Chosen option: "a query", because it carries the session like every other call. The
receipts are small enough to hold in the browser; the whole-archive export is not, and is a
one-time link instead ([0012](0012-export-as-streamed-tar.md)).

### Consequences

* Good, because no route needs its own auth.
* Bad, because the CSV is built in memory on both sides.
