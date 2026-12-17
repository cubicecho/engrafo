---
status: accepted
date: 2026-11-18
decision-makers: the owner
---

# Suggested merges are stored by a background job, and nothing merges without a person

## Context and Problem Statement

A scanner often files one document as several. Engrafo can notice and suggest merging them.
The sidebar badge and the document page need an answer that is quick to read and the same
between reads, and the model's check cannot run on every read. The job looks across a user's
documents, not at one.

## Considered Options

| Option | Why not |
|---|---|
| A `merge_suggestions` table written by a debounced job per user, merged only by a person | Chosen |
| Computed on read | Too slow for a badge, and the model cannot be asked on every read |
| A pipeline step | A new step sends every finished document back through `catchUp()`, and a step sees one document |
| Merge automatically when sure | A wrong merge of someone's papers is worse than a missed one |

## Decision Outcome

Chosen option: "stored by a job, suggest only", because the badge reads a count and the
suggestion is stable between reads. `server/src/merge-suggestions/suggester.ts::createMergeSuggester`
rescores a user `quietSeconds` after their last document settles. Time, filename sequence and
page markers carry the weight, and embedding similarity is weak, because the case is "B
continues A", not "A and B are about the same thing". When the admin has a model set up, it
checks the steps the rules are unsure of, and its verdict moves the score; it never decides
alone. A dismissed set is never proposed again.

### Consequences

* Good, because the badge and the document alert are cheap and stable.
* Good, because a model being down never hides a suggestion.
* Bad, because a stored row can go stale between runs, so every read checks its members are
  still live.
* Revisit the weights against the dismissals, which are logged with their scores.
