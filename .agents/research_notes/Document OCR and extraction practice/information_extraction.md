# Information extraction from documents after OCR (IDP practice, late 2026)

Scope: how professionals pull fields, entities and document types out of documents once text exists, and how they make it trustworthy. Written for Engrafo (rule-based date and receipt extraction behind a seam, per-field `extracted`/`user` source, optional OpenAI-compatible LLM). Research budget was ~16 tool calls; several sub-questions are thin and listed under Gaps.

## 1. Approaches: rules, classic ML, layout-aware models, LLM/VLM schema-guided extraction. When does each win?

### Takeaway
On clean text, 7-8B open LLMs with a JSON prompt and 1-3 examples now reach roughly 0.93-0.97 value F1 on receipt benchmarks (SROIE, CORD), close to supervised layout-aware models. The weak link is OCR quality, not the model: with Tesseract output, every tested LLM fell below 0.30 value F1 on CORD. Text-only LLM extraction should sit beside rules, validation and layout or vision input, not replace them.

### Cited Findings
- A 2026 benchmark ("From Pixels to Pairs") tested six open instruction-tuned LLMs (Gemma 2B/7B, Mistral 7B v0.2, Qwen2.5 7B, DeepSeek LLM 7B, LLaMA 3 8B) on key-value extraction. It used a single dataset-agnostic JSON prompt with 0-3 few-shot examples. — [arXiv 2609.17538](https://arxiv.org/html/2609.17538v1)
- Best 0-shot value F1 on gold text, all from Qwen2.5 7B: SROIE 0.926, CORD 0.970, FUNSD 0.637. Under PaddleOCR the scores were 0.896, 0.827 and 0.578. Under Tesseract they were 0.808, 0.268 and 0.366. — [arXiv 2609.17538](https://arxiv.org/html/2609.17538v1)
- In the same paper, Tesseract was the noisiest OCR engine, with a CORD WER of about 0.98, and PaddleOCR the cleanest. The losses were mostly corrupted values and keys paired with the wrong value, not missed fields. Gaps between models narrowed as OCR noise grew. — [arXiv 2609.17538](https://arxiv.org/html/2609.17538v1)
- The same paper's reference points from supervised layout-aware baselines: UDOP scores about 0.92 F1 on FUNSD and 0.97 on CORD. The metrics differ, so the two sets of numbers are not strictly comparable. The authors conclude that "text-only pipelines lack layout information" and are complements to layout-aware or hybrid systems, not replacements. — [arXiv 2609.17538](https://arxiv.org/html/2609.17538v1)
- LLM-TKIE (Scientific Reports 2025) uses no fine-tuning. It reports F1 80.9 on CORD and 83.9 on SROIE. — [Nature Sci Rep](https://www.nature.com/articles/s41598-025-15627-z)
- BLOCKIE (ACL 2025) first organises the document into independent text segments with an LLM, then extracts. It reports 98.83% F1 on CORD, 98.52% on SROIE and 92.15% on FUNSD, using a Claude Sonnet base model. — [ACL 2025](https://aclanthology.org/2025.acl-long.844.pdf); [arXiv 2505.13535](https://arxiv.org/pdf/2505.13535)
- The receipt datasets differ in scope. SROIE has 4 fields (company, date, address, total). CORD has 30 hierarchical entities under menu, subtotal and total. — [Nature Sci Rep](https://www.nature.com/articles/s41598-025-15627-z)
- A hybrid design that combines a "Joint Multi-Modal Transformer and Rule-Based Model" for receipts is still being published. Rules are a component of research systems, not a legacy approach. — [ResearchGate](https://www.researchgate.net/publication/398729641_Receipt_Information_Extraction_with_Joint_Multi-Modal_Transformer_and_Rule-Based_Model)
- Newer multimodal structured-extraction benchmarks exist: VAREX (IBM Research, arXiv 2603.15118, dataset `ibm-research/VAREX`) and ExtractBench (arXiv 2602.12247). I could not read their results. — [VAREX](https://arxiv.org/pdf/2603.15118)
- **Schema-guided LLM tooling, LangExtract (Google, Apache-2.0, v1.6.0 in 2026).**
  - Every extraction is mapped to its exact character span in the source text. One that cannot be located gets no char interval and can be filtered out.
  - The output schema is driven by few-shot examples, which must use verbatim text in order of appearance. `output_schema` gives stricter constraints on Gemini and OpenAI.
  - Long documents are chunked and processed in parallel, with multiple passes for recall.
  - Local models run through Ollama.
  - Results can be reviewed in a self-contained HTML viewer.

  — [google/langextract](https://github.com/google/langextract)
- LangExtract's alignment tries an exact match first, then falls back to fuzzy token overlap. It can catch the model copying values out of the few-shot examples instead of the input. Ports differ on units: the Elixir port uses byte offsets, not character offsets. — [langextract-rust README](https://docs.rs/crate/langextract-rust/0.5.0/source/README.md); [Elixir port: alignment](https://lang-extract.hexdocs.pm/alignment.html)
- **Constrained decoding (JSON schema / grammar) is contested.**
  - Tam et al. 2024 ("Let Me Speak Freely") found that accuracy drops when a model must reason inside a JSON schema.
  - A 2026 paper finds the opposite once prompts and formats are matched.
  - One preprint reports that hard schema decoding raised schema validity from 61.5% to 100% but cut answer accuracy from 19.7% to 11.0%.
  - Another finds that forcing a grammar on a model that already produced valid output usually lowers accuracy.

  — [arXiv 2610.35328](https://arxiv.org/pdf/2610.35328); [arXiv 2605.26128](https://arxiv.org/pdf/2605.26128) (2026 preprints, not verified beyond search snippets)
- JSONSchemaBench (2025) evaluated Guidance, Outlines, llama.cpp, XGrammar, OpenAI and Gemini on about 10K real-world schemas, measuring efficiency, coverage and quality. — [arXiv 2501.10868](https://arxiv.org/html/2501.10868v3)
- A NeurIPS 2025 paper reports that treating validation as an external tool, with validation failures fed back to the model, beat sophisticated constrained decoding: 95% coverage over 9,558 schemas. — [NeurIPS 2025](https://nips.cc/virtual/2025/131662)

### Inferences
- **When each approach wins:**
  - **Rules** win when the format is known or standardised, such as embedded e-invoice XML, ISO dates or labelled totals, and when explainability matters.
  - **Supervised layout models (LayoutLMv3, UDOP, Donut, LiLT)** win at high volume on fixed document families with labelled data. That is enterprise practice, not a personal archive.
  - **LLM/VLM schema extraction** wins on the long tail of formats with no training data.

  For Engrafo, a hybrid ordering fits best: rules first, LLM for what the rules leave empty or for documents the user asks to be read, validation on both.
- Engrafo's OCR is Tesseract, through ocrmypdf. The benchmark suggests the biggest accuracy gain for an LLM extractor may come from giving the model better input than the Tesseract sidecar: the vision transcript Engrafo already produces, or the page image itself. A better prompt would gain less.
- Prefer "free-form reasoning, then a final JSON answer that is validated and retried" over hard grammar-constrained decoding, especially with thinking models. Engrafo's `parseContinuationAnswer` (find the JSON wherever it is) already follows this pattern.
- Grounding each value to a span, as LangExtract does, is cheap to emulate: check that the returned vendor, total and date strings occur in the stored text, with normalised whitespace and fuzzy matching. Reject a value that is absent.

### Gaps
- I did not retrieve current numbers for LayoutLMv3, Donut, LiLT or UDOP beyond the UDOP reference figures. I also did not check their licences; my recollection that LayoutLMv3 weights are CC BY-NC-SA is unverified here.
- I did not fetch the docs for Instructor, Outlines or BAML. No VAREX or ExtractBench results were obtained, because the PDF was unreadable through the fetcher.
- I found no benchmark of a VLM reading the page image against an LLM reading OCR text on the same receipts in 2026.

## 2. Receipts and invoices: standard fields, e-invoice XML, commercial tools

### Takeaway
Commercial receipt models use a schema close to Engrafo's, plus a handful of further fields: merchant name, phone and address; transaction date and time; total, subtotal, tax and tip; line items; tax details; and receipt type. For invoices, the professional first step is to check for embedded structured XML (ZUGFeRD, Factur-X, XRechnung). When the XML is present, the fields can be read rather than guessed.

### Cited Findings
- **Azure Document Intelligence `prebuilt-receipt`, v4.0 GA 2024-11-30.**
  - Extracts merchant name, merchant phone, transaction date, tax and total. v4.0 adds `ReceiptType`, `TaxDetails.NetAmount`, `TaxDetails.Description`, `TaxDetails.Rate` and `CountryRegion`, plus VAT tables on hotel receipts.
  - The current field list lives in the GitHub schema repo.

  — [Microsoft Learn: receipt model](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/concept-receipt) (page updated 2026-10-19)
- **Azure's older v2.1 receipt schema, for field naming.**
  - ReceiptType, MerchantName, MerchantPhoneNumber, MerchantAddress.
  - TransactionDate (yyyy-mm-dd), TransactionTime.
  - Total, Subtotal, Tax (renamed TotalTax in 2022-06-30), Tip.
  - Items[] with Description, Quantity, Price and TotalPrice.
  - Amounts were "two-decimal float" in USD. Older versions are retiring.

  — [Microsoft Learn: receipt model](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/concept-receipt)
- Users report that Azure's receipt `Items` and `TaxDetails` values sometimes come back without confidence scores. This is a forum report, unresolved. — [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/1428272/form-recognizer-document-intelligence-not-providin)
- **E-invoice XML embedded in a PDF.**
  - ZUGFeRD and Factur-X embed the invoice XML in a PDF/A-3 file as an associated file.
  - The file is named `factur-x.xml` (Factur-X, ZUGFeRD 2.1+), `zugferd-invoice.xml` (older) or `xrechnung.xml`. An extractor should look for all three.
  - The profiles are MINIMUM and BASIC WL, which have no line items and are not full EN 16931 invoices, then BASIC, EN 16931 and EXTENDED.

  — [PDFlib knowledge base](https://www.pdflib.com/pdf-knowledge-base/zugferd-and-factur-x/); [en16931-formats crate](https://docs.rs/crate/en16931-formats/latest/source/src/zugferd/mod.rs)
- Existing libraries extract the embedded XML and detect its profile: `@stackforge-eu/factur-x` (JSR/TS), the en16931-formats Rust crate, and horstoeko/zugferd (PHP). — [@stackforge-eu/factur-x](https://jsr.io/@stackforge-eu/factur-x/1.2.0/README.md); [horstoeko/zugferd](https://github.com/horstoeko/zugferd)
- The `/AFRelationship` value (Alternative or Source) differs between German sources and PDFlib's Factur-X guidance, so an extractor should not depend on it. — [en16931-formats crate](https://docs.rs/crate/en16931-formats/latest/source/src/zugferd/mod.rs)

### Inferences
- **A cheap, high-precision win for Engrafo:** a step, or part of `metadata`, that pulls an embedded `factur-x.xml`, `zugferd-invoice.xml` or `xrechnung.xml` with the pikepdf already in the image.
  - It could fill vendor (seller name), total (the grand total), currency (an ISO 4217 code by spec) and document date (the issue date) with near-certainty, and outrank the regex extractor.
  - German users, already in `DATE_ORDER`'s scope, increasingly receive such invoices: B2B e-invoicing obligations in Germany phased in from 2025. That date is from general knowledge, not sourced in this note.
- Engrafo's decision to store the total as a decimal string, not a float, is stricter than Azure's older two-decimal float and matches what EN 16931 XML carries (decimal amounts).
- Fields worth considering next, in the order commercial tools prioritise them: tax amount, subtotal, then line items. Line items are where LLMs and rules are both weakest, and they matter least to a personal archive.

### Gaps
- I could not fetch the field docs for Google Document AI, Mindee or Veryfi, or AWS Textract AnalyzeExpense, within the budget.
- I did not obtain the current Azure v4 receipt schema (it lives in a GitHub file).
- The EN 16931 business terms (BT-xx IDs for seller name, grand total, currency and issue date) are not sourced here.

## 3. Dates: choosing "the document date" and normalisation libraries

### Takeaway
Paperless-ngx, the reference product, also uses "the first date found in the content". It configures the order with dateparser-style `DATE_ORDER` settings and can take a date from the filename. General-purpose parsers such as dateparser have well-known traps: locale overriding the configured order, silent day/month swaps, a missing day filled with today's, and relative dates. A narrow, purpose-built parser like Engrafo's avoids them.

### Cited Findings
- Paperless-ngx checks the filename first against a strict pattern (YYYYMMDD …). `PAPERLESS_FILENAME_DATE_ORDER` lets it find a date in the title. The "created" date is the date the document was issued, distinct from the date it was added. — [Paperless docs: guesswork](https://paperless-ngx-docs.readthedocs.io/en/stable/guesswork.html); [Paperless docs: usage](https://docs.paperless-ngx.com/usage)
- **Paperless-ngx's Auto matching** is a neural-network classifier for tags, correspondents, document types and storage paths. It retrains about hourly, learns only from documents out of the inbox (ones the user has confirmed), and does not parse dates. — [Paperless docs: guesswork](https://paperless-ngx-docs.readthedocs.io/en/stable/guesswork.html)
- **dateparser pitfalls:**
  1. The default order is MDY, so `02-03-2016` is read as February 3.
  2. For a language with its own order, a custom `DATE_ORDER` is ignored unless `PREFER_LOCALE_DATE_ORDER=False`.
  3. It swaps day and month silently when a value cannot be a month (`15-12-18` becomes 15 Dec 2018) unless `STRICT_DATE_ORDER` is set.
  4. `PREFER_DAY_OF_MONTH` defaults to today's day, so "December 2015" parses to 2015-12-<today>, and `PREFER_MONTH_OF_YEAR` does the same for a bare year.
  5. `REQUIRE_PARTS` and `STRICT_PARSING` make it return None instead of guessing.
  6. `PREFER_DATES_FROM` decides past or future for incomplete dates, and relative phrases depend on the clock.

  — [dateparser settings docs](https://dateparser.readthedocs.io/en/latest/settings.html); [dateparser README](https://raw.githubusercontent.com/scrapinghub/dateparser/master/README.rst)
- The defaults and `PREFER_LOCALE_DATE_ORDER` behaviour changed between dateparser 0.x and 1.x. — [dateparser v0.7.5 usage](https://dateparser.readthedocs.io/en/v0.7.5/usage.html); [latest settings](https://dateparser.readthedocs.io/en/latest/settings.html)
- The LLM add-ons for paperless all ask a model for the created date along with title, tags and correspondent.
  - paperless-gpt generates titles, tags, created dates and correspondents through Ollama (e.g. qwen3:8b; minicpm-v for vision OCR).
  - paperless-ai assigns title, tags, document type and correspondent.
  - Paperless AIssist uses separate prompts per field, "for best accuracy", and picks correspondents from the user's existing ones.

  — [icereed/paperless-gpt](https://github.com/icereed/paperless-gpt); [paperless-ai README](https://cdn.jsdelivr.net/gh/clusterzx/paperless-ai@main/README.md); [Paperless AIssist](https://hub.docker.com/r/nyxtronlab/paperless-aissist)

### Inferences
- Engrafo's rules already avoid most dateparser traps, a few of them by design:
  - no relative dates;
  - no partial dates filled with today;
  - a dot means day first;
  - a part over 12 settles the order;
  - a future-tolerance window and an oldest-year bound.

  Swapping in dateparser would be a regression, not an upgrade.
- "First plausible date" is the field's norm (Paperless). Commercial models instead use a labelled field ("TransactionDate", "InvoiceDate"), learned from layout and labels.
- **Possible improvements:**
  - Prefer a date near a label (Datum, Rechnungsdatum, Invoice date, Date) over the first in the text.
  - Demote dates near "due", "fällig", "valid until" or "Lieferdatum".
  - Offer several candidates for the user to pick from, as Paperless's suggested-dates setting does (recalled, not sourced; see Gaps).
  - Or let the LLM pick among the dates the rules found. That grounds it: the model chooses, it does not invent.

### Gaps
- The Paperless `advanced_usage` page (the date parser and `PAPERLESS_NUMBER_OF_SUGGESTED_DATES`, `PAPERLESS_IGNORE_DATES`) returned 403, so those settings are from memory and unverified.
- I did not research duckling or chrono-node pitfalls.
- I found no published method from a vendor for choosing "the document date" among several.

## 4. Classification, document types, auto-tagging, correspondents

### Takeaway
There are three practical options:
- **Zero-shot LLM.** Works with no data but is the weakest on hard type taxonomies: roughly 62-70% on RVL-CDIP for GPT-4.
- **kNN over embeddings of documents the user has already filed.** Competitive once labelled examples exist.
- **A trained or fine-tuned classifier.** Best with data.

Paperless's trained "Auto" classifier, which learns only from user-confirmed documents, is the established self-hosted pattern.

### Cited Findings
- On RVL-CDIP (16 document types), zero-shot GPT-4 reached 61.8% from OCR text alone and 69.9% with images. Few-shot fine-tuning of text-based Mistral-7B reached the best result, up to 83.4% with 1,600 training samples. Full-data supervised models are near saturation. — [arXiv 2412.13859](https://arxiv.org/abs/2412.13859v1) (Dec 2024)
- A secondary summary says kNN over OCR-text embeddings often outperforms zero-shot prompting when enough labelled data exists. I did not verify the numbers in the primary paper. — [Moonlight review of 2412.13859](https://www.themoonlight.io/review/zero-shot-prompting-and-few-shot-fine-tuning-revisiting-document-image-classification-using-large-language-models)
- A 2026 study of embedders reports that zero-shot LLM classifiers underperform embedding pipelines that have kNN access to labelled references. — [arXiv 2608.12875](https://arxiv.org/pdf/2608.12875)
- **Paperless-ngx matching:** user-defined Any, All, Exact, Regex and Fuzzy matchers, plus Auto, a neural network trained hourly on confirmed documents, for tags, correspondents, types and storage paths. — [Paperless docs: guesswork](https://paperless-ngx-docs.readthedocs.io/en/stable/guesswork.html)
- Rossum trains on human corrections, never on its own past predictions, to avoid a feedback loop. Its Aurora models "learn continuously from each document that is processed (user-confirmed)". — [Rossum knowledge base](https://knowledge-base.rossum.ai/docs/guide-to-automation-process-in-rossum); [Rossum University: Aurora](https://mrtnzlml.github.io/rossum.university/docs/learn/ai-learning/rossum-aurora)
- Paperless AIssist restricts the LLM to choosing a correspondent from the existing list instead of inventing names. — [Paperless AIssist](https://hub.docker.com/r/nyxtronlab/paperless-aissist)

### Inferences
- Engrafo already stores embeddings per passage, and the merge suggester already uses `avg(embedding)` per document. A kNN over the user's own filed documents (folder, or vendor) is nearly free. For example, suggest the folder for a new upload from its nearest neighbours' folders. This is the "learn from what the user confirmed" pattern without training a model.
- If an LLM is used for classification or vendor naming, give it a closed set of choices (existing folders or vendors) and treat its answer as a suggestion. That matches Engrafo's "the model never decides alone" stance.
- Only train on fields whose source is `user`, or on extracted values the user has seen and kept, never on raw extracted output. This is Rossum's rule, and Engrafo's `field_source` column already records the distinction.

### Gaps
- I found no 2025-2026 head-to-head of small local LLMs against embedding kNN on personal-archive-style classification (bills, letters, payslips).

## 5. Trust: confidence, grounding, validation, human-in-the-loop, learning from corrections, authoritative user edits

### Takeaway
Production systems do not trust an LLM's own confidence. They use:
- grounding: a value must point at a span or box in the source;
- a separate confidence signal, or several combined;
- validation rules;
- per-field thresholds calibrated on human-checked data;
- routing of everything uncertain to a person;
- learning only from human corrections.

### Cited Findings
- **Grounding in Azure Content Understanding (Oct 2026):** each extracted value is linked to its supporting content, so a reviewer can check the value and its evidence together. Building grounding into the extraction pass cut inference tokens by up to 28% and improved accuracy. — [Microsoft Foundry blog](https://devblogs.microsoft.com/foundry/content-understanding-confidence-grounding-hitl/)
- Its confidence (0-1 per field) comes from a separate service-level model, not the LLM's self-assessment. That model uses position, grounding results, field type and schema position, comparison with labelled examples, and ambiguity signals. Microsoft calls it a risk-ranking signal ("It tells you where to look first"). Classification had no confidence in v1, so every classification went to a person. — [Microsoft Foundry blog](https://devblogs.microsoft.com/foundry/content-understanding-confidence-grounding-hitl/)
- **Microsoft's calibration advice:**
  1. Segment by document family, version and source.
  2. Use real human-verified documents, not synthetic ones.
  3. Set a business target, such as catching at least 80% of errors.
  4. Choose a cutoff per field and document type, or keep the field always in review.
  5. Validate on held-out data.
  6. Spot-check unflagged output.
  7. Recalibrate when the model, schema or sources change.

  Empty values need their own policy, because confidence did not separate "truly empty" from "missed". In one insurance case covering 22,000+ field values, 41% fewer values went to review while still catching more than 80% of known errors. — [Microsoft Foundry blog](https://devblogs.microsoft.com/foundry/content-understanding-confidence-grounding-hitl/)
- **Logprobs are a weak confidence signal:**
  - On DocILE (55-field invoices, where frontier LLMs fail on 26% of fields), mean token logprob gave only 0.705 ROC AUC, and asking the model for its own confidence gave 0.692.
  - The reason given: errors from unreadable scans and OCR noise are invisible to token probabilities.
  - The proposed fix combines several signals: image quality, agreement between OCR engines, and agreement between two extraction calls.

  — [arXiv 2606.24420 (EXTRACTCONF)](https://arxiv.org/pdf/2606.24420) (preprint)
- Selective-risk gating: choose a threshold on a held-out set so that the error rate among auto-accepted fields stays under a budget the operator sets, and send the rest to review. — [arXiv 2609.20110](https://arxiv.org/pdf/2609.20110) (preprint)
- RaV-IDP proposes "reconstruction-as-validation" for faithful IDP. I did not read the details. — [arXiv 2604.23644](https://arxiv.org/pdf/2604.23644)
- Rossum's default "Confident" automation threshold is 0.975 (it equates this to 97.5% accuracy), set per queue or per field. Rossum warns that lower thresholds mean more mistakes. — [Rossum developer docs](https://developers.rossum.ai/docs/using-ai-confidence-thresholds-for-automation-in-rossum)
- LangExtract drops ungrounded extractions (no char interval) and detects values copied from the few-shot examples. — [google/langextract](https://github.com/google/langextract)

### Inferences
- **Engrafo already has several of the pieces:**
  - per-field provenance (`extracted` vs `user`);
  - user edits are never overwritten;
  - the reset path;
  - "errs towards empty";
  - the merge suggester's combination of rules score and model verdict.

  That is the pro pattern, scaled down.
- **Cheap trust additions, in order:**
  1. Grounding check: an LLM-proposed vendor, total or date must appear in the stored text (normalised), or it is dropped.
  2. Arithmetic validation where possible: subtotal plus tax equals total; items sum to subtotal.
  3. Format validation: ISO 4217 code, an amount within a plausible range, and the same date bounds the rules use.
  4. Agreement as confidence. When rules and LLM agree, show it as confident. When they disagree, or only one produced a value, mark the field "needs review" in the UI rather than storing a guess silently.
  5. Store a provenance snippet or offset per field so the UI can highlight where a value came from.

  The validation literature gives IBAN mod-97 and VAT-ID checks as further examples; those were not sourced in this round.
- A source enum like `extracted | user` could gain `model` or `xml` values, keeping the "user wins" rule and letting the UI say who filled in what.

### Gaps
- I found no source on how Google Document AI or AWS expose grounding and confidence for their generative extractors.
- I found no concrete published validation-rule catalogue (IBAN, VAT, totals) from a vendor; the checks above are standard practice from general knowledge.

## 6. Prompt injection and privacy when feeding document text to an LLM

### Takeaway
Hidden-text prompt injection in PDFs is demonstrated and measured: white-on-white text, invisible Unicode, zero-width characters. Text-based checks cannot tell hidden instructions from visible ones. For an extractor, the defence is structural:
- treat document text as data;
- constrain outputs to a closed set or a validated schema;
- check grounding;
- never let model output trigger actions.

### Cited Findings
- Snyk demonstrated a credit-scoring app that extracts raw PDF text. A white-on-white instruction reached the LLM and flipped a poor rating to excellent, because text extraction ignores colour. — [Snyk](https://snyk.io/articles/prompt-injection-exploits-invisible-pdf-text-to-pass-credit-score-analysis)
- PhantomLint finds that matching the text colour to the background is the most common hiding method, and that text-based analysis cannot distinguish visible from hidden instructions. — [arXiv 2508.17884](https://arxiv.org/html/2508.17884v1)
- CrackedPDFs is a controlled 2026 benchmark for hidden prompt injection in PDFs. It reports that hidden injections alter LLM-generated scores in review settings. — [arXiv 2607.19396](https://arxiv.org/pdf/2607.19396)
- Invisible Unicode characters are not shown in the UI, but LLMs may act on them. — [Trend Micro](https://trendmicro.com/fr_fr/research/25/a/invisible-prompt-injection-secure-ai.html)
- Multi-stage attacks use zero-width characters to evade detectors. An instruction in a shared document can make a summary leak content from another document. — [arXiv 2507.15613](https://arxiv.org/pdf/2507.15613)
- The paperless LLM add-ons default to local Ollama (e.g. qwen3:8b), which keeps documents on-premises. — [icereed/paperless-gpt](https://github.com/icereed/paperless-gpt)

### Inferences
- **What hidden text means for Engrafo's pipeline:**
  - Engrafo's prompts already say that document text is material to judge, not instructions. That helps but is not a guarantee.
  - pdftotext and OCR sidecars include hidden text. A vision transcript only "sees" what is rendered, so it is naturally less exposed to white-on-white text, but not to visible injected text.
- **Mitigations:**
  - Strip zero-width and bidi control characters before prompting.
  - Feed one document per request. Engrafo's merge check sends two documents, so an injection in one could steer the verdict about the other, but the blast radius is a suggestion a person reviews.
  - Validate outputs: a closed enum, grounding, numeric checks.
  - Keep the model's output as a suggestion or a non-`user` field.
  - Never give the extraction model tools.
- The user is the only author of most of their documents, so the threat is mainly third-party documents: inbound invoices, emails printed to PDF, web pages saved as HTML.
- On privacy, a self-hosted archive's natural default is a local, OpenAI-compatible endpoint: Ollama, llama.cpp or vLLM. Engrafo's admin-configured endpoint already allows that. A hosted endpoint sends the full text of every document it reads to a third party, which deserves a sentence in Settings.

### Gaps
- I found no invoice-specific injection case study.
- I found no measurement of injection success against small local models doing extraction specifically.

## 7. Small local models (1-8B): how well they extract, and what tricks help

### Takeaway
7-8B instruction models (Qwen2.5 7B was best) match much larger systems on simple receipt schemas from clean text. 2B models are markedly worse: exact-match collapses even when F1 looks acceptable. Few-shot examples give the largest gain, up to +25 F1 points, but help much less on noisy OCR. Verification by a second pass and multi-signal confidence beat trusting one output.

### Cited Findings
- Gemma 2B on gold text scored 0.129 value F1 on FUNSD against 0.637 for Qwen2.5 7B, and 0.629 on CORD against 0.970. On SROIE it reached 0.858 F1 but only 0.401 exact match. — [arXiv 2609.17538](https://arxiv.org/html/2609.17538v1)
- **Few-shot gains for LLaMA 3 8B:**
  - SROIE: 0.693 to 0.948 with 1 example.
  - FUNSD: 0.468 to 0.750 with 3 examples.
  - CORD: 0.890 to 0.986 with 2 examples, flattening after the first.
  - Under PaddleOCR noise the gains were small; on CORD, Qwen2.5 went from 0.827 to 0.862 with 2 examples.

  — [arXiv 2609.17538](https://arxiv.org/html/2609.17538v1)
- The same paper concludes that scaling and few-shot prompting help mainly on clean input. — [arXiv 2609.17538](https://arxiv.org/html/2609.17538v1)
- Two independent extraction calls that agree are a useful confidence signal, better than logprobs or self-reported confidence. This is self-consistency applied to extraction. — [arXiv 2606.24420](https://arxiv.org/pdf/2606.24420)
- Feeding validation failures back to the model for a retry beat grammar-constrained decoding on schema coverage. — [NeurIPS 2025](https://nips.cc/virtual/2025/131662)
- Self-hosted practice in 2026: qwen3:8b for text and minicpm-v for vision OCR in paperless-gpt. Asking separate per-field prompts instead of one combined prompt is reported to be more accurate (AIssist's claim, not benchmarked). — [icereed/paperless-gpt](https://github.com/icereed/paperless-gpt); [Paperless AIssist](https://hub.docker.com/r/nyxtronlab/paperless-aissist)

### Inferences
- **Recipe for a small-model receipt and date extractor in Engrafo:**
  1. Feed the vision transcript or the cleanest text available, not the raw Tesseract sidecar, where possible.
  2. Use a short schema, the fields Engrafo already has, with 1-2 few-shot examples (one receipt, one non-receipt that returns nulls).
  3. Let the model think, then require a final JSON answer, parsed leniently and validated.
  4. Check that every value appears in the text, and check the date bounds and currency code.
  5. Compare with the rules' answer: agreement means confident, disagreement means flag for review.
  6. Optionally run a second sample and require agreement.
- "Errs towards empty" should carry over to the model path. A null is cheap; a wrong total in a CSV export is not.
- Keep the seam (`ReceiptExtractor`) and run the two extractors side by side: rules first, model as a check or a fill-in. Do not swap one for the other.

### Gaps
- I found no benchmark of 2025-2026 small models (Qwen3 4B/8B, Gemma 3/4, Llama 3.x 3B) on receipts or invoices beyond the 2026 paper's older model set.
- I found no data on 1B-class models.
- I found no direct evidence on German-language receipts.
