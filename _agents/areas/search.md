# Search

Passages, hybrid search, filters, browsing and saved searches: `server/src/search/`,
`server/src/saved-searches/`.

## Search is the one place document text sits in Postgres, and it is an index

The `index` step, last in `STEPS`, cuts the text into passages (paragraphs packed
to 1,500 characters; OCR output has no headings to split on), embeds each with
the document's title in front, and swaps the document's `document_chunks` rows
in one transaction. `documents` still holds no text. `searchDocuments` runs three
reads for the caller only, all filtered by `user_id` in `server/src/search/search.ts`: the
nearest passages by cosine (an exact scan; a vector index filtered by user can
drop the rows asked for), passages matching `websearch_to_tsquery('simple', …)`,
and titles matching it. Reciprocal rank fusion (k = 60) merges them, a passage
found only by meaning must clear a cosine of 0.8 (the model's unrelated prompts
top out at 0.75), and a document ranks by its best passage. The numbers are
mcp-ragdown's, measured on its benchmark. `document_chunks` is excluded from the
GraphQL schema (`SEARCH_TABLES`), so `server/src/graphql/tenancy.ts` never scopes it: anything new
that reads it filters by the caller itself. Its word index is an expression
index, because drizzle-graphql has no type for a `tsvector` column, so a query
must use the same `to_tsvector('simple', content)` to hit it. The model loads on
first use, not at boot; tests use `createFakeEmbedder()`, and `server/src/__tests__/search/model.test.ts`
runs the real one only where `MODELS_DIR` holds it (the Docker test stage).

## Search filters go inside each read, never over the fused list

`searchDocuments` takes a `filter` (folder with its subfolders unless `includeSubfolders:
false`, `kinds` of PDF / IMAGE / TEXT / EBOOK, a `documentDate` range, `hasReceipt`), and
`server/src/search/filters.ts::filterConditions` turns it into conditions on `documents` that are
ANDed into all three reads: the title read directly, the two passage reads through the
same `document_id IN (select … from documents …)` subquery the MCP door's `folderIds`
already used. Each read keeps only its best `candidatePoolSize`, so a filter applied after
the fusion would leave a narrow search with whatever survived the cut, usually nothing;
`server/src/__tests__/search/search.test.ts` holds one search that only finds its document because of this. A folder
that is not the caller's has no descendants of theirs and matches nothing. The MCP tool
passes `folderIds` and no filter, and is unchanged. The app keeps the filters in the query
string beside `q` (`app/src/lib/search-filters.ts`) and always draws them.

## Filters with no search are a list, not a search

`server/src/search/browse.ts::browseDocuments` is a plain read of
`documents` under the same `filterConditions`, for the caller's `user_id` and leaving out
`pending_upload` rows, newest by `documentDate` first (`nulls last`), then by `createdAt`.
There is nothing to rank, so nothing is embedded and no passage is read. It pages by
offset, asking for one row more than `first` to answer `hasMore` without a count
([0020](../decisions/0020-browse-pages-by-offset.md)).
An empty filter is allowed and is the whole archive a page at a time, but the app asks
only once something is narrowed: with filters and no `q` the documents page draws
`FilteredDocuments` in place of the upload panel, and "Show more" appends the next page
with `fetchMore`.

## A saved search is a query string under a name

`saved_searches` (scoped like every user-owned table) holds a `name`, unique per user
ignoring case, a `query` (null for filters alone) and `filters` as JSON: the
`DocumentSearchFilter` the page sent, checked by the search's own `filterSchema` and
stored with only the fields that narrow something (`storedFilters`). Reads are generated;
`saveSearch`, `renameSavedSearch` and `deleteSavedSearch` in `server/src/saved-searches/resolvers.ts`
check the name first for a readable `CONFLICT` and let the unique index catch the race.
Nothing on the server runs one: the app turns it back into the documents page's query
string (`app/src/lib/saved-searches.ts::savedSearchPath`, which reads the JSON without
trusting its shape) and navigates there. "Save search" is on the documents page while `q`
or a filter is set; the list is `SavedSearchesSidebarSection`, under the tree in
`AppLayout`, each row a link marked while the page shows it, with Rename (a `NameDialog`)
and Delete in its menu. The search box is drawn afresh when `q` changes from outside it,
so opening one (or Back) shows its text.
