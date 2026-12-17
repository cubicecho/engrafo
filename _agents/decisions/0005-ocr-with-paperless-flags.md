---
status: accepted
date: 2026-09-15
decision-makers: the owner
---

# OCR shells out to ocrmypdf with Paperless's flags

## Context and Problem Statement

Scans need their text read and a searchable copy kept. Paperless-ngx has already worked out
which tool and which flags do this well, and Engrafo is meant to be its short path.

## Considered Options

| Option | Why not |
|---|---|
| `ocrmypdf` (Tesseract and Ghostscript) as a process, with Paperless's flags | Chosen |
| Tesseract bindings in Node | No PDF/A archive, deskew or rotation without rebuilding what ocrmypdf does |
| A hosted OCR service | Sends every document off the machine |

## Decision Outcome

Chosen option: "ocrmypdf, Paperless's flags", because it writes the PDF/A archive and the
text in one run, and its behaviour is known. The flags are `--skip-text`, `--rotate-pages`,
`--deskew`, `--output-type pdfa`, `--color-conversion-strategy RGB` and a `--sidecar`, with
`--image-dpi 300` for images (`server/src/pipeline/steps/ocr.ts`). The original is never
replaced.

### Consequences

* Good, because a born-digital PDF keeps its own text layer and a scan becomes searchable.
* Bad, because the image carries ocrmypdf, Tesseract, its orientation data and Ghostscript,
  and a dev host usually lacks them, so the OCR test runs only in the Docker `test` stage.
* Revisit if a model reads pages well enough to replace OCR's text and archive both.
