---
status: accepted
date: 2026-09-15
decision-makers: the owner
---

# A row the caller does not own answers NOT_FOUND, never FORBIDDEN

## Context and Problem Statement

Each account sees only its own documents. When a caller asks for an id that exists but is
someone else's, the answer must not tell them it exists.

## Considered Options

| Option | Why not |
|---|---|
| NOT_FOUND for anything not the caller's, a non-UUID included | Chosen |
| FORBIDDEN for someone else's row, NOT_FOUND for a missing one | Confirms that the row exists |

## Decision Outcome

Chosen option: "NOT_FOUND", because "you may not touch this" leaks that the row exists.
`server/src/documents/resolvers.ts::loadOwned` and `loadOwnedDocuments` answer it, and every
hand-written read follows them. FORBIDDEN is kept for an instance-level setting the caller may
not change (pairing an OIDC provider, the vision settings), where there is no row to hide.

### Consequences

* Good, because ids reveal nothing across accounts.
* Bad, because a client cannot tell a typo from a permission problem.
