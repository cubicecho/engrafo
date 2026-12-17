# How self-hosted document archives process documents, and what their users ask for (as of 2026-12-15)

Scope: how peer products' pipelines work and what their communities complain about or ask for, for comparison with Engrafo. Primary sources were preferred: the paperless-ngx docs read from the repo's `docs/` folder on `main`, GitHub releases, the GitHub wiki, issues and discussions. Reddit search returned nothing usable, so community sentiment here comes from GitHub issues and discussions and is marked anecdotal.

## 1. Paperless-ngx: its consumption pipeline, OCR settings, matching, dates, and the AI added in 3.x

### Takeaway
Paperless-ngx is now at **v3.6.1 (2026-12-15)**. **v3.0.0 (2026-07-22)** shipped built-in, opt-in LLM features: suggestions, an embedding "LLM index" in sqlite-vec, similar documents, document chat and Azure remote OCR. It also replaced Whoosh with tantivy and added document versions, parser plugins and duplicates-with-warning. 3.x then added an "Apply AI suggestions" workflow action (3.1) and zone-based **OCR Templates** (3.6). The classic pipeline is still in place: ocrmypdf with modes and unpaper, barcodes for splitting, ASN and tags, Tika/Gotenberg for office files, pre/post-consume scripts, dateparser-based dates, and six matching algorithms plus a learned "Auto" classifier.

