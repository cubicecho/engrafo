---
status: accepted
date: 2026-10-23
decision-makers: the owner
---

# The whole-archive export is a streamed tar behind a one-time link

## Context and Problem Statement

An export of a whole archive can be many gigabytes, too big to build in memory or to hand the
browser as a blob. A session is a bearer token, so a plain link would arrive signed out. The
import has to read the file back in one pass.

## Considered Options

| Option | Why not |
|---|---|
| A ustar (with pax) stream at `/export/<token>`, the token minted per export and spent on first use | Chosen |
| A zip | fflate's streaming zip has no ZIP64, and a zip's directory is at its end, so the import could not read it in one pass |
| Built in memory and saved by the app | Too big |

## Decision Outcome

Chosen option: "a streamed tar", because it starts with `metadata.json` and streams each
object from the bucket into the response, one object's chunks in memory at a time. The token
is 32 random bytes, kept only as its sha256, for a short time (`server/src/backup/state.ts`).
An import goes through the bucket and files each document with the same two calls as an upload,
skipping any checksum already filed.

### Consequences

* Good, because an export of any size uses little memory, and an import can be repeated.
* Bad, because a broken stream ends the download, and the person has to start again.
