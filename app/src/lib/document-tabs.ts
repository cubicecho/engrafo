/** The query parameter the document page keeps its tab in: `?tab=text`. */
export const DOCUMENT_TAB_PARAM = 'tab';

/** The document page's tabs, in the order they are drawn. */
export const DOCUMENT_TABS = ['preview', 'text', 'tables', 'history'] as const;

export type DocumentTab = (typeof DOCUMENT_TABS)[number];

function isDocumentTab(value: string | null): value is DocumentTab {
  return (DOCUMENT_TABS as readonly (string | null)[]).includes(value);
}

/** Which of the tabs that not every document has this one has. Text and History are always there. */
export interface OptionalTabs {
  /** Whether it has a preview. */
  preview: boolean;
  /** Whether tables were found in its text. */
  tables: boolean;
}

/**
 * Which tab the document page shows.
 *
 * @param asked - The tab the URL names, if any.
 * @param has - The optional tabs the page has. A link to one it lacks lands on the default.
 * @returns The URL's tab when it is one the page has, else Preview, or Text without a preview.
 */
export function documentTab(asked: string | null, has: OptionalTabs): DocumentTab {
  const fallback: DocumentTab = has.preview ? 'preview' : 'text';
  if (!isDocumentTab(asked)) {
    return fallback;
  }
  const isMissing = (asked === 'preview' && !has.preview) || (asked === 'tables' && !has.tables);
  return isMissing ? fallback : asked;
}

/**
 * The query string that selects a tab, keeping every other parameter already in it.
 *
 * @param current - The page's query string as it stands.
 * @param tab - The tab to select.
 * @returns A search string with the leading `?`, for a link's `to`.
 */
export function tabSearch(current: URLSearchParams, tab: DocumentTab): string {
  const next = new URLSearchParams(current);
  next.set(DOCUMENT_TAB_PARAM, tab);
  return `?${next.toString()}`;
}
