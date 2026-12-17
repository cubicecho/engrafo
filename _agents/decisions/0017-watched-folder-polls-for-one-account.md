---
status: accepted
date: 2026-10-23
decision-makers: the owner
---

# The watched folder polls, and files into one account per instance

## Context and Problem Statement

A scanner or a share drops files into a directory on the server, and Engrafo files them.
Something has to notice the files, and something has to say whose archive they belong to.

## Considered Options

| Option | Why not |
|---|---|
| Poll the directory (`WATCH_POLL_SECONDS`), for the one account `WATCH_OWNER` names | Chosen |
| `fs.watch` | Sees nothing an SMB client or a bind mount writes |
| A folder per user | A scanner's share has no idea who is standing at the scanner |

## Decision Outcome

Chosen option: "poll, for one account", because polling sees every file however it was
written, and the instance, not the file, is what knows whose archive it is.
`server/src/watch/watcher.ts` polls and takes a file only once its size and mtime have held
for `WATCH_STABLE_SECONDS`; the owner is looked up by email on every pass.

### Consequences

* Good, because a share mounted over SMB or a bind mount works.
* Good, because `WATCH_OWNER` can be set before the first sign-in.
* Bad, because a file waits up to a poll and the stable time before it is filed.
* Bad, because two people sharing an instance cannot each have a watched folder.
