# Document parsing frameworks and services, and how their output feeds search/RAG (as of 2026-12-15)

Researched 2026-12-15. Most benchmark and pricing figures came from secondary sources: comparison blogs and search summaries. Each one is labelled where that is the case. The primary sources I read in full were NVIDIA's chunking blog post, the READMEs for Docling, MarkItDown and Kreuzberg/Xberg, the Microsoft Learn page for Azure's Layout model, and the arXiv abstracts and summaries of the Docling and PaddleOCR-VL papers.

## 1. Open-source frameworks: what each does, how it is built, CPU feasibility, licence, accuracy, speed

### Takeaway
The field has split into two camps:
- **Pipeline toolkits.** Docling, MinerU's "pipeline" backend, Marker and Unstructured chain a layout detector, OCR, a table-structure model and reading order. They run on CPU at roughly 1–3 s per page.
- **Small end-to-end document VLMs** of 0.25–1.2B parameters: PaddleOCR-VL, MinerU2.5-Pro and Granite-Docling. These now top OmniDocBench at about 95–97 overall but realistically need a GPU.

For a CPU-first, MIT-licensed archive that also wants office formats, the strongest fits are Docling (MIT, Python, takes office/EPUB/email files) and Kreuzberg/Xberg (MIT, a Rust core with Node bindings, 112 formats).

### Cited findings

