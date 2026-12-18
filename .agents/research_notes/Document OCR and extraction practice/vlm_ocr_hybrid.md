# VLM OCR and hybrid OCR+VLM document pipelines (as of 2026-12-15)

Scope note: about 16 searches and fetches. Primary sources fetched in full: the LlamaIndex failure-modes post, the Reducto repetition-detection post, the Hugging Face "open OCR models" blog, the dev.to Tesseract-vs-VLM routing post and the CodeSOTA OmniDocBench page. Other claims come from search-result summaries of papers and model cards and are marked "(search summary)" where I did not open the page. Benchmark numbers from secondary aggregators disagree with each other, and that is recorded below.

## 1. Which models lead for document OCR / page-to-Markdown, and what hardware they need

### Takeaway
Small, OCR-specialised open-weight models (0.9B–9B) now match or beat frontier hosted APIs on the public benchmarks. On OmniDocBench the PaddleOCR-VL line (0.9B), MinerU 2.5, GLM-OCR and DeepSeek-OCR 2 are at the top. On the English olmOCR-Bench, Chandra (9B) and olmOCR 2 (7B) lead. The top OmniDocBench scores are within a point or two of each other, the benchmark is close to saturated, and aggregators report different numbers for the same model. The usual advice is to test on your own documents.

### Cited findings
**OmniDocBench (layout-aware page parsing, Chinese and English; composite of text edit distance, table TEDS and formula CDM)**
- CodeSOTA leaderboard (updated 2026-05-21). Composites: GLM-OCR 94.62, PaddleOCR-VL-1.5 94.50, Qianfan-OCR 93.12, PaddleOCR-VL 0.9B 92.86, DeepSeek-OCR 2 91.09 (v1.5), MinerU 2.5 90.67 (v1.5), Gemini 3 Pro 90.33, Qwen3-VL-235B 89.15, dots.ocr-3B 88.41, Gemini 2.5 Pro 88.03, DeepSeek-OCR 86.46, MinerU2-VLM 85.56, olmOCR-7B 81.79, Mistral OCR 3 79.75, GPT-4o 75.02. Caveats from the page itself: rows mix benchmark versions and metric definitions, some rows are English-only splits, most rows are unverified, and its row counts contradict each other (60 vs 47 vs 40) — [CodeSOTA OmniDocBench](https://www.codesota.com/ocr/benchmark/omnidocbench)
- Newer v1.6 figures (search summary of secondary sites): PaddleOCR-VL-1.6 96.34 (released with PaddleOCR 3.6.0, 2026-05-28), MinerU2.5-Pro 95.75, dots.ocr 90.77, DeepSeek-OCR 2 90.25 (Apache 2.0, arXiv 2601.20552). One aggregator puts OXR-1.0 (97.03), TeleOCR (96.91), OvisOCR2 (96.47) and MiniCPM-OCR 1.0 (96.44) above PaddleOCR-VL-1.6. Another aggregator lists TeleOCR and OvisOCR2 but not OXR-1.0 or MiniCPM-OCR. I could not confirm this against the official leaderboard — [Roboflow](https://roboflow.com/blog/best-open-source-ocr-models); [OCRRouter](https://ocrrouter.ai/blog/best-ocr-model); [PaddleOCR-VL-1.5 paper](https://arxiv.org/pdf/2601.21957)
- Real5-OmniDocBench (photos of real documents) ranks them differently: MiniCPM-OCR-1.0 93.7 and PaddleOCR-VL-1.6 93.2 (search summary) — [Benchmark Almanac](https://www.benchmarkalmanac.com/benchmarks/real5-omnidocbench/)

**olmOCR-Bench (English, binary unit tests per page)**
- olmOCR 2 (olmOCR-2-7B-1025): 82.4 ± 1.1. Chandra v0.1: 83.1 ± 0.9. Nanonets-OCR2-3B: 69.5 ± 1.1. Nanonets-OCR-s: 64.5 — [olmOCR 2 paper](https://arxiv.org/pdf/2510.19817)
- HF blog table: Chandra 9B 83.1, olmOCR-2 8B 82.3, dots.ocr 3B 79.1, DeepSeek-OCR 3B 75.4 — [HF blog: Supercharge your OCR pipelines with open models](https://github.com/huggingface/blog/blob/main/ocr-open-models.md)
- chandra-ocr-2: 85.8–85.9 as reported. An independent rerun in the OCRia-1 report, with pages rendered at 1,288 px, got 81.2, so the rendering resolution moves the score by several points (search summary) — [benchmarklist](https://benchmarklist.com/benchmarks/olmocr_bench/); [OCRia-1 report](https://arxiv.org/pdf/2611.00092)
- olmOCR 2 is trained with RL against binary unit-test rewards on synthetic documents. Its largest gains are on math, tables and multi-column layouts. It is English-only — [arXiv 2510.19817 abstract](https://arxiv.org/abs/2510.19817)

**Model sizes, output formats and licences (HF blog)**
- Nanonets-OCR2-3B (4B; Markdown with semantic tags and HTML tables; licence unclear). PaddleOCR-VL 0.9B (Markdown, JSON and HTML tables; 109 languages). dots.ocr 3B (Markdown and JSON). olmOCR-2 8B (Markdown, HTML and LaTeX; English). Granite-Docling 258M (DocTags). DeepSeek-OCR 3B (Markdown and HTML; about 100 languages). Chandra 9B (Markdown, HTML and JSON; 40+ languages; OpenRAIL). Qwen3-VL (general-purpose; any format, but has no single OCR prompt and needs prompt experimentation) — [HF blog](https://github.com/huggingface/blog/blob/main/ocr-open-models.md)
- PaddleOCR-VL is a NaViT encoder with an ERNIE-4.5-0.3B decoder, about 0.9B in total, with task prompts for text, formula, table, chart, seal and spotting (search summary of community GGUF cards) — [GGUF card](https://huggingface.co/SanjeevSOLANKI/PaddleOCR-VL-1.6-GGUF)
- GOT-OCR 2.0 is 580M and runs in about 4 GB of VRAM (Markdown/LaTeX). dots.ocr is described as "small enough for a single consumer GPU" and returns per-block pixel bounding boxes (search summary) — [pdf_ocr_vlm docs](https://pub.dev/documentation/pdf_ocr_vlm/latest/)

**Hosted APIs**
- On the CodeSOTA composite, Gemini 3 Pro (90.33) and Gemini 2.5 Pro (88.03) are behind the best small open models, and Mistral OCR 3 (79.75) and GPT-4o (75.02) are further behind — [CodeSOTA](https://www.codesota.com/ocr/benchmark/omnidocbench)
- Hosted APIs add failure modes of their own: recitation/copyright filters stop transcription mid-page (`finish_reason: content_filter`, Gemini `RECITATION`), and providers may still bill for blocked calls — [LlamaIndex](https://www.llamaindex.ai/blog/engineering-insights-failure-modes-that-break-vlm-powered-ocr-in-production)
- One write-up says VLM vendor scores often measure end-to-end field extraction, not raw transcription, which overstates OCR accuracy — [dev.to](https://dev.to/gabrielanhaia/vision-models-for-ocr-when-they-beat-tesseract-and-when-they-dont-54a6)

### Inferences
- For a self-hoster, the realistic candidates are PaddleOCR-VL-1.5/1.6 (0.9B, runs on CPU or a small GPU), GLM-OCR, dots.ocr (3B, with boxes), DeepSeek-OCR 2, olmOCR 2 (7B, English) and Chandra 2 (9B). A general Qwen3-VL 8B is the fallback when the endpoint is a general chat server.
- A one-to-two-point difference on OmniDocBench is noise for an archive of receipts and letters. What decides the choice is language coverage, licence and whether the model runs on the user's existing endpoint (llama.cpp / LM Studio / vLLM).

### Gaps
- I could not open the official OmniDocBench leaderboard to confirm the v1.6 ordering (OXR-1.0, TeleOCR, MiniCPM-OCR). The figures come from secondary aggregators that disagree with each other.
- OCRBench v2 scores for these models were not found within the budget.
- I found no verified VRAM figures per quantisation. The community GGUF cards' numbers are unverified.

## 2. Hybrid patterns: how OCR and VLM are combined

### Takeaway
Practitioners use four patterns. (a) olmOCR's "document anchoring": the PDF's own text and coordinates go into the prompt next to the image. (b) Confidence gating: Tesseract first, and the VLM only for pages with low confidence or little text. (c) A layout model followed by a VLM on each cropped region (PaddleOCR-VL, MinerU). (d) A VLM as corrector, given both the image and the OCR text. Gating is recommended mostly on cost grounds. OCR-conditioned correction and layout-then-region recognition are recommended on accuracy grounds.

### Cited findings
- **Document anchoring (olmOCR v1).** It extracts the coordinates of salient page elements (text blocks, images) and the raw text from the PDF binary (PyPDF), puts them in the prompt, and gives that with the rasterised page (Poppler). Putting the fixed text first in the prompt matched training and allowed prefix caching. Switching the structured output from JSON to YAML "dramatically" reduced retries — [olmOCR paper](https://arxiv.org/pdf/2502.18443) (search summary of paper text)
- The HF blog says modern models use layout "anchors" (often bounding boxes) for grounding, which "helps reduce hallucination" — [HF blog](https://github.com/huggingface/blog/blob/main/ocr-open-models.md)
- **Layout model plus a VLM per region (PaddleOCR-VL).** The pipeline runs layout detection (PP-DocLayoutV2, which also predicts reading order; V3 for 1.5/1.6; V4 for 1.8), crops each region, and sends it to the 0.9B VLM with a prompt for its type, then reassembles the page. Layout runs in PaddleOCR even when the VLM is served by llama.cpp (search summary) — [PaddleX docs](https://paddlepaddle.github.io/PaddleX/3.8/en/pipeline_usage/tutorials/ocr_pipelines/PaddleOCR-VL.html); [PaddleOCR-VL paper](https://arxiv.org/html/2510.14528v3); [vLLM recipe](https://recipes.vllm.ai/PaddlePaddle/PaddleOCR-VL-1.6)
- **Confidence gating (dev.to, 2026).** Run Tesseract with per-word confidence and route to the VLM when mean confidence is under a floor (`CONFIDENCE_FLOOR = 70`; most teams land at 60–75) or the page has fewer than `MIN_CHARS = 40` non-whitespace characters. Clean print averages in the 90s; faded thermal receipts drop into the 40s. For mixed pages, run Tesseract per layout region so a clean half does not hide an unreadable half. Choose the floor by comparing confidence with human-judged correctness on a few hundred pages. Pure VLM is only worth it for workloads that are almost all receipts or handwriting — [dev.to](https://dev.to/gabrielanhaia/vision-models-for-ocr-when-they-beat-tesseract-and-when-they-dont-54a6)
- The same post: "Confidence and correctness are not the same thing." Tesseract has reported 80 confidence for "OOO OOO" where the line read "100,00", and 90 confidence while missing most of a page. The mitigation is a shadow check: send a small random share of high-confidence pages to the VLM and log disagreements — [dev.to](https://dev.to/gabrielanhaia/vision-models-for-ocr-when-they-beat-tesseract-and-when-they-dont-54a6)
- An open-source MCP tool (vlm-ocr) escalates when mean word confidence is under 80 or the page is a dense numeric table. It trusts Tesseract's orientation only above confidence 5, and reads each page twice, reporting only where the two reads disagree, because VLMs produce plausible but wrong numbers (search summary) — [glama vlm-ocr](https://glama.ai/mcp/servers/mhassan0011/vlm-ocr-mcp)
- **VLM as corrector.** An Arabic-manuscript study found that an OCR-conditioned VLM (given the image and the Tesseract text) is a useful corrector, and recommends a small annotated probe of the target collection before choosing a pipeline. A historical-document study reports about a 77.5% relative CER reduction from full Qwen3-VL correction over Tesseract alone (search summary) — [arXiv 2608.22366](https://arxiv.org/pdf/2608.22366)
- Preprocessing can lower Tesseract's confidence while raising accuracy, so confidence is an imperfect gate (search summary) — [arXiv 2604.25176](https://arxiv.org/pdf/2604.25176)
- **Model-checks-model.** MiniCPM-OCR is reported to ship a parser together with a verifier model that checks its output (search summary; the article returned 403) — [SitePoint](https://www.sitepoint.com/minicpm-ocr-parser-and-verifier/)
- Cost of a VLM on every page: about 2,000 input tokens for a 1500×1000 image on Claude Sonnet 4.5, roughly 1¢ per page with output. At 1M pages/month that is about $10k for pure VLM and about $2.5k for a 75/25 hybrid — [dev.to](https://dev.to/gabrielanhaia/vision-models-for-ocr-when-they-beat-tesseract-and-when-they-dont-54a6)

### Inferences
- Engrafo's design is "VLM replaces OCR text wholesale, on request or automatically". It uses none of the four patterns above:
  - Anchoring would be cheap. Engrafo already has the pdftotext/OCR sidecar text for each page and could send it as a hint. That would also give it a page-level disagreement signal for free.
  - Confidence gating would need Tesseract's word confidences. ocrmypdf's `--sidecar` has none, so this would need hOCR/TSV output or a separate Tesseract pass.
  - A diff between OCR text and VLM text, especially of numbers and dates, is the cheapest hallucination check available, because both texts already exist in the run.
- Engrafo keeps ocrmypdf's PDF/A as the archive, so a VLM transcript that only replaces the search text matches how practitioners split the work: classical OCR keeps the text layer with coordinates, and the VLM supplies better reading-order text.

### Gaps
- I found no published head-to-head of the four hybrid patterns on the same corpus. The recommendations are per-team and per-workload.
- olmOCR 2's use of anchoring: the abstract does not mention it. I could not confirm whether olmOCR 2 still sends the PDF text layer in the prompt.

## 3. Failure modes and how they are detected and mitigated

### Takeaway
The main production failures are repetition loops (worse on thinking models and at low temperature), invented content (plausible numbers, invented table rows), blank or skipped pages, and recitation/safety cut-offs on hosted APIs. The mature mitigations are: detect repetition while the model is generating rather than relying on the token cap; retry with a raised temperature (olmOCR's schedule) or route to another model or pipeline; keep repetition penalties low or off, because they damage faithful transcription; and validate against a second read or against OCR text.

### Cited findings
- **Repetition loops.** The model feeds on its own output and "rarely stops on its own", running to `finish_reason: length` / `MAX_TOKENS`. Always-on thinking models "made this worse". One token can encode 50+ spaces. Mitigations: hard caps on time and tokens, terminating the stream when repetition is detected, collapsing whitespace with regex, falling back to another model, and retrying at a different temperature. **Presence/frequency/repetition penalties were considered and rejected** because they conflict with faithful transcription of content that really does repeat (LlamaIndex, 2026-04-08) — [LlamaIndex](https://www.llamaindex.ai/blog/engineering-insights-failure-modes-that-break-vlm-powered-ocr-in-production)
- **Detection in the inference engine (Reducto, 2026-09-04).** vLLM's exact token-pattern detector (`min_pattern_size`, `max_pattern_size`, `min_count`). Over 40,000 pages at a 32,768-token cap, 204 looped. The best conservative policy had 100% precision and 98.0% recall and stopped at a median of token 1,813, saving a median of about 31k tokens. A fixed 8,192-token cap would have flagged 219 pages, 15 of them (6.8%) valid dense pages, so detection lets the budget stay large. Missed cases were long-period repeats (a 936-token table section four times) and counters that increment. Reducto added an adaptive `min_count` and a custom detector, reaching 99.87% precision with 2 false positives on 25k pages; the custom detector needs a vLLM logits processor, which is incompatible with MTP. On detection: route to another pipeline, or retry with a different sampling strategy such as olmOCR 2's dynamic temperature — [Reducto](https://reducto.ai/engineering/posts/reliable-repetition-detection-for-small-vlms/)
- **olmOCR temperature schedule.** Lower temperature was more accurate but looped more, so it starts at 0.1 and raises to 0.2, 0.3 … up to 0.8 on retry. olmOCR v1's default was 0.8 (search summary of paper) — [olmOCR paper](https://arxiv.org/pdf/2502.18443)
- **Repetition penalty causes hallucination.** GLM-OCR lowered its default `repetition_penalty` from 1.1 to 1.05 because 1.1 produced a spurious table row. Some suppression was kept for loops (search summary) — [GLM-OCR PR #244](https://github.com/zai-org/GLM-OCR/pull/244)
- **Prompt mismatch causes loops.** WeKnora drove an OCR-specialised model with a 798-character general prompt. Switching to the model's short OCR prompt and truncating sustained repetition cut the output from 55,620 to 1,799 characters (search summary) — [WeKnora #4242](https://github.com/Tencent/WeKnora/issues/4242)
- Training-side: LightOnOCR added blank-page examples and filtered loops out of its training data (search summary) — [LightOnOCR](https://arxiv.org/html/2601.14251v2)
- Confidence filtering: the Beam report flags loops with a logistic regression over text and structure features, and drops pages whose mean document-level confidence is under 0.8 (search summary) — [Beam report](https://arxiv.org/pdf/2611.26358)
- **Numbers and dates.** VLMs "fail silently" with plausible but wrong numbers. The mitigation is two reads and a report of the disagreements (search summary) — [vlm-ocr](https://glama.ai/mcp/servers/mhassan0011/vlm-ocr-mcp)
- **Prompt injection through document text.** Visual prompt injection is an active 2026 research area. In one study, OCR-based defences with a "sandwich" prompt cut attack success to 21%, 6% and 5% on three models, while filtering the OCR output was less effective. Instructions hidden in images, legible to models and not to people, work better against larger models. VisualLeakBench (March 2026) tests OCR injection. Backdoored OCR models can emit text chosen by the attacker (all search summaries) — [arXiv 2609.04533](https://arxiv.org/pdf/2609.04533); [arXiv 2510.09849](https://arxiv.org/pdf/2510.09849v1); [VisualLeakBench](https://arxiv.org/pdf/2603.13385); [arXiv 2611.27425](https://arxiv.org/pdf/2611.27425)
- **Resolution.** Rendering resolution changes benchmark results: chandra-ocr-2 scored 85.8 as reported and 81.2 in a rerun at 1,288 px (search summary) — [OCRia-1](https://arxiv.org/pdf/2611.00092)

### Inferences
- Engrafo's checks (reply hits the limit → reject, every page blank → reject, all or nothing) match the field. Two points diverge from practice:
  1. Engrafo exposes repeat, presence and frequency penalties and defaults to temperature 0.6. Practitioners keep penalties at about 1.05 or off (LlamaIndex rejected them; GLM-OCR found 1.1 invented rows). OCR-specialised models are run at temperature 0 or low, and the temperature is raised only on retry. Engrafo's 0.6 is a reasonable answer for general thinking models; for OCR-specific models it is likely higher than they were tuned for.
  2. Engrafo fails the run when a page hits the limit. The professional pattern is to retry that page with a raised temperature and/or fall back (to the OCR text, or another model), not to give up. Engrafo already falls back to the OCR text on automatic runs, which is the "route to a pipeline very unlikely to fail" option.
- Loop detection while generating is available server-side (vLLM's detector). Over an OpenAI-compatible endpoint Engrafo could approximate it by streaming and checking for a repeated n-gram tail, stopping early instead of waiting for `max_tokens`.
- A loop in a dense table that never quite repeats (incrementing counters) slips past exact detectors. The token cap is still the backstop.
- Injection risk to Engrafo is low: the transcript is stored text, not acted on. It matters where that text is later fed into other prompts (merge-suggestion checks, title suggestions), which Engrafo already frames as "material, not instructions" — that is the sandwich approach.

### Gaps
- I found no source with numbers on how often digits or dates are silently changed by current OCR VLMs. Practitioners agree it happens but publish no rates.
- Using logprobs as per-token confidence for VLM OCR: not found within the budget.

## 4. Serving in practice: vLLM, llama.cpp, Ollama, LM Studio; resolution, token cost and throughput

### Takeaway
vLLM is the reference server for the OCR models (recipes exist for PaddleOCR-VL and Qwen3-VL), and SGLang and Transformers also work. llama.cpp supports PaddleOCR-VL (from about February 2026) and Qwen-VL through GGUF plus an `mmproj` file. Ollama's handling of vision is reported as patchier. The image-token budget (`max_pixels`) is the main cost and speed lever, and runtimes often ship much larger defaults than the vendors recommend.

### Cited findings
- Local serving: `vllm serve` with an OpenAI-compatible client, Transformers `AutoModelForImageTextToText`, or MLX-VLM on Apple Silicon. Quantised versions exist. Cost: olmOCR-2 about $178 per million pages on an H100 at $2.69/h. DeepSeek-OCR handles 200k+ pages/day on one A100-40GB — [HF blog](https://github.com/huggingface/blog/blob/main/ocr-open-models.md)
- olmOCR v1: under $190 per million pages (v1 paper), $176 (v2 paper), about 1/32 of the GPT-4o API cost (search summary) — [olmOCR paper](https://arxiv.org/pdf/2502.18443)
- PaddleOCR-VL in llama.cpp: a language-model GGUF plus a separate mmproj, run with llama-server at `--temp 0`. PaddleOCR 3.6+ can call a llama.cpp server as a backend, but layout detection stays in PaddleOCR. Merged as of llama.cpp build b8110 (2026-02-19) (search summary) — [PaddleOCR-VL-1.5 GGUF README](https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.5-GGUF/blob/main/README.md); [InsiderLLM](https://insiderllm.com/guides/paddleocr-vl-local-document-ocr/)
- Ollama: one guide says it does not wire up the separate mmproj vision sidecar for some models, so it recommends llama.cpp or LM Studio for image input. GLM-OCR on Ollama needs a 640-pixel image cap. Qwen3-VL:8B under Ollama was reported better than Tesseract (anecdotal, search summary) — [local-llm-pdf-ocr](https://github.com/ahnafnafee/local-llm-pdf-ocr); [InsiderLLM vision models](https://insiderllm.com/guides/vision-models-locally/)
- Token budget: Qwen-VL `max_pixels` scales the image down until it fits. Alibaba's example is 32×32×8192. A third-party post says image tokens ≈ max_pixels / patch² (28² on Qwen2.5-VL, 32 on Qwen3-VL), that the vendor's guidance is ≤1,280 tokens, and that many runtimes silently ship 16,384 (unofficial; verify the divisor) — [Alibaba Qwen-OCR docs](https://help.aliyun.com/en/model-studio/qwen-vl-ocr); [dev.to max_pixels](https://dev.to/nivdvir/maxpixels-is-a-token-budget-in-disguise-and-the-right-cap-depends-on-the-size-of-what-youre-l0c)
- Throughput on a consumer GPU (vendor marketing, older model): Qwen2.5-VL on an RTX 4090 with vLLM 0.6.4 takes about 180 ms to encode an 896 px image and decodes at about 150 tok/s, which the vendor claims is over 1,000 docs/hour (search summary) — [gigagpu](https://gigagpu.com/?p=34185)
- Structured output: olmOCR found YAML front matter more reliable than JSON for its per-page metadata (fewer retries) (search summary) — [olmOCR paper](https://arxiv.org/pdf/2502.18443)

### Inferences
- A US-letter page at 200 DPI is about 1700×2200 px (about 3.7 MP). Unless the server caps it, a Qwen-family model would spend several thousand image tokens on it. Engrafo's `detail: low` (512×512) makes it fast but loses fine print, as Engrafo already documents. An explicit pixel or token cap near what the model was trained on (often about 1,000–1,600 px on the long side for OCR models) sits between the two.
- CPU-only self-hosters: PaddleOCR-VL 0.9B through llama.cpp is the realistic VLM. Anything 7B+ is a GPU job.

### Gaps
- I found no trustworthy pages-per-minute figures for Qwen3-VL or the OCR-specialised models on consumer GPUs or CPU.
- I did not verify JSON-schema / grammar-constrained decoding support per model (vLLM guided decoding and llama.cpp GBNF exist in general). The OCR models are normally run with their own fixed prompt and free-text output.

## 5. Output formats, and whether coordinates matter

### Takeaway
Markdown is the default for LLM and RAG use. HTML is used when tables must keep merged cells. DocTags (Docling) is used for faithful reconstruction. JSON is used for tables, charts and extracted fields, not whole pages. Bounding boxes matter mainly for (a) building an invisible searchable text layer over the scan and (b) highlighting and citation. Pipelines that keep a classical OCR text layer usually do not need the VLM to emit boxes.

### Cited findings
- Formats: DocTags (XML-like, Docling models, for digital reconstruction). HTML (keeps structure and hierarchy). Markdown (most readable, but cannot represent split or merged-column tables; best for LLM input). JSON (for tables and charts, programmatic use). The HF blog recommends Markdown with image captions for LLM/Q&A and DocTags/HTML for reconstruction — [HF blog](https://github.com/huggingface/blog/blob/main/ocr-open-models.md)
- For document Q&A, the HF blog suggests sending the page image straight to a VLM rather than converting to text first, because conversion loses layout and chart context — [HF blog](https://github.com/huggingface/blog/blob/main/ocr-open-models.md)
- Searchable layer from a VLM: pdf_ocr_vlm writes each recognised word as invisible text (render mode 3) over the scan, using the model's pixel bounding boxes. The default is dots.ocr because it returns clean per-block boxes. Box quality from Qwen3-VL, DeepSeek-OCR and GLM-OCR "varies" (search summary) — [pdf_ocr_vlm](https://pub.dev/documentation/pdf_ocr_vlm/latest/)
- PaddleOCR-VL's layout stage gives region boxes and reading order. PaddleOCR-VL also has a "spotting" task prompt (text with location) (search summary) — [PaddleX docs](https://paddlepaddle.github.io/PaddleX/3.8/en/pipeline_usage/tutorials/ocr_pipelines/PaddleOCR-VL.html); [GGUF card](https://huggingface.co/EstevaoNaval/PaddleOCR-VL-1.6-GGUF)

### Inferences
- Engrafo's split (ocrmypdf owns the PDF/A text layer with coordinates; the VLM supplies plain text or Markdown for search, display and chunking) avoids needing boxes from the VLM. The cost is that the PDF's selectable text and the searchable text can disagree. Highlighting a search hit on the page image would have to use the OCR layer's coordinates, not the VLM's.
- Engrafo's instruction for Markdown tables, rather than HTML, is a known trade-off: Markdown cannot express merged cells.

### Gaps
- I found no source measuring whether box-level grounding improves retrieval quality in a personal-archive setting.
- I found no ocrmypdf plugin that uses a VLM to produce the text layer (the search found only the Dart package).