### Cited Findings
**Release timeline and the 3.0 changes**
- Latest release is v3.6.1 (2026-12-15). v3.0.0 was published 2026-07-22 — [GitHub releases](https://github.com/paperless-ngx/paperless-ngx/releases)
- 3.0.0 notable changes ([release notes](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.0.0)):
  - Search: "Replace Whoosh with tantivy search backend" (#12471).
  - Parsing: "document parser plugin framework" (#12294).
  - Files: "document file versions" (#12061).
  - AI: "Feature: Paperless AI" (#10319), and "Remote OCR (Azure AI)" (#10320).
  - Breaking: "Decouple OCR control from archive file control" (#12448), "Remove the positional arguments from the pre/post consume scripts" (#12573), and "Remove pyzbar as a barcode reader" (#12065).
  - Smaller items: "Transition all checksums to use SHA256", "allow duplicates with warnings, UI for discovery" (#11815), "support split documents based on tag barcodes" (#11645), "Enable users to customize date parsing via plugins" (#11931), "improve 2-digit year parsing", and "password removal workflow action".
  - The AI vector store went LanceDB, then **sqlite-vec** (#12990), during the beta.
- 3.1.0 ([release](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.1.0)):
  - "Apply AI suggestions workflow action" (#13639).
  - "prefer existing tags, types, correspondents, and storage paths in AI suggestions" (#13676).
  - "support using remote OCR engines selectively" (#13633).
  - "merge documents as versions" (#13515).
  - AI prompts are now Jinja2 templates.
- 3.2.0 ([release](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.2.0)):
  - "Improve matching for correspondents, storage path and labels by removing bias + adding minimum match threshold" (#12164).
  - "duplicates filter".
  - "skip documents with empty content in apply AI suggestions WF".
  - "Match CJK terms through their bigram fields".
  - Classifier text is now preprocessed with tantivy instead of NLTK.
- 3.3.0 ([release](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.3.0)): "store barcode contents, list and search them" (#14276), a separate embedding API key, and passthrough extra LLM params.
- 3.4.0 ([release](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.4.0)): PDF thumbnails via poppler, and markdown in AI chat.
- 3.5.0 ([release](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.5.0)): "manual workflow trigger", "use small vec0 chunks and larger pages for the LLM index", and "load a cached Hugging Face embedding model without contacting the Hub".
- 3.6.0 ([release](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.6.0)): "OCR Templates" (#14507), and "Answer chat questions from all retrieved chunks in one call" (#14851).

**OCR settings** ([configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md))
- `PAPERLESS_OCR_MODE` takes four values; the default is `auto`. The older `skip`, `skip_noarchive` and `redo`/`force` names were reworked in 3.0.
  - `auto`: "detects whether a document already has embedded text via pdftotext. If sufficient text is found, OCR is skipped (`--skip-text`)".
  - `redo`: re-OCRs every page and replaces existing text layers. It "may fail on some documents that have features that cannot be removed, such as forms."
  - `force`: rasterizes the document, then OCRs it. The result is larger and less sharp.
  - `off`: never runs Tesseract. PDFs get pdftotext only, and images get empty text.
- `PAPERLESS_ARCHIVE_FILE_GENERATION` (`auto`/`always`/`never`) is now separate from OCR. `auto` makes a PDF/A archive for scans and image PDFs but not for born-digital PDFs. Tika always produces a PDF rendition for DOCX/ODT.
- Other OCR defaults:
  - `PAPERLESS_OCR_CLEAN` defaults to `clean`, which runs unpaper. `clean-final` builds the output from the cleaned images.
  - `OCR_DESKEW=true`, and it is incompatible with `redo`.
  - `OCR_ROTATE_PAGES=true`, with `OCR_ROTATE_PAGES_THRESHOLD=12` ("15 very conservative … 2 very aggressive").
  - `OCR_OUTPUT_TYPE=pdfa`, which is PDF/A-2b.
  - `OCR_PAGES`: OCR only the first N pages.
  - `OCR_IMAGE_DPI`: when unset, the DPI is calculated so the PDF is A4.
  - `OCR_MAX_IMAGE_PIXELS`, and `OCR_COLOR_CONVERSION_STRATEGY`.
  - `OCR_USER_ARGS`: JSON passed to the OCRmyPDF API, e.g. `{"deskew": true, "optimize": 3, "unpaper_args": "--pre-rotate 90"}`.
- Remote OCR ([configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md)):
  - `PAPERLESS_REMOTE_OCR_ENGINE` supports only `azureai`.
  - `PAPERLESS_REMOTE_OCR_MODE` is `always` or `workflow_only` ("documents are processed locally unless a workflow explicitly enables remote OCR for them").
  - Remote OCR respects the archive setting and skips born-digital PDFs.

**Office files, email and hooks**
- Office files and email: Tika and Gotenberg parse and convert .doc, .xlsx, .odt and .eml. They are off by default (`PAPERLESS_TIKA_ENABLED=false`) — [configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md)
- Hooks: `PAPERLESS_PRE_CONSUME_SCRIPT` and `PAPERLESS_POST_CONSUME_SCRIPT` get their data from environment variables. The positional arguments were removed in 3.0 — [configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md); [v3.0.0](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.0.0)
- The wiki's community pre-consume examples start with "Removing Blank Pages". It is a bash script using `pdfinfo` and an ink threshold per scanner model (e.g. `THRESHOLD=0.8` for a Lexmark), and it modifies the original — [wiki: Pre-Consume-Script-Examples](https://github.com/paperless-ngx/paperless-ngx/wiki/Pre-Consume-Script-Examples)

**Barcodes and double-sided scans** ([configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md))
- Splitting: `CONSUMER_ENABLE_BARCODES` splits on a separator barcode, `PATCHT` by default (the PATCH-T separator sheets). `BARCODE_RETAIN_SPLIT_PAGES` keeps the separator pages.
- Archive serial numbers: `CONSUMER_ENABLE_ASN_BARCODE` reads an ASN from a barcode with the `ASN` prefix. "If a barcode with an existing ASN is detected, the document will not be consumed."
- Tags: `CONSUMER_ENABLE_TAG_BARCODE` maps barcodes to tags through a regex dict, `{"TAG:(.*)": "\\g<1>"}` by default. `TAG_BARCODE_SPLIT` splits on tag barcodes too.
- Detection tuning and storage: `BARCODE_DPI=300`, `BARCODE_UPSCALE`, `BARCODE_MAX_PAGES`, and `STORE_BARCODE_VALUES`.
- `CONSUMER_ENABLE_COLLATE_DOUBLE_SIDED` collates two single-sided ADF scans dropped into a `double-sided` subfolder into one document.

**Watched folder and duplicates**
- Watched folder: `CONSUMER_RECURSIVE`, `CONSUMER_SUBDIRS_AS_TAGS`, `CONSUMER_IGNORE_PATTERNS`/`IGNORE_DIRS`, `CONSUMER_POLLING_INTERVAL` and `CONSUMER_STABILITY_DELAY` — [configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md)
- Duplicates: "By default, Paperless-ngx **does not reject duplicates**… the new copy is still consumed and a warning is logged". A Duplicates tab and filter list same-checksum documents. The pre-v3 rejection is opt-in via `PAPERLESS_CONSUMER_DELETE_DUPLICATES` — [usage.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/usage.md)

**Dates** ([configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md))
- `PAPERLESS_DATE_ORDER` defaults to `DMY`.
- `PAPERLESS_DATE_PARSER_LANGUAGES` takes dateparser locales such as `en+de`. When unset, it is inferred from the OCR languages.
- `FILENAME_DATE_ORDER` checks the filename first.
- `NUMBER_OF_SUGGESTED_DATES` defaults to 3: "The first date found will be used… paperless will also suggest other dates found in the document".
- `IGNORE_DATES` takes a list such as a date of birth.
- `MATCH_REGEX_TIMEOUT_SECONDS` defaults to 0.1.

**Matching and the Auto classifier** ([advanced_usage.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/advanced_usage.md#matching))
- Each tag, correspondent, document type and storage path has one of these: None, Any, All, Exact, Regular expression, Fuzzy (RapidFuzz partial ratio), or Auto.
- Auto "uses a neural network" trained on existing assignments, retrained periodically (hourly by default). It ignores documents still in the inbox and needs negative examples. With only two correspondents set to Auto, it "will assign one of these correspondents to ANY new document".
- `PAPERLESS_CLASSIFIER_MATCH_THRESHOLD` defaults to 0.3: predictions below it are discarded — [configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md)

**Built-in AI** ([advanced_usage.md#ai-features](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/advanced_usage.md); [configuration.md#ai](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md))
- Off by default, and it "never replace[s] the built-in, non-LLM matching".
- Settings:
  - `PAPERLESS_AI_ENABLED` turns it on.
  - `PAPERLESS_AI_LLM_BACKEND` is `ollama` or `openai-like`. The default model is `llama3.1` for Ollama and `gpt-3.5-turbo` for openai-like.
  - The embedding backend is `huggingface`, `ollama` or `openai-like`. The default embedding models are `all-MiniLM-L6-v2` for HF, `embeddinggemma` for Ollama and `text-embedding-3-small` for OpenAI.
  - `EMBEDDING_CHUNK_SIZE=1024`, `LLM_CONTEXT_SIZE=8192` (sent as Ollama `num_ctx`), `REQUEST_TIMEOUT=120`.
  - `AI_LLM_OUTPUT_LANGUAGE`, and `AI_LLM_EXTRA_PARAMS`, e.g. `{"reasoning_effort": "none"}`.
  - The LLM index is rebuilt daily (`10 2 * * *`).
- Suggestions:
  - The "Suggest" button covers title, tags, correspondent, type, storage path and dates. The user chooses ML suggestions, AI suggestions or both, and both are merged.
  - Suggestions are requested automatically when an inbox document is opened.
  - When an embedding backend is set, suggestions are "grounded in similar existing documents" (RAG).
- Chat works over one document or many, with source links.
- Security notes say "Document content is passed to the LLM as **untrusted data**". There is an SSRF-style toggle `AI_LLM_ALLOW_INTERNAL_ENDPOINTS`.
- AI suggestions see only the first **4000 characters** of a document. The cut is hard-coded in `build_prompt_without_rag`, and a feature request asks for it to be configurable — [discussion #14833](https://github.com/paperless-ngx/paperless-ngx/discussions/14833)
- Wiki model guidance — [wiki: AI-Model-Recommendations](https://github.com/paperless-ngx/paperless-ngx/wiki/AI-Model-Recommendations):
  - For multilingual archives, use `intfloat/multilingual-e5-small`/`-base` or `BAAI/bge-m3` as the embedding model.
  - "Changing the embedding model requires rebuilding the LLM index."
  - On timeouts, "try a smaller generation model before increasing" the timeout.

**OCR Templates (3.6)** ([usage.md#ocr-templates](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/usage.md))
- Zones are drawn on a sample document. Each zone fills a custom field, the title, the ASN or the created date.
- Each template has a matching algorithm and per-zone settings: page or "Last page", OCR language, a transform (strip, numbers only, parse date, **read QR/barcode**), a date format and a validation regex.
- Zones can be combined with `{Zone name}` tokens.
- Values supplied at consume time are kept. A manual or bulk run overwrites the fields it fills.
- Within days of the release, users asked for more regex options, choosing templates by correspondent or type, reusing existing PDF text and "Extract values directly from OCR text using regular expressions" — [feature requests #15021, #15016, #15027, #15033](https://github.com/paperless-ngx/paperless-ngx/discussions/categories/feature-requests)

### Inferences
- Paperless's AI design matches Engrafo's in several ways: off by default, any OpenAI-compatible or Ollama backend, suggestions a person accepts or a workflow applies, document text treated as untrusted, and blocking internal endpoints as an option. The differences:
  - Paperless's vector index is daily and separate from full-text search, whereas Engrafo indexes on every document and fuses the two.
  - Paperless's suggestions see 4000 characters, whereas Engrafo's title prompt has a per-document budget.
- Paperless now keeps duplicates and warns, as Engrafo does. Both moved away from rejecting them.
- OCR Templates (zones plus a validation regex) are a deterministic, layout-specific extractor. They complement Engrafo's rule-based receipt extractor and are an option for recurring bills.
- Paperless's newer `OCR_MODE=auto` decides by checking pdftotext for "sufficient text". That is the same idea as Engrafo's `--skip-text` plus the pdftotext fallback.

### Gaps
- The exact "sufficient text" threshold in `auto` mode was not read from source.
- I found no public quality evaluation of Paperless's built-in AI.
- The 3.x docs make no mention of a vision-LLM OCR path inside Paperless itself; remote OCR is Azure-only.

## 2. Paperless AI add-ons (paperless-gpt, paperless-ai, Paperless-AIssist, others): what they do, which models people run, what works and what fails

### Takeaway
The add-ons exist mainly because **Tesseract text is the weak link** and everything downstream (tagging, chat) inherits its errors. paperless-gpt re-OCRs with vision LLMs or cloud OCR and suggests metadata. paperless-ai (now v4) does tagging plus RAG chat, and has grown into a standalone archive with PaddleOCR. Recurring failures are model-specific: repetition loops, aggressive downscaling, providers returning odd shapes, "restrict to existing tags" not respected, and thinking models.

### Cited Findings
**paperless-gpt** (icereed, Go, about 2.9k stars, active Dec 2026) — [repo](https://github.com/icereed/paperless-gpt)
- OCR providers:
  - LLM OCR is the default. `VISION_LLM_PROVIDER` is openai, ollama, mistral or anthropic.
  - The other providers are Google Document AI, Azure Document Intelligence, Docling Server and Mistral OCR.
  - Modes are `image`, `pdf` and `whole_pdf`.
- Searchable output:
  - hOCR and a searchable PDF with a positioned word layer are supported **only with Google Document AI**.
  - With Paperless 3.0+, `PDF_UPLOAD_MODE: "version"` uploads the result as a new version.
- Suggestions and triggers:
  - It suggests titles, tags, correspondents, created date, document type and custom fields (Append, Update or Replace), plus document links.
  - It is driven by tags: `paperless-gpt`, `paperless-gpt-auto`, `paperless-gpt-ocr-auto`, `paperless-gpt-failed`.
- Models it recommends:
  - Ollama metadata: `qwen3:8b`, a reasoning model.
  - Ollama vision: `minicpm-v`.
  - Cloud: `gpt-4o` and `claude-sonnet-4-5`.
- Limitations it documents:
  - No built-in authentication.
  - Retry counters are in memory.
  - Small models truncate, so `TOKEN_LIMIT` needs tuning.
  - `OCR_SKIP_DIGITAL_PAGES` works only in image mode.
- A community prompt-template discussion reports "nearly 100% completion" with Ollama plus qwen2.5-instruct:32b, and says 14b and 7b are feasible — [discussion #327](https://github.com/icereed/paperless-gpt/discussions/327) (anecdotal)
- Top-reacted issues — [issue search](https://github.com/icereed/paperless-gpt/issues?q=sort%3Areactions-%2B1-desc):
  - "OCR goes into endless loop" (#170, open). The Ollama call never returns, and the log shows document text "repeated indefinitively".
  - "Auto split pdf" (#461, open): "feed the scanner with a stack of paper sheets and have [it] figure out where to split the pages" without barcodes.
  - "Implement parameter to disable thinking" (#931).
  - "Separate Ollama host for VISION_LLM" (#897).
  - "glm-ocr broken output" (#880): the model works directly but not through paperless-gpt.
  - "New OCR provider: Mistral" (#268), and "nanonets" (#464).
  - "ocr-prompt should have a {{.Content}} variable with existing OCR" (#882).
  - "whole_pdf to fall back to pdf mode" (#930).
  - The Mistral provider breaks on reasoning models that return `content` as an array (#1256, 2026-11).
- "LLM OCR (OpenAI) marks clearly legible invoice as 'unreadable scan'" (gpt-4o-mini). The reporter suspects "the PDF→image rendering/downscaling inside the LLM OCR pipeline is too aggressive, especially for small text in headers/footers" — [issue #792](https://github.com/icereed/paperless-gpt/issues/792)
- An Unraid user runs GLM-OCR through Ollama as paperless-gpt's OCR model with a customised OCR prompt — [Unraid forum](https://forums.unraid.net/topic/189238-support-paperless-gpt/) (anecdotal)

**paperless-ai** (clusterzx, Node, about 6.3k stars, active Dec 2026) — [repo](https://github.com/clusterzx/paperless-ai)
- What it does:
  - Fills titles, tags, correspondents, types, dates and custom fields, on a schedule or instantly via a Paperless workflow.
  - Supports trigger and exclude tags, "restrict to existing" tags/correspondents/types, and per-document-type prompts.
  - Its RAG chat uses **hybrid keyword + vector search with citations**.
- Backends: OpenAI, Anthropic, Azure, Ollama, and any OpenAI-compatible API.
- v4 adds:
  - Local **PaddleOCR** (CPU or GPU) before analysis, optionally writing a text layer.
  - A standalone mode with its own archive (upload, watch folder, email, WebDAV).
  - An MCP server, duplicate detection and SSO.
- The README says large parts of v4 were written with AI coding tools.
- Issue #847 asks it to support re-OCRing documents via an LLM: "Tesseract OCR is actually Pretty Bad, and for many documents is just out there generating garbage. This means that everything built on top is functionally unusable" — [issue #847](https://github.com/clusterzx/paperless-ai/issues/847) (anecdotal)
- Top-reacted issues — [issue search](https://github.com/clusterzx/paperless-ai/issues?q=sort%3Areactions-%2B1-desc):
  - "SSO Integration".
  - "Document analysis failed: No response data from Ollama API".
  - "Setting to restrict AI to use only already existing correspondents and document types".
  - Several bugs where "restrict to existing" or existing types are ignored (#834, #799, #403).

**Other projects** (listed on the [wiki: Related-Projects](https://github.com/paperless-ngx/paperless-ngx/wiki/Related-Projects))
- **Paperless-AIssist**: you tag a document `ai-process` and it is "classified, titled, tagged, and enriched with custom fields". Works with Ollama, OpenAI and Grok. The author's announcement mentions vision OCR and type-specific custom fields — [discussion #12252](https://github.com/paperless-ngx/paperless-ngx/discussions/12252)
- **PaperlessBrain**: "a vision LLM reads every page, an agent searches and cites".
- **paperless-local-ai**: a CPU-first companion that replaces Tesseract with Paddle.
- **paperless-llm-workflows** (Rust).
- MCP servers:
  - **mcp-server-paperless**: for Paperless 3.x, with a read-only mode and confirmation before anything is deleted or shared.
  - **paperless-mcp** (nloui), plus a TypeScript fork.
  - An unnamed tool: Ollama semantic search, receipt extraction and DATEV/CSV export, with an MCP server.
- A new "PaddleOCR sidecar fork: more languages and optional AI OCR" — [discussion #15034](https://github.com/paperless-ngx/paperless-ngx/discussions/15034)
- A request to include "OCRmyPDF's RapidOCR engine in Docker image" — [discussion #15040](https://github.com/paperless-ngx/paperless-ngx/discussions/15040)
- A developer who built a PaddleOCR + LLM pipeline for Paperless says Tesseract "is not optimal for anything that's not clean text" — [dev.to](https://dev.to/eklavvya/enhanced-paperless-ngx-with-paddle-ocr-llm-pipeline-3mgp) (anecdotal)

### Inferences
- The failures people report match the rules Engrafo already has:
  - A repetition loop is a reply that hit the length limit. Engrafo discards it.
  - "Thinking" models need temperature above 0 and a way to turn reasoning off. Engrafo defaults to 0.6 and passes sampler extras through.
  - "Restrict to existing" is hard to enforce. Engrafo has no taxonomy to enforce.
- Two levers the issues point at: render resolution and `detail` for the vision model (Engrafo: 200 DPI, configurable detail), and letting the OCR prompt include the existing Tesseract text (paperless-gpt #882). The second is something Engrafo does not do yet.
- PaddleOCR/RapidOCR as a better-than-Tesseract **local, CPU** engine is a visible 2026 trend: paperless-ai v4, paperless-local-ai, a Paddle sidecar fork, and the RapidOCR request.
- Searchable PDFs with positioned text from LLM OCR are rare. Only Google Document AI does it in paperless-gpt. Keeping ocrmypdf for the archive and the model only for text, as Engrafo does, is the common workaround.

### Gaps
- No Reddit threads were retrievable, so user satisfaction figures and model rankings are anecdotal and drawn from GitHub.
- I found no benchmark comparing vision models inside these add-ons.

## 3. Other products: Docspell, Papermerge, Mayan EDMS, Teedy, OpenKM, DEVONthink, and newer AI-first archives

### Takeaway
**Docspell** has the most distinctive classic pipeline. It checks duplicates first, unpacks zip and eml files, converts everything to PDF, keeps the longer of text-layer vs OCR, and runs Stanford CoreNLP NER plus regex rules built from the user's address book, plus a periodically trained classifier. **Papra** is the closest analogue to Engrafo: a minimal, AGPL, Node/Hono/Drizzle/better-auth archive with no AI yet. **DEVONthink 4** (Mac, commercial) put AI into rule-driven automation, and later point releases added MCP. Papermerge, Teedy and Mayan are maintained but quiet on processing.

### Cited Findings
**Docspell** ([file-processing docs](https://docspell.org/docs/joex/file-processing/))
- The pipeline is DuplicateCheck (SHA-256) → Extract Archives (zip, eml) → Conversion to PDF → Text Extraction → Previews → Text Analysis.
- Conversion:
  - HTML goes through wkhtmltopdf. Plain text is treated as Markdown, then rendered to HTML and PDF.
  - Office files go through LibreOffice (unoserver). Images go through Tesseract.
  - PDFs optionally go through ocrmypdf, and a failure there is non-fatal.
- Text extraction:
  - If a PDF's text layer exceeds `min-text-len` (example 500), it is used. Otherwise each page is OCRed with Ghostscript, unpaper and Tesseract, and "the longer one is kept."
  - `page-range` limits how many pages are OCRed.
- Text analysis:
  - A classifier is trained periodically and suggests tags, correspondents and concerned entities.
  - Stanford NLP models exist for German, English, French and Spanish.
  - Regex-NER is built from the address book. When several candidates match, the most likely one is set and the rest are stored as suggestions.
  - NLP modes are `full`, `basic`, `regexonly` and `disabled`.
  - Analysis covers the first 10,000 characters.
- The README says correspondents are found by matching against your address book, and that the metadata it draws suggestions from "must be maintained manually" — [GitHub](https://github.com/eikek/docspell)
- Docspell 0.44.0 (2026-12-12) needs JDK 21. It adds "store-only uploads via process metadata flag", an optional upload `priority`, and moves office conversion to out-of-band unoserver — [release](https://github.com/eikek/docspell/releases/tag/v0.44.0)

**Papra** ([repo](https://github.com/papra-hq/papra), about 5.9k stars, pushed 2026-12-14)
- Features: "Email ingestion" to a generated address, "Content extraction" from images and scans for search, "Tagging Rules", "Folder ingestion", custom properties, share links with expiry and password, webhooks, and a CLI.
- "Coming maybe one day: AI".
- Stack: HonoJS, Drizzle, Better Auth, and its own CadenceMQ job queue.

**Other products**
- **Papermerge**: latest release 3.5.3 (2025-08-18), repo active Nov 2026 — [releases](https://github.com/papermerge/papermerge-core/releases). It runs OCR through OCRmyPDF in a separate worker, and its search uses Xapian by default, with Solr as an option — [README](https://raw.githubusercontent.com/papermerge/papermerge-core/master/README.md)
- **Teedy**: v1.12 (2026-11-23) is its first release since 2023. It adds an "option to disable OCR", LDAPS, STARTTLS inbox scanning, JWT auth and XSS/LDAP-injection fixes — [release](https://github.com/sismics/docs/releases/tag/v1.12). It files by nested tags rather than folders — [filearbor](https://filearbor.com/blog/paperless-ngx-alternative) (secondary)
- **Mayan EDMS**: GitHub mirror last pushed 2026-05 — [GitHub](https://github.com/mayan-edms/Mayan-EDMS). The homepage highlights workflows (document states and transitions) and "smart links" (rule-based links between documents) — [mayan-edms.com](https://www.mayan-edms.com/)
- **DEVONthink 4** ([What's new](https://devontechnologies.com/apps/devonthink/new)):
  - AI: ChatGPT, Claude and Mistral, or local Ollama or LM Studio. "AI actions and conditions can be used in smart rules and batch processing", with prompt placeholders whose results feed further processing.
  - It can tag automatically and summarize as text, bullets or a table.
  - It "recognize[s] text and handwritten notes in images".
  - Search: a natural-language search assistant that turns questions into queries, plus optional similar-word search.
  - Later releases (secondary, unverified against vendor notes): 4.4 (2026-08) adds MCP integration — [AlternativeTo](https://alternativeto.net/news/2026/8/devonthink-4-4-brings-smarter-ai-assistant-mcp-integration-and-better-markdown-rendering/); 4.5 (2026-12) rebuilds scanning with an upgraded ABBYY FineReader — [AlternativeTo](https://alternativeto.net/news/2026/12/devonthink-4-5-lands-with-rebuilt-editing-bar-overhauled-scanning-and-big-speed-gains/)
- **Newer single-binary alternatives**: "suchi" and "papiro" describe themselves this way. Papiro's "182× lighter" claim is unbenchmarked marketing — [GitHub topic paperless-alternative](https://github.com/topics/paperless-alternative) (as summarised by search; not verified)

### Inferences
- Docspell's "OCR and text layer, keep the longer" rule is a cheap safeguard against a bad embedded text layer. Paperless handles the same case with `redo`/`force`.
- Docspell's address-book regex-NER is a deterministic, user-curated way to find correspondents.
- Papra validates Engrafo's niche and its stack. Papra has tags and rules but no AI and no semantic search, which are Engrafo's differentiators.
- DEVONthink's "AI as an action inside rules" matches Paperless 3.1's "Apply AI suggestions" workflow action. In both, the AI is one step a user-defined rule calls, not a separate subsystem.

### Gaps
- OpenKM: not researched (no time budget left). It is a Java enterprise DMS, likely out of scope.
- Mayan EDMS's OCR and parsing pipeline: the docs URL returned 404, so it is unverified.
- Docspell's date and due-date extraction specifics: the processing page does not cover them.
- Papermerge 3.5 automation features beyond OCR: not verified.

## 4. Practice for splitting and merging scans: separator sheets, barcodes, blank-page detection, AI-based splitting

### Takeaway
The self-hosted standard is still **physical separators**: PATCH-T sheets or barcodes, with tag and ASN barcodes. Blank pages are removed with community pre-consume scripts that use ink thresholds. Double-sided scans from simplex ADFs are collated by drop folder. Barcode-free automatic splitting is a long-standing, unmet request. Research calls it "page stream segmentation" (PSS): LLMs beat older multimodal encoders, but knowing which batches are safe to automate without review is still unsolved.

### Cited Findings
**Paperless's built-in tools and their gaps**
- Paperless: PATCH-T barcode separation, ASN barcodes, tag barcodes with optional split, and double-sided collation — [configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md)
- "Merge multiple documents into a single one" was the second most-upvoted Paperless feature request (318). Merge now exists, and 3.1 added "merge documents as versions" — [discussion #367](https://github.com/paperless-ngx/paperless-ngx/discussions/367); [v3.1.0](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.1.0)
- "Option to remove blank pages when importing documents" (134 upvotes, from 2022) is still served by a wiki script — [discussion #668](https://github.com/paperless-ngx/paperless-ngx/discussions/668); [wiki](https://github.com/paperless-ngx/paperless-ngx/wiki/Pre-Consume-Script-Examples)
- Related requests: "[Feature Request] Automatic Split for documents" (2024) — [#7004](https://github.com/paperless-ngx/paperless-ngx/discussions/7004); "Do not throw away consumed files if barcodes are problematic" — [#5734](https://github.com/paperless-ngx/paperless-ngx/discussions/5734); "Option to keep separator pages" — [#2101](https://github.com/paperless-ngx/paperless-ngx/discussions/2101)
- Recent bug: tag barcodes are not applied to a single scanned document when tag-barcode split is on — [issue #14494](https://github.com/paperless-ngx/paperless-ngx/issues/14494)
- paperless-gpt "Auto split pdf" request (open) — [#461](https://github.com/icereed/paperless-gpt/issues/461)

**Research on page stream segmentation**
- LLM-based PSS beats smaller multimodal encoders on TABME when OCR is good. The authors released TABME++ — [Heidenreich et al. 2024](https://arxiv.org/abs/2408.11981v1)
- In an insurance deployment, LLMs beat baselines, but "stream-level calibration" (knowing which whole batches can be automated without human review) remains hard — [COLING 2025 industry](https://aclanthology.org/2025.coling-industry.26)
- The DocSplit benchmark (2026) covers grouping, classification and page ordering. It finds "large performance gaps" for multimodal LLMs on complex splitting — [arXiv 2602.15958](https://arxiv.org/abs/2602.15958)
- RICoT (2026) notes that LLM methods mostly frame the task as boundary classification over neighbouring pages, and that commercial splitting APIs do not disclose their methods — [arXiv 2611.22382](https://arxiv.org/pdf/2611.22382)

### Inferences
- Engrafo's merge suggestions solve the inverse problem, many files that make one document: rule scores per adjacent pair, an LLM asked only inside an uncertainty band, and a person confirming. That is the same per-boundary shape research uses. The design is aligned with the field, including its finding that full automation is not yet safe.
- Engrafo has no barcode, separator-sheet or blank-page handling. These are the cheapest, most deterministic tools users rely on in Paperless. Blank-page removal and double-sided collation are frequent asks.

### Gaps
- I found no published accuracy numbers for LLM splitting on home-scanner batches (receipts, letters).
- I did not read the full PSS papers; the findings come from abstracts.

## 5. Common complaints and feature requests (OCR quality, handwriting, non-English, receipts, duplicates, search)

### Takeaway
The all-time most-upvoted Paperless requests are mostly about structure and editing: versions, merge, nested tags, links between documents, S3, page edits. Several of them have now shipped. The **AI/OCR quality** requests are next: ChatGPT integration (222), alternative OCR engines (119), and filling custom fields by ML (167). **E-invoices (ZUGFeRD/XRechnung/Factur-X, 218)** are a big ask from Europeans. Recent asks are about OCR Templates, AI context limits, permission-aware semantic retrieval, and better OCR engines.

### Cited Findings
- Paperless-ngx feature requests by upvotes, all-time — [Feature Requests sorted by top](https://github.com/paperless-ngx/paperless-ngx/discussions/categories/feature-requests?discussions_q=category%3A%22Feature+Requests%22+sort%3Atop):

  | Upvotes | Request | Discussion |
  | --- | --- | --- |
  | 360 | Update documents version | #1218 |
  | 318 | Merge multiple documents | #367 |
  | 226 | Multiple ASN groups | #1841 |
  | 222 | Nested tags | #380 |
  | 222 | ChatGPT API integration for improved OCR and classification | #2900 |
  | 218 | Support for e-bills (ZUGFeRD/XRechnung/Factur-X) | #6823 |
  | 204 | Reference between documents | #422 |
  | 191 | S3 as document backend | #762 |
  | 170 | Remove password from PDF | #4026 |
  | 168 | Custom metadata | #141 |
  | 167 | Fill custom fields from machine learning | #6932 |
  | 159 | Delete single pages | #528 |
  | 145 | Multiple correspondents | #437 |
  | 134 | Remove blank pages | #668 |
  | 129 | Reminder date for ToDo documents | #482 |

- "[Feature Request] Alternative OCR engines (Azure AI Vision, Google Cloud Vision etc.)" (119 upvotes, 2023). It was answered by 3.0's Azure remote OCR — [#5128](https://github.com/paperless-ngx/paperless-ngx/discussions/5128); [v3.0.0](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.0.0)
- "Semantic search with local text2vector model" (21 upvotes, 2023) — [#4059](https://github.com/paperless-ngx/paperless-ngx/discussions/4059)
- Recent AI requests:
  - "Permission-aware semantic retrieval API for the LLM index (+ configurable chat limits)" — [#14708](https://github.com/paperless-ngx/paperless-ngx/discussions/14708)
  - "Allow AI classification strategy to be selected independently of embeddings" — [#14358](https://github.com/paperless-ngx/paperless-ngx/discussions/14358)
  - "make 'test connection' button for LLM endpoints" — [#14232](https://github.com/paperless-ngx/paperless-ngx/discussions/14232)
  - "Exclude Inbox documents as reference examples for AI metadata suggestions" — [#14609](https://github.com/paperless-ngx/paperless-ngx/discussions/14609)
  - Model recommendations for a Raspberry Pi 5 with 16 GB — [#13248](https://github.com/paperless-ngx/paperless-ngx/discussions/13248)
- Recent requests from late 2026 — [feature requests](https://github.com/paperless-ngx/paperless-ngx/discussions/categories/feature-requests):
  - "Consumer: wait until the scanner has finished writing" (#14985).
  - "Edit fillable forms" (#15004).
  - "Import documents from Google Drive folders" (#14861).
  - "An extension point for external 'document sources' (e.g. fetching invoices from provider portals)" (#15024).
  - "Support CustomFields on AI suggestion application in workflows" (#15051).
  - "OCRia-nano-1 for OCR" (#14913).
- OCR troubleshooting:
  - Only English is installed by default, and mixed-language documents can make Tesseract silently produce garbage — [selfhosting-sh troubleshooting](https://selfhosting-sh.pages.dev/troubleshooting/paperless-ngx-ocr-not-working/) (secondary)
  - A corrupt existing text layer makes `skip` mode keep bad text — [Paperless troubleshooting](https://docs.paperless-ngx.com/troubleshooting/)
- Handwriting: users with handwritten scans sometimes want them excluded from OCR, or want OCR optimised for large handwritten documents — [discussion #4652](https://github.com/paperless-ngx/paperless-ngx/discussions/4652). DEVONthink advertises recognising handwritten notes in images — [DEVONthink](https://devontechnologies.com/apps/devonthink/new)
- Duplicates: Paperless moved from rejecting duplicates to "allow duplicates with warnings" in 3.0 and added a duplicates filter in 3.2 — [v3.0.0](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.0.0); [v3.2.0](https://github.com/paperless-ngx/paperless-ngx/releases/tag/v3.2.0). Docspell rejects by SHA-256 at the first stage — [Docspell](https://docspell.org/docs/joex/file-processing/)
- Search: Paperless 3.0 moved to tantivy with highlighting, added fuzzy matching inside parsed queries and CJK bigram matching (3.2), and lets `PAPERLESS_DATE_PARSER_LANGUAGES` and `SEARCH_LANGUAGE` be tuned — [releases](https://github.com/paperless-ngx/paperless-ngx/releases); [configuration.md](https://github.com/paperless-ngx/paperless-ngx/blob/main/docs/configuration.md)

### Inferences
- Gaps in Engrafo that users of peer products ask for:
  - E-invoice XML extraction: ZUGFeRD/Factur-X embed structured XML in the PDF, so totals, vendor and dates come exact, with no OCR and no rules.
  - Blank-page removal and double-sided collation.
  - Barcode or separator splitting.
  - PDF password removal.
  - Page edits (rotate, delete).
  - A "test connection" for the model endpoint.
  - Reminders and due dates.
- Things peers ask for that Engrafo already does:
  - S3 as the backend.
  - Duplicates kept with a warning.
  - Hybrid semantic search, per caller.
  - Merge with suggestions.
  - Vision-model re-reading that replaces Tesseract text.
  - MCP access.
  - Waiting for a file's size and mtime to hold in the watched folder ("wait until the scanner has finished writing").
- Multilingual: Engrafo's embedding model (granite-embedding-small) and its EN/DE date parser should be checked against non-English needs. Paperless's wiki recommends multilingual-e5 or bge-m3 for such archives.

### Gaps
- Reddit (r/selfhosted, r/paperlessngx) returned no retrievable threads, so the relative frequency of complaints is inferred from GitHub upvotes only.
- I found no data on how well receipt extraction works in these products. Neither Paperless nor its add-ons publish evaluations.
