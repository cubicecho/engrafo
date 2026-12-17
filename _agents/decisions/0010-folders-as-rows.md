---
status: accepted
date: 2026-10-22
decision-makers: the owner
---

# Folders are rows, and a name is unique in its folder

## Context and Problem Statement

Documents need filing, and an MCP client asks for a document by its path. Paperless files by
tags; Engrafo's non-goals rule tags out and keep folders as the one way to organise.

## Considered Options

| Option | Why not |
|---|---|
| A `folders` table nested by `parent_id`, and a title unique among everything in its folder, ignoring case | Chosen |
| Path strings on each document | A folder could not be empty, and a rename would touch every document under it |
| Tags | A non-goal ([vision](../vision.md)) |

## Decision Outcome

Chosen option: "folders as rows", because a rename or a move is one row, and a unique name
makes a path name exactly one thing. The rule follows mcp-ragdown's. The two unique indexes
hold it within each table; `server/src/folders/names.ts::assertNameFree` checks across them
under `lockNames`. A rename or move onto a taken name is CONFLICT; an upload is numbered
(`scan (2)`) instead.

### Consequences

* Good, because a document has one path, which MCP and the export both use.
* Bad, because every write that adds or changes a name must take the per-user lock.
* Bad, because a title may not contain `/`.