**Benchmark leaders (OmniDocBench v1.6, overall score)**
- PaddleOCR-VL-1.6 scores 96.33 overall on OmniDocBench v1.6 ([arXiv 2606.03264](https://arxiv.org/pdf/2606.03264)). Roboflow reports it as 96.34 and ranks it the top open model ([Roboflow](https://blog.roboflow.com/best-open-source-ocr-models/)).
- PaddleOCR-VL-1.8 reports 97.44 on the v1.6 full end-to-end protocol ([arXiv 2612.04209](https://arxiv.org/pdf/2612.04209)). PaddleOCR-VL-1.5 is described as a "0.9B VLM" ([arXiv 2601.21957](https://arxiv.org/pdf/2601.21957)).
- MinerU:
  - MinerU2.5-Pro (1.2B) scores about 95.75 and ranks second ([Roboflow](https://blog.roboflow.com/best-open-source-ocr-models/)).
  - MinerU-2.5 scores 93.04 in the table in the PaddleOCR-VL-1.6 paper ([arXiv 2606.03264](https://arxiv.org/pdf/2606.03264)).
  - An independent local run on AMD/Windows measured the MinerU 3.4.4 *pipeline* (non-VLM) backend at 86.59 and MinerU2.5-Pro at 95.46 under llama.cpp, so local results differ from the official board ([GitHub omnidocbench-amd-windows](https://github.com/AIwork4me/omnidocbench-amd-windows/blob/main/docs/benchmarks/leaderboard-evidence-2026-08-01.md)).
- Marker scores about 78.4 overall and the classic MinerU pipeline 86.47, per a secondary blog ([Pasquale Pillitteri](https://pasqualepillitteri.it/en/news/25568/best-local-ocr-pc-server-2026)).
- I found no OmniDocBench score for Docling.

**Docling (IBM, now docling-project)**
- Licence and inputs:
  - The code is MIT; individual models carry their own licences ([Docling README](https://github.com/docling-project/docling)).
  - It reads PDF, DOCX, PPTX, XLSX, HTML, EPUB, Apple Pages/Numbers/Keynote, OpenDocument, EML and MSG email, images, LaTeX, audio, WebVTT and XBRL ([Docling README](https://github.com/docling-project/docling)).
- Outputs and interfaces:
  - It writes a DoclingDocument (its lossless JSON form), Markdown, HTML, DocTags and DocLang ([Docling README](https://github.com/docling-project/docling)).
  - It ships docling-serve (an API server), an MCP server, a CLI and a Python API ([Docling README](https://github.com/docling-project/docling)).
- How it is built:
  - The pipeline is a layout object-detector plus TableFormer, a vision transformer for table structure. Per the technical report, a typical table takes 2–6 s on a standard CPU depending on cell count ([Docling Technical Report](https://arxiv.org/html/2408.09869v5)).
  - An optional end-to-end VLM, Granite-Docling (258M), is selected with `--vlm-model granite_docling` ([Docling README](https://github.com/docling-project/docling)).
  - Python 3.10+ is required as of 2.70.0 ([Docling README](https://github.com/docling-project/docling)).
- Speed: per the v2 paper, a page averages 3.1 s on an x86 CPU, 1.26 s on an M3 Max and 481 ms on an L4 GPU. Without a GPU it was faster than MinerU and Unstructured in that comparison ([Docling paper, arXiv 2501.17887](https://arxiv.org/pdf/2501.17887)).
- Chunking: its HybridChunker splits by document structure, then by a tokenizer budget:
  - `max_tokens` defaults to the tokenizer's limit.
  - `merge_peers` (default true) merges undersized neighbouring chunks that share headings.
  - `contextualize()` returns the chunk serialised with its heading path prepended, for embedding ([Docling chunking concepts](https://docling-project.github.io/docling/concepts/chunking/); [hybrid chunking example](https://docling-project.github.io/docling/examples/hybrid_chunking/)).

**Marker / Surya (Datalab)**
- Licence is contested between sources:
  - Most say Marker's code is GPL-3.0, with model weights under a modified OpenRAIL-M licence that makes commercial use free only below a revenue threshold ([particula.tech](https://particula.tech/blog/docling-vs-mineru-vs-marker-pdf-parser)).
  - The threshold is reported as $2M in some sources and $5M in others, and pages disagree on whether Surya's code is Apache-2.0 or GPL ([xerj.org](https://xerj.org/compare/surya-vs-marker-2026); [particula.tech](https://particula.tech/blog/docling-vs-mineru-vs-marker-pdf-parser)).
  - Treat the licence as unresolved and check the repository's LICENSE file.

**MinerU (OpenDataLab / Shanghai AI Lab)**
- Licence: releases up to 2.5.x were AGPL-3.0. 3.4.0 and 4.0.x use a custom Apache-2.0-based licence that requires a commercial licence above 100M monthly active users or $20M monthly revenue, plus attribution for online services ([particula.tech](https://particula.tech/blog/docling-vs-mineru-vs-marker-pdf-parser); [builderai.tools](https://builderai.tools/blog/pdf-parsing-for-rag-mineru-docling-marker-compared)).
- Backends: a CPU-capable "pipeline" backend and VLM backends (MinerU2.5 / 2.5-Pro). The VLM backends score about 9 points higher on OmniDocBench (figures above).

**Kreuzberg → Xberg**
- The project is now "Xberg", described as the next iteration of Kreuzberg: the same engine, rebuilt under a v1 line ([GitHub kreuzberg-dev/kreuzberg](https://github.com/kreuzberg-dev/kreuzberg)).
- It has a Rust core and 15 bindings, including Node/TypeScript (`@xberg-io/xberg` on npm) and WebAssembly ([GitHub kreuzberg-dev/kreuzberg](https://github.com/kreuzberg-dev/kreuzberg)).
- It reads 112 formats across 146 extensions, including PDF, Office, images, HTML, email, e-books and archives ([GitHub kreuzberg-dev/kreuzberg](https://github.com/kreuzberg-dev/kreuzberg)).
- OCR backends are Tesseract, PaddleOCR, Candle, and hosted VLMs through liter-llm ([GitHub kreuzberg-dev/kreuzberg](https://github.com/kreuzberg-dev/kreuzberg)).
- It runs on CPU by default, is MIT-licensed, and has a `chunk` command that splits text as plain text, Markdown, YAML or semantically ([GitHub kreuzberg-dev/kreuzberg](https://github.com/kreuzberg-dev/kreuzberg)).

**MarkItDown (Microsoft)**
- Licence and inputs: MIT. It reads PDF, DOCX, PPTX, XLSX/XLS, Outlook MSG, HTML, CSV/JSON/XML, ZIP, EPUB, images (EXIF metadata and captions) and audio, and requires Python 3.10–3.14 ([MarkItDown README](https://github.com/microsoft/markitdown)).
- OCR: the built-in converters are offline. OCR comes only from the `markitdown-ocr` plugin, which uses an LLM vision client and silently skips OCR without one, or from Azure Document Intelligence (`--use-docintel`, `prebuilt-layout`) and Azure Content Understanding ([MarkItDown README](https://github.com/microsoft/markitdown)).
- It is therefore a format-to-Markdown converter, not a layout or OCR engine.

### Inferences
- Engrafo's current stack sits in the "classic pipeline" camp at the cheap end: ocrmypdf/Tesseract plus pdftotext gives text with no layout roles or table structure. Its optional vision-model step is the same move the field has made (a small document VLM), but with a general model.
- Purpose-built 0.9–1.2B document VLMs (PaddleOCR-VL, MinerU2.5) beat general pipelines by about 10 OmniDocBench points. Exposed through an OpenAI-compatible server such as vLLM, they would slot straight into Engrafo's existing vision-settings seam.
- Kreuzberg/Xberg is the only MIT, CPU-default, Node-native option found that covers office files, email and EPUB in-process. Docling covers the same ground but needs a Python sidecar, though Engrafo already shells out to python3 for Pillow and pikepdf.
- MinerU's licence history (AGPL, then a custom licence) and Marker's revenue-gated weights are both reasons to keep them as optional external services rather than bundling them into a published Docker image.

### Gaps
- No primary OmniDocBench leaderboard page was fetched. The scores above come from papers and blogs, and the decimals disagree slightly between sources.
- No Docling OmniDocBench score was found, and no current speed figures for Marker or the MinerU pipeline on CPU.
- These frameworks were not researched this session. The following is from background knowledge only and is unverified:
  - **Unstructured** (open-source library, Apache-2.0; `partition_*` plus `chunk_by_title`).
  - **Apache Tika** (Java, Apache-2.0, very wide format coverage, text and metadata with little layout).
  - **PyMuPDF4LLM** (built on PyMuPDF, which is AGPL or commercial).
  - **Nougat** (Meta, 2023, scientific papers, GPU, known repetition and hallucination; weights CC-BY-NC).
  - **GROBID** (Apache-2.0, scholarly PDFs to TEI XML, CPU-friendly).
- LlamaParse (hosted only) is covered under pricing below.

## 2. Commercial IDP services: what they offer beyond text, and price per page

### Takeaway
The three hyperscalers have converged on about $1.50 per 1,000 pages for plain OCR. Anything structural costs more:
- layout (headings, headers/footers, tables, checkboxes) is about $10 per 1,000 pages;
- forms and key-value extraction is $30–70 per 1,000 pages.

LLM-native parsers (Mistral OCR, Reducto, LlamaParse, LandingAI ADE) price at $1–25 per 1,000 pages depending on tier. Most published prices are second-hand and moving, so confirm on vendor pages.

### Cited findings

**Azure Document Intelligence: the Layout model (v4.0 GA)**
- It extracts text, tables, selection marks (checkboxes) and figures, plus paragraph roles: `title`, `sectionHeading`, `pageHeader`, `pageFooter`, `pageNumber` and `footnote` ([Microsoft Learn: Layout](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout)).
- Tables carry `rowSpan`/`columnSpan`. With Markdown output, v4.0 represents tables as HTML tables ([Microsoft Learn: Layout](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout)).
- Limits: up to 2,000 pages per PDF/TIFF and 500 MB on the paid tier. There is no table analysis for XLSX input ([Microsoft Learn: Layout](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout)).

**AWS Textract**
- AnalyzeDocument features can be combined: Forms (key-value pairs), Tables, Queries, Custom Queries (an adapter trained on a few annotated samples), Signatures (location and confidence) and Layout (titles, headers, footers) ([AWS Textract features](https://aws.amazon.com/textract/features/); [Textract docs](https://docs.aws.amazon.com/textract/latest/dg/how-it-works-analyzing.html)).
- Selection elements (checkboxes) are supported in English, Spanish, Italian, Portuguese, French and German ([Textract FAQs](https://aws.amazon.com/de/textract/faqs/)).
- Pricing (us-west-2, per page, first million pages) is reported as Tables $0.015, Forms $0.05, and Tables+Forms+Queries $0.07. Signatures conflict between sources ($0.0035 vs $0.00035) ([AWS Textract pricing](https://aws.amazon.com/textract/pricing/)).

**Plain OCR and prebuilt models (secondary sources)**
- Plain OCR is $1.50 per 1,000 pages on Azure Read, Google Document AI OCR and Textract ([soceton.com comparison](https://soceton.com/blogs/document-ai-ocr-pricing-comparison); [LlamaIndex "Best OCR API 2026"](https://www.llamaindex.ai/insights/best-ocr-api)).
- Azure prebuilt invoice, receipt and Layout models are about $10 per 1,000 pages, custom extraction about $30. Google Form Parser is about $30 per 1,000 pages ([soceton.com](https://soceton.com/blogs/document-ai-ocr-pricing-comparison)).
- Free tiers: Azure 500 pages a month (2 pages per document on the free tier). Textract 1,000 text pages and 100 analysis pages a month, for 3 months ([soceton.com](https://soceton.com/blogs/document-ai-ocr-pricing-comparison)).

**Mistral OCR**
- Mistral OCR 4 (June 2026) is reported at $4 per 1,000 pages, $2 in batch. OCR 3 was $2 per 1,000 ([Eden AI](https://www.edenai.co/post/mistral-ocr-4-vs-top-document-parsing-apis-features-benchmarks-and-integration-guide); [rohitraj.tech](https://rohitraj.tech/notes/mistral-ocr-4-vs-textract-google-document-ai-2026)).
- There is no free tier.

**Other LLM-native parsers (secondary sources)**
- LlamaParse charges 1, 3, 10 or 25 credits per page for its Fast, Cost-effective, Agentic and Agentic Plus tiers. 1,000 credits are about $1.25–1.50, with roughly 10k free credits a month ([LlamaIndex](https://www.llamaindex.ai/insights/best-ocr-api); [anyformat.ai](https://anyformat.ai/blog/best-document-parsing-apis)).
- Reducto: r-1 is about $10 per 1,000 pages and r-1 mini $1 per 1,000. The first 15k credits are free. Pricing moved to a per-product structure on 2026-09-01 ([llms.reducto.ai](https://llms.reducto.ai/best-document-processing-apis-2026); [beri.net](https://www.beri.net/article/llamaparse-vs-docling-vs-reducto-vs-unstructured-pdf-parsing-rag-2026)).
- LandingAI ADE bills credits at $0.01 each, a per-page charge plus a per-output-character charge, with about 1,000 free credits ([receiptocr.ai](https://receiptocr.ai/blog/landing-ai-pricing)).
- Unstructured API figures conflict: $0.01 per page (Balanced) or $0.015 (Best) vs $0.03 per page after 15k free pages a month ([tooljunction.io](https://www.tooljunction.io/blog/best-document-parsing-apis-2026); [anyformat.ai](https://anyformat.ai/blog/best-document-parsing-apis)).
- A practitioner recommendation: run Docling first, and pay a hosted parser only for the pages that fail ([beri.net](https://www.beri.net/article/llamaparse-vs-docling-vs-reducto-vs-unstructured-pdf-parsing-rag-2026)).

### Inferences
- What the paid services add beyond text, and what Engrafo lacks:
  - layout roles, so headers, footers and page numbers can be dropped;
  - table cell grids;
  - checkbox state;
  - signature presence;
  - key-value pairs;
  - per-element bounding boxes, for citations and highlight-in-preview.
- For a personal archive the receipt or invoice prebuilts ($10 per 1,000 pages) are the most relevant hosted feature. They overlap with Engrafo's rules-based receipt extractor, which already sits behind a `ReceiptExtractor` seam.

### Gaps
- Google Document AI's own pricing page and the Azure pricing page were not fetched; figures are second-hand.
- Mistral OCR 4/4.1 features, such as bounding boxes and annotations, were not checked against primary docs.

## 3. Tables: detection, representation, indexing for search/RAG

### Takeaway
Tables are detected by a layout model and structured by a table-structure model (TableFormer in Docling) or directly by a VLM. They are emitted as HTML when cells span rows or columns, otherwise as Markdown. For retrieval, the common practitioner pattern is:
- keep a table whole (never split mid-table);
- for large tables, also index per-row chunks with the header row attached.

Evidence on HTML vs Markdown for retrieval is mixed. Markdown tends to win for embedding retrieval.

### Cited findings
- Representation:
  - Azure Layout v4.0 emits tables inside its Markdown output as HTML tables, preserving row and column spans ([Microsoft Learn](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout)).
  - Docling's TableFormer reconstructs cell structure, at 2–6 s per table on CPU ([Docling Technical Report](https://arxiv.org/html/2408.09869v5)).
- NVIDIA's chunking study extracted tables and charts as whole units and never split them ([NVIDIA blog, 2025-06-18](https://developer.nvidia.com/blog/finding-the-best-chunking-strategy-for-accurate-ai-responses/)).
- Format effects:
  - "OCR Hinders RAG" (Dec 2024, older) found HTML tables retrieve worse than Markdown or LaTeX and hurt end-to-end results ([arXiv 2412.02592](https://arxiv.org/pdf/2412.02592)).
  - TABVERSE found format effects that depend on the model, with a text model doing well on HTML ([arXiv 2606.09578](https://arxiv.org/pdf/2606.09578)).
  - A Table-RAG diagnostic paper found retrieval broadly stable across CSV, HTML, Markdown and sentence-row formats ([arXiv 2607.17742](https://arxiv.org/pdf/2607.17742)).
  - Raw HTML in the reader's context hurt answer accuracy ([PIXELRAG arXiv 2606.28344](https://arxiv.org/pdf/2606.28344)).
- Row-level chunking: index each row with its column headers, route lookup queries to row chunks and synthesis queries to the whole table ([Towards Data Science](https://towardsdatascience.com/retrieve-one-row-from-a-table-not-the-whole-table-row-level-chunks-for-rag/)). This is a practitioner write-up, not a controlled study.

### Inferences
- Engrafo's CSV `chunkRows` (whole rows packed under the header row) is already the recommended row-level pattern. It could be reused for tables extracted from PDFs or XLSX once some tool produces cell grids.
- If the vision model's Markdown transcription produces Markdown tables, the main risks are that `chunkSections` splits a table mid-way, and that a table spanning a 1,500-character cut loses its header. Packing table blocks whole, with the header repeated on each split, is the fix.

### Gaps
- No controlled study was found comparing "table summary + raw table" indexing against row chunks against whole-table chunks.

## 4. Reading order and layout: multi-column, headers/footers, footnotes, page numbers

### Takeaway
Layout analysis exists largely to:
- produce a correct reading order across columns;
- tag furniture (page headers, footers and page numbers) so it can be dropped before chunking;
- tag footnotes and captions.

Plain OCR or pdftotext output interleaves furniture into the body text, which repeats per page and pollutes both lexical and embedding search.

### Cited findings
- Azure Layout assigns the roles `pageHeader`, `pageFooter`, `pageNumber`, `footnote`, `title` and `sectionHeading`. Some roles exist only for PDFs and images, others for DOCX and PPTX too ([Microsoft Learn](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout)).
- Textract Layout returns bounding boxes and text for titles, headers and footers ([AWS Textract features](https://aws.amazon.com/textract/features/)).
- Docling advertises "page layout and reading order analysis" ([Docling README](https://github.com/docling-project/docling)).
- RT-DocLayout (2026) is a real-time end-to-end layout model that includes reading order ([arXiv 2606.23344](https://arxiv.org/pdf/2606.23344)).
- OCR noise cascades into RAG quality, per "OCR Hinders RAG", an older Dec 2024 paper ([arXiv 2412.02592](https://arxiv.org/pdf/2412.02592)).

### Inferences
- A cheap CPU heuristic available without a layout model: drop lines that repeat, after normalising digits, at the top or bottom of most pages. That catches running headers, footers and page numbers.
- Engrafo's pdftotext call can use `-layout` or the default reading order, but neither tags furniture.

### Gaps
- No quantitative measure was found of how much removing headers and footers improves retrieval.

## 5. Chunking for retrieval: what the evidence says

### Takeaway
Chunk size matters less than people think, provided it sits between about 256 and 1,024 tokens:
- NVIDIA found page-level chunks the best and most consistent default.
- Chroma found plain recursive splitting competitive with semantic chunking.
- A NAACL 2025 Findings paper found semantic chunking not worth its cost.

The best-evidenced gains come from adding document context to each chunk. Anthropic's contextual retrieval cut retrieval failures by 35–67%, and late chunking helps on every benchmark Jina tested. Keeping page numbers is also recommended for stable citations.

### Cited findings
- **NVIDIA (2025-06-18)**, across 5 datasets:
  - Page-level chunking had the highest mean accuracy (0.648) and the lowest standard deviation (0.107). Token chunks of 128–2,048 tokens at 15% overlap scored 0.603–0.645 ([NVIDIA](https://developer.nvidia.com/blog/finding-the-best-chunking-strategy-for-accurate-ai-responses/)).
  - The 128- and 2,048-token chunks underperformed; KG-RAG at 128 tokens scored 0.421 against 0.520 page-level ([NVIDIA](https://developer.nvidia.com/blog/finding-the-best-chunking-strategy-for-accurate-ai-responses/)).
  - Page-level beat section-level on average; FinanceBench slightly preferred section-level or 1,024 tokens ([NVIDIA](https://developer.nvidia.com/blog/finding-the-best-chunking-strategy-for-accurate-ai-responses/)).
  - 15% overlap beat 10% and 20% at 1,024 tokens on FinanceBench ([NVIDIA](https://developer.nvidia.com/blog/finding-the-best-chunking-strategy-for-accurate-ai-responses/)).
  - Recommendations: page-level by default, 256–512 tokens for mixed or factoid content, 1,024 for analytical queries. Page boundaries also make citations more stable ([NVIDIA](https://developer.nvidia.com/blog/finding-the-best-chunking-strategy-for-accurate-ai-responses/)).
- **Chroma**, "Evaluating chunking strategies for retrieval": recursive splitting gives about 85–90% recall without semantic chunking's overhead, and semantic chunkers were mixed. One summary says the test used 200 tokens with no overlap and that zero overlap helped ([firecrawl.dev summary](https://www.firecrawl.dev/blog/best-chunking-strategies-rag); [premai.io](https://www.premai.io/blog/rag-chunking-strategies-the-2026-benchmark-guide/)). These are secondary sources.
- **Semantic chunking:** "Is semantic chunking worth the computational cost?" (NAACL 2025 Findings) found no consistent gains to justify its cost ([premai.io summary](https://www.premai.io/blog/rag-chunking-strategies-the-2026-benchmark-guide/)). Secondary source.
- **Contextual retrieval (Anthropic, Sept 2024, older):**
  - Method: 50–100 tokens of LLM-generated context are prepended to each chunk before both embedding and BM25 indexing ([Anthropic](https://www.anthropic.com/engineering/contextual-retrieval)).
  - Results, measured as top-20 retrieval failure: contextual embeddings alone took it from 5.7% to 3.7% (−35%); with contextual BM25 added, to 2.9% (−49%); with reranking added, −67% ([Anthropic](https://www.anthropic.com/engineering/contextual-retrieval)).
  - Critique: the metric is narrow (did the "golden chunk" appear in the top-k?) and it is averaged across varied corpora ([Medium critique](https://medium.com/almond-ai/responding-to-anthropics-contextual-retrieval-for-rag-apps-why-context-is-not-all-you-need-af503985aa55)).
- **Late chunking (Jina, 2024, older):**
  - Method: the whole document is encoded in one pass by a long-context embedder (8,192 tokens for jina-embeddings-v3), then mean-pooled per chunk ([arXiv 2409.04701](https://arxiv.org/html/2409.04701v3); [Jina](https://jina.ai/news/late-chunking-in-long-context-embedding-models/)).
  - It beat conventional chunking on all retrieval benchmarks tested and needs no retraining for mean-pooling models ([arXiv 2409.04701](https://arxiv.org/html/2409.04701v3); [Jina](https://jina.ai/news/late-chunking-in-long-context-embedding-models/)).
  - The authors also note it is not always better than the standard method ([arXiv 2409.04701](https://arxiv.org/html/2409.04701v3)).
- **Heading-path context is the default in Docling:** HybridChunker's `contextualize()` prepends headings to each chunk for embedding ([Docling docs](https://docling-project.github.io/docling/concepts/chunking/)).
- **Adaptive chunking:** a 2026 paper argues for choosing the chunking method per document ([arXiv 2603.25333](https://arxiv.org/pdf/2603.25333)).

### Inferences
- Engrafo already does most of what the evidence supports:
  - about 1,500 characters ≈ 350–400 tokens, inside the 256–512 sweet spot;
  - heading breadcrumbs (Docling-style contextualisation);
  - title prepended (a cheap form of contextual retrieval);
  - hybrid BM25-style FTS plus vectors with RRF, which is exactly Anthropic's non-rerank configuration.
- The cheapest next steps, by the evidence:
  1. Record page numbers per passage. NVIDIA prefers page-level units and citations need them. Engrafo's sidecar and pdftotext output can be split on form-feed (`\f`) page breaks.
  2. Optionally add LLM-generated chunk context using the existing vision or text model endpoint.
  3. Optionally add a reranker. A CPU cross-encoder is feasible at personal-archive scale.
- Late chunking needs a long-context mean-pooling embedder. granite-embedding-small's context is short (512 tokens, from background knowledge), so it is not applicable without a model change.

### Gaps
- The primary Chroma report and the NAACL semantic-chunking paper were not fetched; figures are from secondary summaries.
- No 2026 primary evidence was found comparing contextual retrieval against heading-prefix-only contextualisation.

## 6. Office formats and email (docx/xlsx/pptx/eml/msg)

### Takeaway
Paperless-ngx handles office files and email through two optional sidecar containers:
- Apache Tika extracts text and metadata;
- Gotenberg converts to PDF, using LibreOffice for office files and Chromium for email, so an archive PDF and thumbnail exist.

Lighter alternatives that produce text (and Markdown structure) without a sidecar are Kreuzberg/Xberg (Node-native, MIT), Docling (Python, MIT) and MarkItDown (Python, MIT). None of them produces a PDF rendition; that still needs LibreOffice or Gotenberg.

### Cited findings
- **Paperless-ngx configuration and division of labour:**
  - It is set with `PAPERLESS_TIKA_ENABLED`, `PAPERLESS_TIKA_ENDPOINT` (:9998) and `PAPERLESS_TIKA_GOTENBERG_ENDPOINT` (:3000). Tika returns text and metadata from .docx, .xlsx, .odt and .eml; Gotenberg converts office files to PDF ([elest.io guide](https://blog.elest.io/paperless-ngx-tika-index-office-docs-and-emails/); [Cloudron forum](https://forum.cloudron.io/topic/12151/add-apache-tika-to-paperless-ngx-package/8)).
- **Paperless-ngx failure modes reported by users:**
  - EML conversion is the most common failure, because email uses Gotenberg's Chromium route while office files use the LibreOffice route ([elest.io](https://blog.elest.io/paperless-ngx-tika-index-office-docs-and-emails/)).
  - DOCX conversions have hit Gotenberg 503s after LibreOffice startup timeouts ([GitHub discussion](https://github.com/paperless-ngx/paperless-ngx/discussions/6419)).
  - The Gotenberg endpoint must be the base URL ([GitHub discussion 2753](https://github.com/paperless-ngx/paperless-ngx/discussions/2753)).
  - These are community sources, some from older versions.
- **Lighter alternatives:**
  - Docling reads DOCX, PPTX, XLSX, EML, MSG, ODF and EPUB into one structured document model ([Docling README](https://github.com/docling-project/docling)).
  - MarkItDown reads DOCX, PPTX, XLSX/XLS and MSG to Markdown, fully offline ([MarkItDown README](https://github.com/microsoft/markitdown)).
  - Kreuzberg/Xberg covers office, email and archives from a Rust core with an npm package ([Kreuzberg/Xberg](https://github.com/kreuzberg-dev/kreuzberg)).
- **Azure Layout on office input:** it accepts DOCX, PPTX and XLSX, but does no table analysis on XLSX ([Microsoft Learn](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout)).

### Inferences
- For Engrafo, office and email support splits into two independent questions:
  1. **Text for search.** An in-process Node library (Xberg), or a Python call through the existing `python3 -c` pattern (MarkItDown, Docling), gives Markdown with headings and tables, so `chunkSections` and a table-aware packer apply unchanged.
  2. **Preview and thumbnail.** This needs a PDF rendition, which means LibreOffice headless (a large apt dependency) or a Gotenberg sidecar.
- A Gotenberg sidecar is the Paperless-compatible path, but it brings the failure modes above.

### Gaps
- Not verified this session:
  - current Gotenberg and Tika image sizes;
  - whether Xberg's Node binding runs on node:26-slim without native-build issues;
  - Xberg's exact version, release date and benchmark numbers.
