import { describe, expect, it } from 'vitest';
import { findTables, TooManyCellsError } from '../../tables/find-tables.ts';
import { readTables, TablesTooLargeError } from '../../tables/read-tables.ts';

const TWO_BY_ONE = '| a | b |\n|---|---|\n| 1 | 2 |';

describe('findTables', () => {
  it('finds each table in order, under its nearest heading', () => {
    const text = [
      TWO_BY_ONE,
      '# Statement',
      '## Fees',
      TWO_BY_ONE,
      'More:',
      TWO_BY_ONE,
      'Payments\n---',
      TWO_BY_ONE,
    ].join('\n\n');
    expect(findTables(text).map((table) => table.heading)).toEqual([null, 'Fees', 'Fees', 'Payments']);
    expect(findTables(text)[0]).toEqual({ heading: null, header: ['a', 'b'], rows: [['1', '2']] });
  });

  it('keeps an escaped pipe in its cell, inside code too', () => {
    const [table] = findTables('| a | b |\n|---|---|\n| x \\| y | `p \\| q` |');
    expect(table?.rows).toEqual([['x | y', 'p | q']]);
  });

  it('does not take pipes in a code fence, or in prose, for a table', () => {
    expect(findTables(`\`\`\`\n${TWO_BY_ONE}\n\`\`\``)).toEqual([]);
    expect(findTables('either | or\nthis | that')).toEqual([]);
  });

  it('fills out a short row and cuts a long one to the header', () => {
    const [table] = findTables('| a | b | c |\n|---|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 |');
    expect(table?.rows).toEqual([
      ['1', '', ''],
      ['1', '2', '3'],
    ]);
  });

  it('gives the words of a cell without its markup', () => {
    const [table] = findTables(
      '| **Total** | [Shop](https://x.test) |\n|---|---|\n| ![logo](a.png) | one<br>two <b>three</b> |',
    );
    expect(table).toMatchObject({ header: ['Total', 'Shop'], rows: [['logo', 'one\ntwo three']] });
  });

  it('finds a table in a list or a quote, and one with no rows', () => {
    expect(findTables(`> ${TWO_BY_ONE.replaceAll('\n', '\n> ')}`)).toHaveLength(1);
    expect(findTables(`- item\n\n  ${TWO_BY_ONE.replaceAll('\n', '\n  ')}`)).toHaveLength(1);
    expect(findTables('| a |\n|---|')).toEqual([{ heading: null, header: ['a'], rows: [] }]);
  });

  it('does not read front matter as a heading, and reads Windows line ends', () => {
    const text = `---\ntitle: Kettle\n---\n${TWO_BY_ONE}`.replaceAll('\n', '\r\n');
    expect(findTables(text)).toEqual([{ heading: null, header: ['a', 'b'], rows: [['1', '2']] }]);
  });

  it('refuses more cells than the limit, blanks counted', () => {
    const text = '| a | b | c |\n|---|---|---|\n| 1 |\n| 2 |';
    expect(findTables(text, { maxCells: 9 })).toHaveLength(1);
    expect(() => findTables(text, { maxCells: 8 })).toThrow(TooManyCellsError);
  });
});

describe('readTables', () => {
  it('answers what findTables does, from its thread', async () => {
    expect(await readTables(TWO_BY_ONE)).toEqual(findTables(TWO_BY_ONE));
    expect(await readTables('No tables here.')).toEqual([]);
  });

  it('refuses too many cells', async () => {
    await expect(readTables(TWO_BY_ONE, { maxCells: 1 })).rejects.toThrow(TablesTooLargeError);
  });

  it('gives up on a text the parser cannot get through, and leaves this thread free meanwhile', async () => {
    const unclosed = `|${'*a_ '.repeat(8000)}`;
    let ticks = 0;
    const ticker = setInterval(() => {
      ticks += 1;
    }, 20);
    await expect(readTables(unclosed, { timeoutSeconds: 0.5 })).rejects.toThrow(TablesTooLargeError);
    clearInterval(ticker);
    expect(ticks).toBeGreaterThan(3);
  });

  it('reads a one-column table that has a colon and no pipe', async () => {
    const tables = await readTables('Item\n:-:\nLate payment');

    expect(tables).toEqual([{ heading: null, header: ['Item'], rows: [['Late payment']] }]);
  });

  it('refuses text nested too deeply to walk', async () => {
    const nested = `${'>'.repeat(16_000)} |`;

    await expect(readTables(nested)).rejects.toThrow(TablesTooLargeError);
  });
});
