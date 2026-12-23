import { DocumentStatus, documents } from '@cubicecho/engrafo-db/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import { TABLE_DEFAULTS } from '../../core/defaults.ts';
import { ErrorCode } from '../../core/errors.ts';
import {
  createClient,
  createFakeStorage,
  createTestDb,
  createUser,
  type FakeStorage,
  type TestDb,
} from '../helpers.ts';

const TABLES = 'query ($id: UUID!) { documentTables(id: $id) { heading header rows csv } }';
const TABLE = '# Fees\n\n| Item | Amount |\n|---|---|\n| Late, twice | -4.50 |';

describe('documentTables', () => {
  let db: TestDb;
  let storage: FakeStorage;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    db = await createTestDb();
    storage = createFakeStorage();
    alice = await createUser(db, 'alice@example.com');
    bob = await createUser(db, 'bob@example.com');
  });

  let keys = 0;
  /** A ready Markdown document of Alice's, its text in the bucket. */
  async function insertDocument(content: string | null, values: Partial<typeof documents.$inferInsert> = {}) {
    keys += 1;
    const key = keys;
    const contentKey = content === null ? null : `text/${key}`;
    if (contentKey !== null && content !== null) {
      await storage.text.put(contentKey, content, 'text/markdown');
    }
    const [doc] = await db
      .insert(documents)
      .values({
        userId: alice,
        title: `Statement ${key}`,
        originalFilename: 'statement.md',
        mimeType: 'text/markdown',
        sizeBytes: 1,
        originalKey: `originals/${key}`,
        status: DocumentStatus.Ready,
        contentKey,
        contentBytes: content === null ? null : Buffer.byteLength(content),
        contentFormat: 'markdown',
        ...values,
      })
      .returning();
    return doc;
  }

  const client = (userId: string | null = alice) => createClient(db, userId, { storage });

  it('reads the tables of a Markdown upload, and of a scan read as Markdown', async () => {
    for (const mimeType of ['text/markdown', 'application/pdf']) {
      const doc = await insertDocument(TABLE, { mimeType });
      const data = await client().expectOk(TABLES, { id: doc.id });
      expect(data.documentTables).toEqual([
        {
          heading: 'Fees',
          header: ['Item', 'Amount'],
          rows: [['Late, twice', '-4.50']],
          csv: 'Item,Amount\r\n"Late, twice",-4.50\r\n',
        },
      ]);
    }
  });

  it('defuses a formula in the header and the rows, and leaves negative numbers alone', async () => {
    const doc = await insertDocument('| =A1 | b | c |\n|---|---|---|\n| -1,234.56 | -2+3 | @SUM(1) |');
    const data = await client().expectOk(TABLES, { id: doc.id });
    expect(data.documentTables[0].csv).toBe("'=A1,b,c\r\n\"-1,234.56\",'-2+3,'@SUM(1)\r\n");
  });

  it('answers nothing for no tables, no text, plain text, and a web page or ebook', async () => {
    const without = await Promise.all([
      insertDocument('# Only words'),
      insertDocument(null),
      insertDocument(TABLE, { contentFormat: 'plain', mimeType: 'text/plain' }),
      insertDocument(TABLE, { mimeType: 'text/html' }),
      insertDocument(TABLE, { mimeType: 'application/epub+zip' }),
    ]);
    for (const doc of without) {
      expect((await client().expectOk(TABLES, { id: doc.id })).documentTables).toEqual([]);
    }
  });

  it("answers NOT_FOUND for someone else's document, a trashed one, and an id that is not one", async () => {
    const theirs = await insertDocument(TABLE, { userId: bob });
    const trashed = await insertDocument(TABLE, { deletedAt: new Date() });
    for (const id of [theirs.id, trashed.id, '019b0000-0000-7000-8000-000000000000']) {
      expect((await client().expectError(TABLES, { id })).code).toBe(ErrorCode.NotFound);
    }
  });

  it('refuses text over the limit without fetching it, and says so', async () => {
    const doc = await insertDocument(TABLE, {
      contentBytes: TABLE_DEFAULTS.maxTextBytes + 1,
      contentKey: 'text/never-stored',
    });
    const error = await client().expectError(TABLES, { id: doc.id });
    expect(error.code).toBe(ErrorCode.BadUserInput);
    expect(error.message).toContain('too large');
  });

  it('refuses a table whose blanks would run to millions of cells', async () => {
    const wide = `${'|a'.repeat(2000)}|\n${'|-'.repeat(2000)}|\n${'x\n'.repeat(2000)}`;
    const doc = await insertDocument(wide);
    expect((await client().expectError(TABLES, { id: doc.id })).code).toBe(ErrorCode.BadUserInput);
  });

  it('needs a session', async () => {
    const doc = await insertDocument(TABLE);
    expect((await client(null).expectError(TABLES, { id: doc.id })).code).toBe(ErrorCode.Unauthenticated);
  });
});
