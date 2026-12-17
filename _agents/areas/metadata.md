# Metadata

The document date and the receipt: who filled them in, how they are read from the text,
and the receipts export: `server/src/metadata/`, `server/src/pipeline/steps/metadata.ts`.

## A field read from the content says who filled it in, and an edit is never overwritten

`documentDate` (a SQL `date`, the day printed on the document, not `createdAt`) has
`documentDateSource`, a `field_source` of `extracted` or `user`. The `metadata` step,
after every step that produces text and before `index` (it breaks "new steps go last" the
way `ebook` does, and step-list.ts says why that is safe), fills in only fields whose
source is not `user`, and always writes them, null when the new text has none, so a re-run
does not keep the last run's guess. `setDocumentDate` sets or clears the date and marks it
`user`, so a cleared date stays cleared: null with source `user` means "the user says
there is none". `metadataPatch` is where the rule is written. The way back is
`resetDocumentMetadata(id, fields)`, with `DATE` and `RECEIPT` reset separately because
their sources are separate: it hands the fields named back and reads them from the stored
text there and then (`readMetadata`, the step's own code), on a copy of the row whose
named sources are cleared and whose others are marked `user`, so the same rule writes it
and a field not named is not read again behind the caller's back. A document with no text
gets nulls, no source. Only a `ready` or `failed` document, as with reprocess: one in the
pipeline is `CONFLICT`, since its metadata step would race the write. Nothing is
re-indexed, because no passage carries a date or a receipt.

## The date parser is pure and takes the first plausible date

`server/src/metadata/document-date.ts::findDocumentDate` reads ISO (`2025-03-12`), year-last
numerics (`12.03.2025`, `03/12/2025`, `12/03/25`) and month names in English and German
(`12 March 2025`, `March 12, 2025`, `3. März 2025`), in text order, and takes the first
that is a real day, not before `METADATA_DEFAULTS.oldestYear` and not more than
`futureToleranceDays` past today, so a due date or an expiry is skipped. Ambiguity is
`DATE_ORDER` (`DMY` by default, as Paperless): a part over 12 settles it whatever the
order says, a dot is always day first, and `YMD` only means something for a two-digit year
last. It has no clock: the step hands it today.

## A receipt is three fields with one source, and a total is never a float

`vendor`, `total` and `currency` share `receiptSource`: an edit to any of them
(`setDocumentReceipt` sets all three at once) takes the whole receipt over, and the step
leaves it alone from then on, until a `RECEIPT` reset hands it back. The receipt's date is
`documentDate`, not a column of its own. `total` is Postgres `numeric` with no fixed
scale, written and read as a decimal string (`12.50`, `1.250` for a three-decimal
currency) and exposed as drizzle-graphql's `Decimal` scalar: not minor units, which mean
nothing without a currency, and a receipt often names an amount and no currency. The app
keeps it a string too (`app/src/lib/money.ts`); only drawing it goes through a number. `currency`
is ISO 4217, checked by a constraint.

## Receipt extraction is rules, behind a seam, and errs towards empty

`server/src/metadata/receipt.ts::extractReceipt` is pure and is the `ReceiptExtractor` the step
calls; a model-based extractor replaces it there and nowhere else. No labelled total, no
receipt: vendor and currency are only filled beside a total, so a letter's first line is
never a vendor. The total is the *largest* amount on a line labelled `Total`, `Amount
due`, `Grand total`, `Summe`, `Gesamt` and the like, after dropping subtotal, tax, net,
tendered and change lines (largest, because every part of a total is smaller than it,
wherever it is printed); a label with nothing after it takes the next line's bare amount,
as OCR splits columns. A whole number with no currency beside it is a count, not money.
Either separator is the decimal point when one or two digits follow it. Currency is the
total line's code or unambiguous symbol, else the one currency the text names; a bare `$`,
`¥` or `kr` is several currencies and gives none. Ebooks and Markdown are never receipts.

## The receipts export is a query, not a route

`receiptsCsv(from, to, folderId)` returns the CSV text and the app saves it
(`downloadBlob`) ([0019](../decisions/0019-receipts-export-is-a-query.md)). A receipt is a document with a vendor or a total; a range filters by `documentDate`,
inclusive, so an undated receipt is only in an export with no range; a folder takes
everything inside it. Cells go through `csvCell`, which quotes and defuses a leading `=`,
`+`, `-` or `@` (CSV injection), except the total.
