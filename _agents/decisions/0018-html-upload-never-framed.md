---
status: accepted
date: 2026-10-23
decision-makers: the owner
---

# An HTML upload is never framed

## Context and Problem Statement

The document page previews a file by framing its presigned URL. An HTML upload is a page
someone else wrote, and showing it as a page runs it.

## Considered Options

| Option | Why not |
|---|---|
| Never frame it; the text card shows what the page said, and downloads are `attachment` | Chosen |
| Frame it from the bucket's origin | Nothing stops a self-hoster serving the bucket from the app's origin behind one proxy |
| Frame it fully sandboxed | Even a sandboxed frame still fetches the page's remote images and pixels |

## Decision Outcome

Chosen option: "never frame it", because neither the origin nor a sandbox stops the page
reaching out. `NOT_PREVIEWABLE` in the app leaves HTML without a Preview tab.

### Consequences

* Good, because an uploaded page never runs and never loads a tracking pixel.
* Bad, because a person cannot see the page as it looked, only its text.
