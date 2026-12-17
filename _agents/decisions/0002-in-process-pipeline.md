---
status: accepted
date: 2026-09-15
decision-makers: the owner
---

# The pipeline is an in-process event, not a job queue

## Context and Problem Statement

An upload has to be read after the request that completes it returns: checked, OCR'd,
indexed. Engrafo runs as one container on a self-hoster's machine, and every extra service
is one more thing for them to run.

## Considered Options

| Option | Why not |
|---|---|
| A typed `EventEmitter` in the server process, with the step rows as the only state | Chosen |
| A queue library on Postgres (pg-boss and the like) | More moving parts than one server process needs, for now |
| A separate queue service (Redis and a worker) | Another container for every self-hoster |

## Decision Outcome

Chosen option: "an in-process event", because `processing_steps` already records where each
document got to, which is all a restart needs. `completeDocumentUpload` emits
`document.uploaded` and returns; `server/src/pipeline/runner.ts::createPipeline` runs each
document once at a time (an in-flight map) and at most `OCR_CONCURRENCY` at all. At boot,
`resume()` re-emits documents left `uploaded` or `processing`, and steps already
`succeeded` or `skipped` are not run again.

### Consequences

* Good, because there is nothing to run beside the server.
* Good, because swapping in a real queue changes `server/src/pipeline/events.ts` and the boot
  call; the step contract stays.
* Bad, because work runs only on the one server process, and nothing can be cancelled
  partway through a step.
* Revisit if one instance needs more than one server process, or a step needs to run
  elsewhere.
