import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createSourceProject,
  type DocumentsRead,
  diskProject,
  documentsReads,
  serverSourceFiles,
} from '../source-reads.ts';

// Generated reads leave the trash out through `tenancy.ts`'s scope. A hand-written read of
// `documents` sees trashed rows unless it says otherwise, so every one has to reach
// `notTrashed()` (or name `documents.deletedAt`, as the trash's own reads do), or be listed
// below with the reason it does not need to.

const SERVER_SRC = path.resolve(import.meta.dirname, '../..');

interface AllowedRead {
  /** Relative to `server/src`. */
  file: string;
  inFunction: string;
  reason: string;
}

const ALLOWED: AllowedRead[] = [
  {
    file: 'pipeline/runner.ts',
    inFunction: 'execute',
    reason: 'reads the document by id and skips a trashed one in code, after the read',
  },
  {
    file: 'watch/ingest.ts',
    inFunction: 'ingestFile',
    reason: 're-reads by id the row this call has just written, which cannot be in the trash',
  },
];

/**
 * Whether an allowed entry covers a read.
 *
 * @param entry - A row of `ALLOWED`.
 * @param read - A read the scan found.
 * @returns True when the file and the function match.
 */
function covers(entry: AllowedRead, read: DocumentsRead): boolean {
  return entry.file === read.file && entry.inFunction === read.inFunction;
}

const project = diskProject(SERVER_SRC);
const reads = serverSourceFiles(SERVER_SRC).flatMap((file) => documentsReads(project, file));

describe('reads of documents and the trash', () => {
  it('finds the reads', () => {
    expect(reads.length).toBeGreaterThan(ALLOWED.length);
  });

  it('every read decides about the trash', () => {
    const forgotten = reads
      .filter((read) => !read.decidesTrash && !ALLOWED.some((entry) => covers(entry, read)))
      .map((read) => `server/src/${read.file}:${read.line}`);
    expect(
      forgotten,
      'add notTrashed() to these reads, or a row to ALLOWED in this test saying why they need none',
    ).toEqual([]);
  });

  it('every allowed entry still matches a read that needs it', () => {
    const stale = ALLOWED.filter((entry) => !reads.some((read) => !read.decidesTrash && covers(entry, read)));
    expect(stale, 'remove these rows from ALLOWED').toEqual([]);
  });
});

const SCHEMA_IMPORT = "import { documents } from '@cubicecho/engrafo-db/schema';";
const TRASH_MODULE = `${SCHEMA_IMPORT}
export function notTrashed() { return isNull(documents.deletedAt); }`;

describe('the scan', () => {
  it.each([
    ['notTrashed() in the where', 'db.select().from(documents).where(and(eq(documents.id, id), notTrashed()));', true],
    ['no trash condition', 'db.select().from(documents).where(eq(documents.id, id));', false],
    ['no where at all', 'db.select().from(documents);', false],
    ['the column named directly', 'db.select().from(documents).where(isNotNull(documents.deletedAt));', true],
    [
      'through a local const',
      'const own = and(eq(documents.userId, u), notTrashed());\ndb.select().from(documents).where(own);',
      true,
    ],
    [
      'through a local function',
      'function live() { return notTrashed(); }\ndb.select().from(documents).where(live());',
      true,
    ],
    [
      'through an imported helper',
      "import { live } from './helper.ts';\ndb.select().from(documents).where(live());",
      true,
    ],
    ['a join with the condition on it', 'db.select().from(folders).innerJoin(documents, notTrashed());', true],
    ['a relational query', 'db.query.documents.findMany({ where: notTrashed() });', true],
    [
      'a sql template with the condition in it',
      `sql\`(select count(*) from \${documents} where \${documents.id} = \${id} and \${notTrashed()})\`;`,
      true,
    ],
    [
      'a sql template without the condition',
      `sql\`(select count(*) from \${documents} where \${documents.id} = \${id})\`;`,
      false,
    ],
    [
      'an id read off a row a trash-aware function returned',
      'function load() { return db.select().from(folders).where(notTrashed()); }\nconst doc = load();\ndb.select().from(documents).where(eq(documents.id, doc.id));',
      false,
    ],
    [
      'a shadowing parameter',
      'function read(notTrashed) { return db.select().from(documents).where(notTrashed()); }',
      false,
    ],
  ])('%s: decides %s', (_label, body, decides) => {
    const files: Record<string, string> = {
      'trash.ts': TRASH_MODULE,
      'helper.ts': "import { notTrashed } from './trash.ts';\nexport const live = () => notTrashed();",
      'read.ts': `${SCHEMA_IMPORT}\nimport { notTrashed } from './trash.ts';\n${body}`,
    };
    const found = documentsReads(
      createSourceProject((file) => files[file] ?? ''),
      'read.ts',
    );
    expect(found.map((read) => read.decidesTrash)).toEqual([decides]);
  });
});
