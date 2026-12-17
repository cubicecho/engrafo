---
status: accepted
date: 2026-10-23
decision-makers: the owner
---

# The vision model is the admin's setting in the database, read per run

## Context and Problem Statement

A vision model can read pages better than OCR, but which endpoint, which model and which
settings work is found by trying. Environment variables would need a restart for each try, and
the person trying is the admin, in the app.

## Considered Options

| Option | Why not |
|---|---|
| A singleton `vision_settings` row, set in Settings by the admin, read at the start of each run | Chosen |
| Environment variables | A restart for every change, and no model list to choose from |
| A setting per user | One instance has one model endpoint |

## Decision Outcome

Chosen option: "an admin setting in the database", because a change reaches the next document
without a restart. The row is in `SERVER_TABLES`, out of the GraphQL schema; only the admin
reads or writes it. The API key is write-only, and is sent only to the base URL it was stored
with. The model replaces only the text: ocrmypdf still writes the PDF/A archive.

### Consequences

* Good, because the admin can try models from the app.
* Bad, because a backup of the database holds the endpoint's key.
