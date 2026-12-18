# Classical (non-LLM) OCR engines and pipelines, 2025–2026

Scope note: compared against Engrafo's current setup (ocrmypdf + Tesseract + Ghostscript with `--skip-text --rotate-pages --deskew --output-type pdfa --color-conversion-strategy RGB --sidecar`, pdftotext for born-digital, CPU only, Debian `node:26-slim`). Many "benchmark" pages found in search are vendor blogs; these are marked as such and given less weight. Research was capped at about 15 tool calls, so some questions are only partly covered (see Gaps).

## 1. How do the current open engines compare (accuracy, CPU speed, languages, licence)?

### Takeaway
On accuracy, Tesseract is now clearly the weakest of the maintained open engines on mixed real-world documents, especially non-Latin scripts and rotated text. PaddleOCR (PP-OCRv5/v6, Apache-2.0, ONNX/OpenVINO on CPU) is the strongest classical engine in independent tables. Tesseract is still consistently the fastest and lightest on CPU, and it is the only one with first-class ocrmypdf integration. Surya is strong but its weights are not freely licensed for commercial use, and in practice it is GPU-oriented.

### Cited Findings
**Independent accuracy numbers**
- OmniDocBench (CVPR 2025), OCR-only tools, text edit distance (lower is better). PaddleOCR EN 0.071 / ZH 0.055; Tesseract EN 0.179 / ZH 0.553; Surya EN 0.057 / ZH 0.123; GOT-OCR EN 0.041; Mathpix EN 0.033. On rotated pages Tesseract scores about 0.98 (near-total failure) at 270° and horizontal rotation, while PaddleOCR's normal-page score is 0.060 against Tesseract's 0.448. Column mapping comes from flattened HTML and may be slightly off. Tesseract's poor ZH score probably reflects its language configuration. — [OmniDocBench arXiv 2412.07626v2](https://arxiv.org/html/2412.07626v2); [CVPR paper](https://openaccess.thecvf.com/content/CVPR2025/papers/Ouyang_OmniDocBench_Benchmarking_Diverse_PDF_Document_Parsing_with_Comprehensive_Annotations_CVPR_2025_paper.pdf)
- The same paper says PaddleOCR had the lowest edit distance among OCR tools across languages, backgrounds and rotations, and that MinerU's text recognition module uses a PaddleOCR model. — [OmniDocBench](https://arxiv.org/html/2412.07626v2) (via search summary)
- In the PaddleOCR 3.0 technical report (self-reported), PP-StructureV3 scores an English text edit distance of 0.145 on OmniDocBench v1.0, against MinerU 0.166, Marker 0.336 and Gemini 2.5 Pro 0.148. — [PaddleOCR 3.0 Technical Report, arXiv 2507.05595](https://www.alphaxiv.org/abs/2507.05595v1)
- WebPII (arXiv, 2026) ran a CPU ablation. Tesseract took about 453 ms per image. GPU-accelerated EasyOCR and PaddleOCR were 1.6–4.7× slower. PaddleOCR had the highest precision (78.7%) but the lowest recall (31.0%). This was a PII-detection task, not page transcription. — [arXiv 2603.17357](https://arxiv.org/pdf/2603.17357)
- olmOCR-bench (olmOCR v0.4.0, Oct 2025) contains no Tesseract baseline. The pipeline and VLM systems it does list score as follows: PaddleOCR-VL 80.0, Marker 1.10.1 76.1, MinerU 2.5.4 75.2, Mistral OCR API 72.0, olmOCR 82.4, Chandra 83.1. On "Old scans", every system scores 29–50. — [allenai/olmocr README](https://github.com/allenai/olmocr)

**Engine-by-engine**
- **Tesseract 5:**
  - Binarises internally with Otsu. 5.0 added Adaptive Otsu and Sauvola (`thresholding_method`).
  - Wants at least 300 DPI and dark text on light.
  - Struggles with tables unless given custom segmentation.
  — [tessdoc ImproveQuality](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html)
- **PaddleOCR 3.x:**
  - Apache-2.0, 100+ languages (PP-OCRv5 multilingual covers 109).
  - PP-OCRv6 (June 2026) comes in tiny 1.5M, small 7.7M and medium 34.5M parameter sizes. The medium model is claimed to beat PP-OCRv5_server by 4.6% on detection and 5.1% on recognition (self-reported).
  - Runs on CPU through ONNX Runtime. OpenVINO is cited for a 5.2× CPU speedup on PP-OCRv6.
  - PP-StructureV3 outputs Markdown or JSON with table-cell and text coordinates.
  - PaddleOCR-VL (0.9B, a VLM and out of classical scope) has reached VL-1.8 (Dec 2026), at 97.44 on OmniDocBench v1.6.
  — [PaddleOCR GitHub](https://github.com/PaddlePaddle/PaddleOCR)
- **Surya (Datalab):**
  - Code is Apache-2.0. Weights are under a modified OpenRAIL-M licence: free for research, personal use and companies under $5M in funding or revenue, and not for anything competing with Datalab's API.
  - Covers 90+ languages and does layout, reading order and tables (as HTML).
  - Surya 2.5 scores 83.7 on olmOCR-bench.
  - GPU speed is 4.5 pages/s on an H100. On CPU it runs through llama.cpp or MLX, with no figures published.
  - Surya 2 now appears to be a VLM-style model rather than a classical detector and recognizer.
  — [datalab-to/surya](https://github.com/datalab-to/surya)
- **docTR (Mindee):** Apache-2.0, v1.2.0, PyTorch. Also has a KIE predictor, a multi-class detector that can, for example, find only dates and addresses. Its README gives no current benchmark or CPU latency table. — [mindee/doctr](https://github.com/mindee/doctr)
- **EasyOCR:** PyTorch-based. In practice it wants a GPU, and the ocrmypdf plugin Docker image requires `--gpus all`. — [OCRmyPDF-EasyOCR](https://github.com/ocrmypdf/OCRmyPDF-EasyOCR); [PyPI](https://pypi.org/project/ocrmypdf-easyocr)
- **RapidOCR:** PaddleOCR's models repackaged on onnxruntime. Docling's "auto" OCR engine order is ocrmac (macOS Vision) when installed, then RapidOCR (onnxruntime), then EasyOCR, then RapidOCR on PyTorch. — [Docling OCR guide](https://docling.org/ocr/) (third-party guide site)

**CPU speed (mostly non-peer-reviewed, conflicting)**
- A personal benchmark on an RTX 4070 laptop measured Tesseract 5 at 0.27 s/page on CPU (about 44 MB), RapidOCR at about 1.5 s/page, EasyOCR at 3.2 s/page and Docling at 122 s/page (including model load). — [Medium benchmark](https://adityamangal98.medium.com/the-ultimate-ocr-benchmark-15-ocr-systems-tested-on-my-rtx-4070-laptop-4a9f2c513349) (blog)
- In ocr-workbench's Docling-per-engine CPU timings, Tesseract was fastest. On one set it took about 70 (units unclear), against 241 for EasyOCR and 542 for RapidOCR. — [joneswack/ocr-workbench](https://github.com/joneswack/ocr-workbench)
- A vendor SROIE latency test put docTR fastest at about 109 ms median, Tesseract on CPU at about 671 ms and Surya 2 at about 2.7 s. On SROIE accuracy it ranked Tesseract above docTR, PaddleOCR and EasyOCR, which contradicts OmniDocBench. — [imagetotable.ai latency](https://imagetotable.ai/references/ocr-latency-benchmark) (vendor)
- LlamaIndex lists throughput of about 36 pages/min for Tesseract, 34 for docTR and 48 for PaddleOCR PP-OCRv6. It does not say what hardware was used. — [LlamaIndex best OCR 2026](https://www.llamaindex.ai/agents/best-ocr-models-in-2026-accuracy-speed-and-cost-compared) (vendor, not reproducible)

**OCRmyPDF engine plugins**
- OCRmyPDF has a plugin interface for swapping the OCR engine. OCRmyPDF-EasyOCR is the official example. It is alpha and effectively single-threaded, and it still needs Tesseract for skew and orientation detection. — [OCRmyPDF-EasyOCR PyPI](https://pypi.org/project/ocrmypdf-easyocr); [plugins docs](https://ocrmypdf.readthedocs.io/en/stable/_sources/plugins.md.txt)
- I found no official PaddleOCR or Apple Vision plugin for ocrmypdf.

### Inferences
- For Engrafo's CPU-only Debian image, Tesseract remains the pragmatic default on speed, footprint, licence and the ocrmypdf integration Engrafo uses for PDF/A. The best CPU upgrade path for accuracy is PaddleOCR or RapidOCR over ONNX. That would most likely work as a text-only reader, the way Engrafo's vision step replaces text, since no maintained ocrmypdf plugin exists for it.
- Tesseract's weakest points are rotated pages and non-Latin scripts. `--rotate-pages` (OSD) matters a lot for rotated pages, and `OCR_LANGUAGES` / installed traineddata matter for non-Latin scripts.
- Surya's weights licence makes it unsuitable as a default for an open self-hosted product, beyond small-scale or personal use.

### Gaps
- I found no independent, same-hardware CPU benchmark of Tesseract against PaddleOCR/RapidOCR against docTR on document pages with CER. The speed figures conflict.
- I found no benchmark numbers for Apple Vision (ocrmac) or Windows.Media.Ocr. Both are platform-bound and irrelevant to a Linux container.
- Not checked: tessdata_best against tessdata_fast against the Debian-packaged models. The tessdoc page does not cover it.

## 2. What preprocessing actually helps, and what is cargo cult?

### Takeaway
Deskew and orientation correction are the preprocessing steps with consistent support. Resolution matters (about 300 DPI). Binarising before a modern LSTM Tesseract often hurts, because the LSTM uses grayscale anti-aliasing. Aggressive cleaning (unpaper) can move text and is best kept to the OCR input only.

### Cited Findings
- Tesseract's own guidance:
  - At least 300 DPI.
  - Deskew, because skew degrades line segmentation.
  - Remove dark scanner borders, but keep about a 10 px white border.
  - Remove noise before OCR, since some noise cannot be removed at binarisation.
  - Use erosion or dilation for ink bleed or thin strokes in historical documents.
  - Tesseract 4+ blends alpha onto white.
  — [tessdoc ImproveQuality](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html)
- A line-based CRNN evaluation found that Tesseract's models work much better on grayscale input than on binarised input. — [arXiv 2008.02777](https://arxiv.org/pdf/2008.02777) (2020, older)
- An informal newspaper-OCR experiment found that Otsu, adaptive and Sauvola thresholding lost 0.05–0.12 bowF1 on 13–14 of 19 pages. It called deskew "the one real effect" and suggested applying it only above about 0.5–0.8° of skew. — [nealcaren/newspaper-ocr #52](https://github.com/nealcaren/newspaper-ocr/issues/52) (informal)
- Some small studies find thresholding helps on specific document types such as ID cards and answer sheets, but these are combined pipelines on narrow data. — [IJSECS](https://journal.lembagakita.com/ijsecs/article/download/5183/3620/18876); [Jurnal Studi Inovasi 2026](https://jurnal.studiinovasi.id/jsi/article/download/193/108/1055)
- OCRmyPDF's preprocessing options:
  - `--clean` runs unpaper on the OCR input only. `--clean-final` also writes the cleaned image to the output. The docs warn that some unpaper features move text in the image.
  - With preprocessing such as deskew, the page is re-rendered and the text layer is placed on top.
  - `--tesseract-downsample-large-images` is on by default.
  - `--tesseract-timeout` defaults to 180 s per page. A page that times out is inserted without OCR.
  - `--skip-big N` skips pages over N megapixels. A 300 DPI letter page is about 8.4 MP.
  — [OCRmyPDF advanced docs](https://ocrmypdf.readthedocs.io/en/latest/advanced.html)
- Paperless-ngx defaults (current dev docs) are `OCR_CLEAN=clean` (unpaper on the OCR input), `OCR_DESKEW=true` (off automatically in redo mode), `OCR_ROTATE_PAGES=true` and `OCR_ROTATE_PAGES_THRESHOLD=12`. `clean-final` is incompatible with redo. — [paperless-ngx configuration.md](https://raw.githubusercontent.com/paperless-ngx/paperless-ngx/dev/docs/configuration.md)
- In OmniDocBench, Tesseract nearly fails on 270°-rotated and horizontal pages (edit distance about 0.98), so orientation correction is not optional for Tesseract. — [OmniDocBench](https://arxiv.org/html/2412.07626v2)

### Inferences
- Engrafo already has the two steps with real evidence behind them: `--deskew` and `--rotate-pages`. Paperless additionally runs `--clean` (unpaper on the OCR input) by default. That is the one Paperless preprocessing default Engrafo does not mirror. It is safe because only the OCR input is cleaned, but unproven for clean office scans.
- Do not add a separate binarisation step in front of Tesseract. Tesseract 5's own thresholding and grayscale input are better defaults.
- Engrafo's `--image-dpi 300` fallback for images without DPI metadata matches Tesseract's 300 DPI advice. Paperless instead derives the DPI so the page comes out A4-sized.
- Dewarping (for phone photos of curved pages) is not done by ocrmypdf or Tesseract. Learned pipelines such as PP-StructureV3 include document unwarping modules, but I did not verify that here.

### Gaps
- No rigorous 2024–2026 ablation of unpaper on modern office scans was found.
- Dewarping tools (for example PaddleOCR's UVDoc module, or page-dewarp) were not researched in this pass.

## 3. How is layout analysis, reading order and table detection handled in classical pipelines?

### Takeaway
Tesseract's layout handling is its page-segmentation modes plus internal column finding. Changing PSM away from the default 3 usually hurts whole pages, and Tesseract has no table structure recognition. Modern "classical" pipelines put a separate learned layout model in front of the OCR, with a table-structure model and a reading-order step. PP-StructureV3, MinerU-pipeline, Surya layout, Marker and Docling all work this way.

### Cited Findings
- Tesseract has PSM modes 0–13. Mode 3 (fully automatic, no OSD) is the default. Mode 4 is a single column, 6 a uniform block, 11 or 12 sparse text, and 13 a raw line. Tesseract struggles with tables unless given custom segmentation or layout analysis. — [tessdoc ImproveQuality](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html)
- OCRmyPDF defaults to PSM 3 and says most users get worse results by changing it. Modes with OSD (0, 1, 2, 12) are incompatible with ocrmypdf because it runs OSD as its own step for `--rotate-pages`. — [OCRmyPDF advanced](https://ocrmypdf.readthedocs.io/en/latest/advanced.html)
- For receipts, price lists and part numbers, Tesseract docs suggest turning off the dictionaries (`load_system_dawg`, `load_freq_dawg`) or whitelisting characters. — [tessdoc](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html)
- PP-StructureV3 does layout detection, table recognition (with cell coordinates), formulas and reading order, and outputs Markdown or JSON. — [PaddleOCR GitHub](https://github.com/PaddlePaddle/PaddleOCR)
- Surya does layout (Table, Picture, SectionHeader, Equation, Form, …) with reading order and tables as HTML with colspan and rowspan. It scores Layout 95.7 and Tables 78.3 on Datalab's OmniParseBench (self-reported). — [surya](https://github.com/datalab-to/surya)
- OmniDocBench v1.0 end-to-end table edit distance: MinerU 0.18 EN, Mathpix 0.243 and Marker 0.619. — [OmniDocBench](https://arxiv.org/html/2412.07626v2)
- olmOCR-bench "Tables" scores: MinerU 84.9, PaddleOCR-VL 84.1, Marker 72.9 and Mistral OCR 60.6. — [olmocr](https://github.com/allenai/olmocr)

### Inferences
- For Engrafo, which stores plain text or Markdown and indexes passages, Tesseract's PSM-3 text in reading order is adequate for search. Structure such as tables and headings only comes from a layout-model pipeline (PP-StructureV3, Docling or Marker) or from the existing vision step. That is consistent with Engrafo already using the vision model for Markdown.
- Engrafo's receipt extractor works on OCR text, so it inherits Tesseract's column-splitting behaviour. Engrafo already handles this: a label with nothing after it takes the next line's amount.

### Gaps
- LayoutParser appears largely unmaintained, but I did not verify its status in this pass.
- No CPU timing for PP-StructureV3 or Docling layout per page was found. IBM's Docling throughput figures reportedly exclude OCR ([docuocr](https://docuocr.com/docling), third party).

## 4. How do professionals measure OCR quality and use confidence downstream?

### Takeaway
CER and WER, or normalised edit distance, against ground truth are the standard offline metrics. Newer benchmarks (OmniDocBench, olmOCR-bench) use edit distance and unit tests per document. In production, per-word confidence with use-case-specific thresholds routes output to auto-accept, human review or re-OCR, and the thresholds need calibrating by spot checks. Much of the published guidance on this comes from vendors.

### Cited Findings
- OmniDocBench uses normalised text edit distance per element type. olmOCR-bench uses pass/fail unit tests per category (tables, old scans, headers and footers, multi-column, long tiny text). — [OmniDocBench](https://arxiv.org/html/2412.07626v2); [olmocr](https://github.com/allenai/olmocr)
- A 2026 preprint proposes the "Character Error Vector", decomposable page-level errors, because a single CER mixes up segmentation errors and recognition errors. — [arXiv 2604.06160](https://arxiv.org/pdf/2604.06160)
- DocOCR-Eval (2026) proposes choosing an OCR tool without ground truth by correction-based evaluation. — [arXiv 2607.16203](https://arxiv.org/pdf/2607.16203) (title only seen; not read)
- Microsoft's Azure OCR returns a 0–1 confidence per word. Its documentation gives an example of auto-accepting at or above 0.80 and sending the rest to human review. — [Microsoft OCR characteristics and limitations](https://learn.microsoft.com/en-us/legal/cognitive-services/computer-vision/ocr-characteristics-and-limitations)
- Practitioner guidance:
  - Thresholds are per use case: about 0.95 for a form field, about 0.75 for a book scan.
  - Confidence is useless unless calibrated, so spot-check a sample of auto-accepted output.
  - Options on low confidence are accept, flag, re-run OCR with different parameters, or reject.
  — [LlamaIndex glossary](https://www.llamaindex.ai/glossary/what-is-confidence-threshold); [runpulse](https://runpulse.com/blog/confidence-scoring-for-downstream-automation-when-to-trust-when-to-review); [theneuralbase](https://theneuralbase.com/ocr-for-ai/learn/advanced/confidence-aware-processing/) (all vendor or tutorial)
- Tesseract exposes per-word confidence through hOCR, TSV and the API. ocrmypdf's debug output includes `_ocr_hocr.txt`, and from 17.0 its fpdf2 renderer takes OCR element trees directly. — [OCRmyPDF advanced](https://ocrmypdf.readthedocs.io/en/latest/advanced.html)

### Inferences
- Engrafo stores only the sidecar text, so it has no OCR confidence today. A cheap proxy for flagging a page would be a mean word confidence from Tesseract TSV/hOCR, or simpler heuristics: characters per page, dictionary-word ratio, the proportion of non-alphanumeric junk. A flagged page could then be offered "Read with vision model", using confidence as the trigger for re-OCR with a stronger reader. This matches the pattern above, but is my inference.
- A small hand-transcribed set of the user's own document types, scored by CER, would be the professional way to compare Tesseract against PaddleOCR against the vision model before changing defaults.

### Gaps
- I found no published data on how well Tesseract's word confidence predicts actual errors (calibration) on modern scans.

## 5. Mixed documents: born-digital vs scanned pages, bad text layers, handwriting, multi-language

### Takeaway
Per-page skip (`--skip-text` / `--mode skip`) is the standard approach for mixed PDFs. `--redo-ocr` fixes bad existing OCR layers, but cannot see OCR text drawn as visible. `--force-ocr` rasterises everything and destroys forms and the structure tree. Classical engines are essentially useless on handwriting, and multi-language support in Tesseract means declaring the languages up front.

### Cited Findings
- OCRmyPDF modes:
  - Skip copies pages with text untouched and suits mixed born-digital and scanned PDFs.
  - Redo strips invisible OCR text, masks visible text and re-OCRs. It cannot detect OCR text drawn to look visible.
  - Force rasterises every page, discards the hidden text and flattens forms and annotations, but keeps hyperlinks. It is useful for broken character maps.
  - Skip preserves a tagged PDF's structure tree; force and redo discard it.
  — [OCRmyPDF advanced](https://ocrmypdf.readthedocs.io/en/latest/advanced.html)
- OCRmyPDF 17 changes:
  - `--mode` replaces the old flags, which remain as aliases.
  - The default output type became `auto`, which falls back to Ghostscript only when needed.
  - It added the pypdfium2 rasteriser and the fpdf2 renderer, which is now the default. The renderer supports RTL text and has better box alignment.
  - 17.8: non-embedded CID fonts are no longer corrupted under PDF/A.
  - 17.13: speculative PDF/A checks moved to pikepdf.
  - 17.15: interactive forms are kept under `auto` by outputting a regular PDF.
  - The sandwich renderer runs words together in PDF.js and macOS Preview and has no RTL support.
  — [OCRmyPDF advanced](https://ocrmypdf.readthedocs.io/en/latest/advanced.html)
- Debian ships ocrmypdf 16.7.0 (sources.debian.org lists 16.7.0+dfsg1-3), which predates all the 17.x changes above. — [sources.debian.org](https://sources.debian.org/src/ocrmypdf/16.7.0%2Bdfsg1-3/docs/plugins.rst)
- Paperless-ngx's current modes:
  - `auto` (default) skips documents with text.
  - `redo` OCRs all pages and replaces text layers; a document with forms may fail and fall back to the original text.
  - `force` rasterises.
  - `off` uses pdftotext only.
  - `ARCHIVE_FILE_GENERATION=auto` creates a PDF/A only for scanned or image documents.
  - `OCR_PAGES` limits OCR to the first N pages.
  - `OCR_MAX_IMAGE_PIXELS` skips OCR above twice the limit.
  - `OCR_LANGUAGE` defaults to `eng`, combined with `+`.
  — [paperless-ngx configuration.md](https://raw.githubusercontent.com/paperless-ngx/paperless-ngx/dev/docs/configuration.md)
- Handwriting: a vendor benchmark of 183 handwritten pages put Azure at 86.6%, Textract at 84.1% and Tesseract 5 at 13.1%. — [ScanPilot handwriting benchmark](https://www.scanpilot.ai/research/handwriting-ocr-benchmark/) (competing vendor; direction is credible, numbers less so)
- Tesseract takes its languages up front (`-l eng+deu`). Its OSD detects script and orientation, not language. Rotation sensitivity is tunable (Paperless default threshold 12). — [paperless config](https://raw.githubusercontent.com/paperless-ngx/paperless-ngx/dev/docs/configuration.md); [tessdoc](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html)
- PaddleOCR's PP-OCRv6 covers 50 languages in one model, and PP-OCRv5 multilingual covers 109. One multilingual model avoids per-document language declaration. — [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR)

### Inferences
- Engrafo's `--skip-text`, with pdftotext over the archive when the sidecar says "[OCR skipped on page(s) N]", is the standard mixed-document approach and matches Paperless's `auto`.
- What Engrafo lacks is a path for a born-digital-looking PDF whose text layer is garbage: bad CMaps, or poor prior OCR from a scanner. A professional pipeline detects that, for example from a low dictionary-word ratio or mojibake in the pdftotext output, and then uses `--redo-ocr`, or `--force-ocr` when the font maps are broken. Engrafo's `reprocessDocument` could offer that as an option.
- Debian's ocrmypdf 16.x misses fpdf2 (RTL, better word spacing in PDF.js previews) and the `auto` output type that keeps forms. Pinning a newer ocrmypdf from pip would get these, at the cost of leaving Debian packaging.
- Handwriting should be routed to the vision model, not to classical OCR.

### Gaps
- I did not research language-identification tools (for example lingua or fastText langid) used to choose Tesseract languages automatically. No source on professional practice for that was found.

## 6. Hosted OCR services (Google Document AI / Vision, AWS Textract, Azure Read / Document Intelligence) against Tesseract

### Takeaway
Hosted OCR is roughly 2× better than Tesseract on CER in independent tests of mixed documents. It is far better on handwriting and noisy scans, and returns per-word confidence, geometry, and layout, table and form key-value extraction. The big three cluster together on accuracy. Paperless-ngx now offers Azure as an optional remote OCR engine.

### Cited Findings
- arXiv 2610.25235 (Oct 2026) tested 315 pages across 9 document types in Arabic, English and French. Mean CER: Datalab 0.145, Azure Document Intelligence 0.145, Google Document AI 0.152 (no significant difference), Surya 0.199 (best self-hosted). Google Document AI produced good line boxes on 47 of 48 pages and Surya on 46. A search summary also reported Tesseract at 0.333 mean CER, but the abstract I fetched did not show Tesseract, so treat 0.333 as unverified. — [arXiv 2610.25235](https://arxiv.org/abs/2610.25235)
- A 2026 ScienceDirect study found Amazon Textract had the best character-level scores, with Azure close behind. It cites Hegghammer (2022), which found commercial services more noise-tolerant than Tesseract. — [ScienceDirect, IP&M 2026](https://www.sciencedirect.com/science/article/pii/S0306457326004383) (via search summary)
- A vendor-style blog reports English CER of 1.1% for Textract, 1.3% for Azure and 2.8% for Tesseract 5. — [fastocr.org](https://fastocr.org/blog/ocr-benchmarks-2026) (thin methodology)
- Azure returns a 0–1 confidence per word. Microsoft documents straight-through processing and human-review thresholds. — [Microsoft Learn](https://learn.microsoft.com/en-us/legal/cognitive-services/computer-vision/ocr-characteristics-and-limitations)
- Paperless-ngx added `PAPERLESS_REMOTE_OCR_ENGINE=azureai`, with an API key and endpoint, mode `always` or `workflow_only`, and an option to block internal endpoints. The remote engine is skipped when no archive is requested. — [paperless-ngx configuration.md](https://raw.githubusercontent.com/paperless-ngx/paperless-ngx/dev/docs/configuration.md)

### Inferences
- For Engrafo, a hosted OCR engine would be a "remote reader" much like the existing OpenAI-compatible vision step: replace text, keep ocrmypdf for the PDF/A. Paperless's design, with opt-in per workflow and a guard on internal endpoints, is a reasonable model if that is ever wanted. Sending personal documents to a cloud service conflicts with the self-hosted ethos, so it would be opt-in only.

### Gaps
- No primary-source per-page pricing was gathered for Textract, Document AI or Azure Read.
- No independent 2025–2026 head-to-head was found that includes Textract and Tesseract in one table on the same data.
