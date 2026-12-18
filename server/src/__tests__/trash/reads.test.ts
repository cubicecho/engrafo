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

describe('reads of documents', () => {
  it('are found by the scan', () => {
    expect(reads.length).toBeGreaterThan(ALLOWED.length);
  });

  it('decide about the trash, every one', () => {
    const forgotten = reads
      .filter((read) => {
        const isAllowed = ALLOWED.some((entry) => covers(entry, read));
        return !read.decidesTrash && !isAllowed;
      })
      .map((read) => `server/src/${read.file}:${read.line}`);
    expect(
      forgotten,
      'add notTrashed() to these reads, or a row to ALLOWED in this test saying why they need none',
    ).toEqual([]);
  });

  it('still need every row of ALLOWED', () => {
    const undecided = reads.filter((read) => !read.decidesTrash);
    const stale = ALLOWED.filter((entry) => {
      const isNeeded = undecided.some((read) => covers(entry, read));
      return !isNeeded;
    });
    expect(stale, 'remove these rows from ALLOWED').toEqual([]);
  });
});

const SCHEMA_IMPORT = "import { documents } from '@cubicecho/engrafo-db/schema';";
const TRASH_MODULE = `${SCHEMA_IMPORT}
export function notTrashed() { return isNull(documents.deletedAt); }`;

/**
 * Runs the scan over one file beside the modules the cases import.
 *
 * @param source - The file's whole source.
 * @returns For each read found, whether it decides about the trash.
 */
function scan(source: string): boolean[] {
  const files: Record<string, string> = {
    'trash.ts': TRASH_MODULE,
    'helper.ts': "import { notTrashed } from './trash.ts';\nexport const live = () => notTrashed();",
    'row.ts': 'export const sameDeletion = () => eq(column, options.row.deletedAt);',
    'read.ts': source,
  };
  const found = documentsReads(
    createSourceProject((file) => files[file] ?? ''),
    'read.ts',
  );
  return found.map((read) => read.decidesTrash);
}

describe('documentsReads', () => {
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
    ['a count without the condition', 'db.$count(documents, eq(documents.id, id));', false],
    ['a count with the condition', 'db.$count(documents, notTrashed());', true],
    ['a cross join without the condition', 'db.select().from(folders).crossJoin(documents);', false],
    [
      "another row's deletedAt in a file without the table",
      "import { sameDeletion } from './row.ts';\ndb.select().from(documents).where(sameDeletion());",
      false,
    ],
  ])('judges %s', (_label, body, decides) => {
    expect(scan(`${SCHEMA_IMPORT}\nimport { notTrashed } from './trash.ts';\n${body}`)).toEqual([decides]);
  });

  it.each([
    [
      'the package root',
      "import { documents } from '@cubicecho/engrafo-db';\ndb.select().from(documents).where(eq(documents.id, id));",
      false,
    ],
    [
      "the package root's schema",
      "import { schema } from '@cubicecho/engrafo-db';\ndb.select().from(schema.documents);",
      false,
    ],
    [
      "the package root's schema, naming the column",
      "import { schema } from '@cubicecho/engrafo-db';\ndb.select().from(schema.documents).where(isNull(schema.documents.deletedAt));",
      true,
    ],
    [
      'a namespace of the schema module',
      "import * as dbSchema from '@cubicecho/engrafo-db/schema';\ndb.select().from(dbSchema.documents);",
      false,
    ],
    [
      'a namespace of the package root',
      "import * as engrafoDb from '@cubicecho/engrafo-db';\ndb.select().from(engrafoDb.schema.documents);",
      false,
    ],
    ['a relational query alone', 'db.query.documents.findMany({ where: { id } });', false],
  ])('finds the table through %s', (_label, source, decides) => {
    expect(scan(source)).toEqual([decides]);
  });
});
