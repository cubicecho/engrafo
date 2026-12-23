# File types and OCR

How each kind of upload becomes text: OCR, PDFs with a text layer, EPUB, Markdown, CSV,
HTML, images and text encodings: `server/src/pipeline/` and `server/src/pipeline/steps/`.

## The OCR integration test only really runs in the image

Any new `apt` dependency belongs in both Docker stages; see [traps](../traps.md).

## OCR being *enabled* and OCR being *available* are different questions

`ocrEnabled()` reads the env var; `detectOcr()` asks whether `ocrmypdf` is on the PATH,
once, at boot. A missing binary is reported as "OCR unavailable" — the upload form
disables its toggle and says why — rather than as every document failing. The Docker image
ships the binary; a dev server on a bare host usually does not.

## The OCR flags are Paperless's

`--skip-text` (a born-digital PDF keeps its own text layer), `--rotate-pages`, `--deskew`,
`--output-type pdfa`, `--color-conversion-strategy RGB` (PDF/A refuses some colour spaces,
and without it ocrmypdf fails the run with ColorConversionNeededError), plus a `--sidecar`
for the plain text. Images additionally get `--image-dpi 300`, because they usually carry
no DPI metadata and img2pdf refuses to guess.

## A PDF that already has text keeps it, through pdftotext

`--skip-text` leaves those pages alone, and the sidecar holds only `[OCR skipped on
page(s) N]` for them, so taken alone it gives a born-digital PDF no text at all. When the
sidecar has that marker the ocr step reads the archive with `pdftotext` instead, which has
every page's text layer, the PDF's own and the recognised one. When OCR does not run (not
asked for, or unavailable), the `pdf-text` step reads the original the same way. It sits
after `ocr` in `STEPS`, not beside `text`, so a document mid-pipeline at that upgrade got
it at a new position. `pdftotext` is `poppler-utils`, in both Docker stages, and
`detectPdfText()` asks for it at boot like `detectOcr()`.

## An EPUB is read in-process, and its text keeps its chapters

No outside tool: `server/src/pipeline/epub.ts::readEpub` unzips the text files (`fflate`, capped
by `EBOOK_DEFAULTS.maxUnpackedBytes`, because a zip can be tiny on the wire and huge
inside), follows the package's spine, and takes the markup off with `htmlparser2` —
leniently, since plenty of EPUBs ship XHTML that is not well-formed. The table of contents
(the EPUB 3 nav document, else the EPUB 2 NCX) names the chapters, including ones that
start partway through a file. The stored text puts each chapter's name on a line of its
own (`# The Storm`, written by `headingLine`), and for an ebook or Markdown — only those,
`hasHeadings` — the index step cuts with `chunkSections`, so no passage straddles two
sections and each is embedded as `title / breadcrumb / passage`. A chapter listed in
`META-INF/encryption.xml` is DRM and fails the step with a message saying so; obfuscated
fonts are listed there too and are not. The step is called `ebook`, not `epub`, because
its name is stored on every document's rows and MOBI, AZW3 and FB2 are meant to land in it
later. It sits before `index`, against the "new steps go last" rule, because it produces
text; no document mid-pipeline at that upgrade was an EPUB. The detail page draws no
preview frame for an EPUB: a browser cannot render one, and the frame only starts a
download.

## Markdown is text with headings

A `.md` upload is stored as it is, by the text step, like plain text. Neither has magic
bytes, so the inspect step takes the upload's word for both (`isText`), and the app names
the type from the extension when the browser gives none. `chunkSections` reads ATX
headings (`#` to `######`) line by line into a breadcrumb (`Backups › Restore`, as
mcp-ragdown embeds it), ignores a `#` inside a fenced code block, and leaves YAML front
matter out of the passages. It does not read Setext headings (`===` underlines), tags,
wikilinks or anything else mcp-ragdown does: a Markdown document here is a file you filed,
not a note an agent edits.

## Tables are read out of Markdown when asked

`documentTables(id)` parses the stored text on each call and stores nothing
([0021](../decisions/0021-tables-derived-on-read.md)), so there is no step, no table and
nothing to catch up. Only text whose `content_format` is Markdown is read: a Markdown
upload, or a scan the vision model read as Markdown. HTML and EPUB are stored as Markdown
too, but only their headings are, so they are left out. The CSV goes through `csvCell`,
the header as well, and a plain negative number is left as it is.

The parser runs on a thread of its own (`server/src/tables/read-tables.ts`) and is stopped
after `TABLE_DEFAULTS.timeoutSeconds`; see
[traps](../traps.md#the-markdown-parser-can-hang-on-a-small-file). Cells are counted
before short rows are filled out, because a wide header over many short rows is a small
file and billions of cells.

## A CSV is text, cut by rows

Bank and card statements, stored as they are by the text step; no magic bytes, so `isText`
covers it. `chunkText` would read it as one paragraph (no blank lines), turn its line
breaks into spaces and cut wherever a cell ends in a full stop, so the index step uses
`chunkRows` instead: whole rows packed to the limit (a quoted line break stays in its row;
only a quote that opens a cell quotes it, so `24" monitor` does not swallow the file),
each passage embedded under the first row, since that is the column names. The header is
assumed, not detected. Windows sends a `.csv` as an Excel file; see
[traps](../traps.md#windows-uploads-a-csv-as-an-excel-file).

## An HTML upload is stored as its text and never shown as a page

The text step takes the markup off with the walker EPUB uses (`server/src/pipeline/html-text.ts::walkHtml`: scripts, styles, `hidden` and inline `display:none` left out),
writes h1-h6 as Markdown headings at their depth, and `hasHeadings` covers it, so a
passage is embedded under `Order 1234 › Items`. HTML comes to the text step rather than a
step of its own because a new step puts every finished document back through the pipeline
at upgrade. file-type does not know HTML, so the claim is taken (`hasNoMagicBytes`); XHTML
opening with `<?xml` sniffs as `application/xml`, which is read as HTML only when the
upload said HTML. **The preview card never frames it** (`NOT_PREVIEWABLE`;
[0018](../decisions/0018-html-upload-never-framed.md)). The text card shows what the page said, and downloads are
`attachment`.

## WebP, GIF and a see-through PNG reach OCR as an opaque PNG

ocrmypdf reads an opaque one of any of them, but refuses any image with transparency
(common in WebP, and in a PNG exported from a screenshot or a design tool) and makes every
frame of an animated GIF a page. So `server/src/pipeline/image.ts::toOpaquePng` writes the first
frame laid on white into the run's tmpDir first, keeping a DPI the image states, with
Pillow through `python3 -c` (`OCR_DEFAULTS.pngConverter`): ocrmypdf is Python and depends
on Pillow, and Debian's Pillow reads WebP, so the image gained no package. A PNG goes
through it only when `pngHasTransparency` finds an alpha colour type or a `tRNS` chunk in
its headers; an opaque one goes in untouched. With OCR off they are stored with no text,
like any image, and the browser previews the original itself.

## A text upload is read in the encoding it was saved in

Plain text, Markdown, CSV and HTML all reach the text step as bytes, and `server/src/pipeline/decode.ts::decodeText` picks the encoding: a byte-order mark; then UTF-8 if the bytes are
valid UTF-8 and hold no NUL (UTF-16 without a mark is valid UTF-8 too, so the NULs' side
says which UTF-16 it is); then, for HTML only, the page's `<meta charset>`; then chardet's
guess over the first `TEXT_DEFAULTS.encodingSampleBytes`; then windows-1252. UTF-8 is
tried before a `<meta>` because an editor that re-saves a page rarely fixes its
declaration. The stored text is always UTF-8, so nothing downstream knows.
