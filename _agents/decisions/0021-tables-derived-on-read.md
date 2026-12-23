---
status: accepted
date: 2026-12-23
decision-makers: the owner
---

# Tables derived on read, and no KiCad

## Context and Problem Statement

A document can hold something with a structure of its own: a table in a statement, a
circuit in a schematic. Which of these should Engrafo turn into an open, reusable form,
and where should that form live?

## Considered Options

| Option | Why not |
|---|---|
| Read tables out of the stored Markdown when asked, and offer each as CSV | Chosen |
| A pipeline step that stores tables in Postgres | It needs a migration, a row scope, a place in the backup and a catch-up run over every archive, for data already in the text |
| Turn a picture of a circuit into KiCad or SPICE | Published work targets SPICE netlists rather than KiCad, and reports that models still get the connections wrong. A wrong netlist looks as right as a correct one |

## Decision Outcome

Chosen option: "read tables when asked", because the text already holds them.
`server/src/tables/find-tables.ts::findTables` finds them and
`server/src/tables/resolvers.ts` answers `documentTables`. Engrafo stays a document archive
with search.

### Consequences

* Good, because documents filed before this have their tables with no reprocessing.
* Good, because a document read again never shows a stale table.
* Bad, because every look parses the text again, which is bounded by `TABLE_DEFAULTS`.
* Bad, because tables cannot be queried across documents.
* Bad, because only Markdown text has them: a table in a plain OCR text, a web page or an
  ebook is not found.

## More Information

The circuit findings were read from summaries of
[AMSbench](https://arxiv.org/abs/2505.24138),
[OmniSch](https://arxiv.org/html/2604.00270) and
[SINA](https://arxiv.org/abs/2601.22114), not from the full papers.
