---
status: accepted
date: 2026-09-15
decision-makers: the owner
---

# A document's row is written before its bytes, and the browser uploads to the bucket

## Context and Problem Statement

Scans and ebooks can be large, and a self-hosted server may be small. Streaming every upload
through the server doubles the traffic and holds memory. But the bucket only learns what the
browser sends, so the server needs a way to know the object arrived and is the size it was
told.

## Considered Options

| Option | Why not |
|---|---|
| Insert a `pending_upload` row, sign a PUT, and complete it once the object is headed | Chosen |
| Upload through the server (multipart to GraphQL or a route) | Doubles traffic and holds the file in the server |
| Let the client name the object key | The key would be the client's to choose, not the server's |

## Decision Outcome

Chosen option: "row first, presigned PUT", because the server chooses the key and the object
is the only evidence of what was uploaded. `server/src/documents/create.ts::insertPendingDocument`
writes the row; `server/src/documents/create.ts::completePendingDocument` re-heads the object,
refuses a size mismatch, and is idempotent. The watched folder, merges and imports call the
same two, so there is one way a document comes into being.

### Consequences

* Good, because the server never carries the bytes of a browser upload.
* Bad, because the bucket must answer CORS, and the presigned URL is signed against
  `S3_PUBLIC_ENDPOINT`, which has to be the address the browser uses.
* Bad, because an upload abandoned halfway leaves a `pending_upload` row.
* Revisit if uploads must pass through a proxy that cannot reach the bucket.
