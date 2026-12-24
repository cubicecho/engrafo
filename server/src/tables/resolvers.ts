import { text } from 'node:stream/consumers';
import { ContentFormat, type Document } from '@cubicecho/engrafo-db/schema';
import { assertObjectType, extendSchema, type GraphQLSchema, parse } from 'graphql';
import type { Context } from '../core/context.ts';
import { TABLE_DEFAULTS } from '../core/defaults.ts';
import { badInput } from '../core/errors.ts';
import { loadOwned } from '../documents/resolvers.ts';
import { csvCell, csvText } from '../metadata/csv.ts';
import { EPUB_MIME_TYPE, HTML_MIME_TYPE } from '../pipeline/mime.ts';
import type { FoundTable } from './find-tables.ts';
import { readTables, TablesTooLargeError } from './read-tables.ts';

// A document's tables, read from its stored text each time they are asked for. Nothing is stored,
// so a document filed before this existed has them too, and one read again has its new ones.

const TABLES_SDL = parse(`
  "A table in a document's text."
  type DocumentTable {
    "The nearest heading above it, or null when there is none."
    heading: String
    "The column names. One may be empty."
    header: [String!]!
    "The rows under the header, each as many cells long as the header is."
    rows: [[String!]!]!
    """
    The table as CSV, header first. A cell a spreadsheet would run as a formula is written with a
    leading apostrophe.
    """
    csv: String!
  }

  extend type Query {
    """
    The tables in a document's text, in reading order. Only text stored as Markdown has them: a
    Markdown upload, or a scan the vision model read as Markdown. Every other document, and one with
    no text, answers an empty list. Text too large, or too tangled, to read tables from is
    BAD_USER_INPUT.
    """
    documentTables(id: UUID!): [DocumentTable!]!
  }
`);

/** Types stored with Markdown headings but no other Markdown, so a pipe in one is only a pipe. */
const HEADINGS_ONLY_MIME_TYPES: ReadonlySet<string> = new Set([EPUB_MIME_TYPE, HTML_MIME_TYPE]);

/** A negative number, which is not a formula though it starts as one: `-1,234.56`. */
const NEGATIVE_NUMBER = /^-\d+(?:[.,]\d+)*$/;

const TOO_LARGE = 'This document’s text is too large or complicated to read tables from.';

/**
 * Adds `documentTables`.
 *
 * @param schema - The schema, already holding the `UUID` scalar.
 * @returns The extended schema.
 */
export function applyTablesExtension(schema: GraphQLSchema): GraphQLSchema {
  const extended = extendSchema(schema, TABLES_SDL);
  const queries = assertObjectType(extended.getType('Query')).getFields();

  queries.documentTables.resolve = async (_parent: unknown, args: { id: string }, context: Context) => {
    const doc = await loadOwned(context, args.id);
    const markdown = await readMarkdown(doc, context);
    if (markdown === null) {
      return [];
    }
    const tables = await tablesIn(markdown);
    return tables.map((table) => ({ ...table, csv: tableCsv(table) }));
  };

  return extended;
}

/**
 * A document's text, when it is Markdown that can hold a table.
 *
 * @param doc - The document.
 * @param context - The request's context.
 * @returns The text, or null when there is none or it is not Markdown.
 * @throws BAD_USER_INPUT when it is over `TABLE_DEFAULTS.maxTextBytes`; it is not fetched.
 */
async function readMarkdown(doc: Document, context: Context): Promise<string | null> {
  const isMarkdown = doc.contentFormat === ContentFormat.Markdown && !HEADINGS_ONLY_MIME_TYPES.has(doc.mimeType);
  if (!isMarkdown || !doc.contentKey) {
    return null;
  }
  const isTooLarge = (doc.contentBytes ?? 0) > TABLE_DEFAULTS.maxTextBytes;
  if (isTooLarge) {
    throw badInput(TOO_LARGE);
  }
  return text(await context.storage.text.getStream(doc.contentKey));
}

/** The tables in a document's Markdown, or BAD_USER_INPUT when they are too much to read. */
async function tablesIn(markdown: string): Promise<FoundTable[]> {
  try {
    return await readTables(markdown);
  } catch (error) {
    if (error instanceof TablesTooLargeError) {
      throw badInput(TOO_LARGE);
    }
    throw error;
  }
}

/** A table as CSV. The column names are the document's words too, so they are escaped like any cell. */
function tableCsv({ header, rows }: FoundTable): string {
  return csvText(
    header.map(tableCell),
    rows.map((row) => row.map(tableCell)),
  );
}

/** One cell as CSV. A plain negative number is left as it is, so a column of amounts still adds up. */
function tableCell(cell: string): string {
  return csvCell(cell, { isNumber: NEGATIVE_NUMBER.test(cell) });
}
