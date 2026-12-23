import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';
import { TABLE_DEFAULTS, type TableSettings } from '../core/defaults.ts';
import { FRONT_MATTER } from '../search/chunk.ts';

// The tables in a document's Markdown, as GitHub's Markdown defines one: a header row, a line of
// dashes, and rows. A parser reads them rather than a pattern, because a pipe can be escaped,
// inside code, or in a fenced block, and only some of those end a cell.

type MarkdownRoot = ReturnType<typeof fromMarkdown>;
type MarkdownNode = MarkdownRoot | MarkdownRoot['children'][number];
type TableNode = Extract<MarkdownNode, { type: 'table' }>;
type RowNode = TableNode['children'][number];
type InlineNode = RowNode['children'][number]['children'][number];

/** A line break inside a cell. Markdown has no other way to write one. */
const LINE_BREAK_TAG = /^<br\s*\/?>$/i;

/** A table as it reads in the document. */
export interface FoundTable {
  /** The nearest heading above it, or null when there is none. */
  heading: string | null;
  /** The column names. One may be empty. */
  header: string[];
  /** The rows under the header, each as many cells long as the header is. */
  rows: string[][];
}

/** A document's tables come to more cells than are read at once. */
export class TooManyCellsError extends Error {
  constructor(maxCells: number) {
    super(`The tables come to more than ${maxCells} cells.`);
    this.name = 'TooManyCellsError';
  }
}

/**
 * Finds the tables in Markdown.
 *
 * @param text - The Markdown, as stored.
 * @param [overrides] - Settings to change.
 * @returns The tables in reading order, those inside a list or a quote included.
 * @throws {@link TooManyCellsError} When they come to more than `maxCells` cells.
 */
export function findTables(text: string, overrides: Partial<Pick<TableSettings, 'maxCells'>> = {}): FoundTable[] {
  const { maxCells } = { ...TABLE_DEFAULTS, ...overrides };
  const root = fromMarkdown(text.replace(/\r\n?/g, '\n').replace(FRONT_MATTER, ''), {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });

  const tables: FoundTable[] = [];
  let heading: string | null = null;
  let cellCount = 0;
  for (const node of blocksOf(root)) {
    if (node.type === 'heading') {
      heading = plainText(node.children) || heading;
      continue;
    }
    if (node.type !== 'table') {
      continue;
    }
    const [headerRow, ...bodyRows] = node.children;
    if (!headerRow) {
      continue;
    }

    const columnCount = headerRow.children.length;
    // Counted before the rows are filled out, which is what would run out of memory.
    cellCount += columnCount * node.children.length;
    if (cellCount > maxCells) {
      throw new TooManyCellsError(maxCells);
    }
    tables.push({
      heading,
      header: rowCells(headerRow, columnCount),
      rows: bodyRows.map((row) => rowCells(row, columnCount)),
    });
  }
  return tables;
}

/** Every heading and table in reading order, however deep in lists and quotes. */
function* blocksOf(node: MarkdownNode): Generator<MarkdownNode> {
  if (node.type === 'heading' || node.type === 'table') {
    yield node;
    return;
  }
  if ('children' in node) {
    for (const child of node.children) {
      yield* blocksOf(child);
    }
  }
}

/**
 * A row's cells as text, made exactly as long as the header: GFM leaves a short row's missing
 * cells empty and ignores a long row's extra ones.
 */
function rowCells(row: RowNode, columnCount: number): string[] {
  return Array.from({ length: columnCount }, (_, index) => plainText(row.children[index]?.children ?? []));
}

/** Inline Markdown as the words a reader sees: no emphasis marks, no link addresses, no tags. */
function plainText(nodes: readonly InlineNode[]): string {
  return nodes.map(nodeText).join('').trim();
}

/** One inline node's words. An image is its alt text. */
function nodeText(node: InlineNode): string {
  if (node.type === 'break') {
    return '\n';
  }
  if (node.type === 'html') {
    return LINE_BREAK_TAG.test(node.value) ? '\n' : '';
  }
  if (node.type === 'image' || node.type === 'imageReference') {
    return node.alt ?? '';
  }
  if ('value' in node) {
    return node.value;
  }
  return 'children' in node ? node.children.map(nodeText).join('') : '';
}
