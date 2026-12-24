import { createHash, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Readable } from 'node:stream';
import {
  type Document,
  DocumentStatus,
  documents,
  FieldSource,
  folders,
  processingSteps,
} from '@cubicecho/engrafo-db/schema';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createRateLimiter } from '../../auth/rate-limit.ts';
import { planExport, streamExport } from '../../backup/export.ts';
import { importArchive } from '../../backup/import.ts';
import type { Manifest } from '../../backup/manifest.ts';
import { type Backups, createBackups, createExportLinks, type ImportJob } from '../../backup/state.ts';
import { readTar } from '../../backup/tar.ts';
import { BACKUP_DEFAULTS } from '../../core/defaults.ts';
import { ErrorCode } from '../../core/errors.ts';
import { HttpStatus } from '../../core/wire.ts';
import { createApp } from '../../http/app.ts';
import { createPipelineEvents, type PipelineEvents } from '../../pipeline/events.ts';
import { archiveKey, originalKey, textKey } from '../../storage/s3.ts';
import {
  bornDigitalPdf,
  createClient,
  createFakeEmbedder,
  createFakeStorage,
  createTestAuth,
  createTestDb,
  createUser,
  type FakeStorage,
  inertMergeSuggester,
  type TestDb,
} from '../helpers.ts';

/** Building a PGlite and pushing the schema into it; slow on a busy machine, and done once here. */
const DB_SETUP_TIMEOUT_MS = 60_000;

const sha256 = (body: Buffer) => createHash('sha256').update(body).digest('hex');

/** What a seeded document is given. */
interface Seed {
  title: string;
  folderId?: string | null;
  body: Buffer;
  filename?: string;
  mimeType?: string;
  archive?: Buffer;
  text?: string;
  fields?: Partial<Document>;
}

/** A document as the pipeline would leave it, with its objects in the buckets. */
async function seed(db: TestDb, storage: FakeStorage, userId: string, input: Seed): Promise<Document> {
  const id = randomUUID();
  const original = originalKey(userId, id);
  await storage.files.put(original, input.body, input.mimeType ?? 'application/pdf');
  let archive: string | null = null;
  if (input.archive) {
    archive = archiveKey(userId, id);
    await storage.files.put(archive, input.archive, 'application/pdf');
  }
  let content: string | null = null;
  if (input.text) {
    content = textKey(userId, id);
    await storage.text.put(content, input.text, 'text/plain');
  }
  const [row] = await db
    .insert(documents)
    .values({
      id,
      userId,
      folderId: input.folderId ?? null,
      title: input.title,
      originalFilename: input.filename ?? `${input.title}.pdf`,
      mimeType: input.mimeType ?? 'application/pdf',
      sizeBytes: input.body.length,
      checksumSha256: sha256(input.body),
      originalKey: original,
      archiveKey: archive,
      contentKey: content,
      contentBytes: input.text ? Buffer.byteLength(input.text) : null,
      status: DocumentStatus.Ready,
      ...input.fields,
    })
    .returning();
  return row;
}

async function folder(db: TestDb, userId: string, name: string, parentId: string | null = null): Promise<string> {
  const [row] = await db.insert(folders).values({ userId, name, parentId }).returning();
  return row.id;
}

/** The whole export as one buffer, as a download would save it. */
async function exportTar(db: TestDb, storage: FakeStorage, userId: string): Promise<Buffer> {
  const plan = await planExport({ db, storage }, userId, new Date('2026-10-23T12:00:00Z'));
  const chunks: Buffer[] = [];
  for await (const chunk of streamExport(plan)) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Every file in a tar, by path. */
async function untar(tar: Buffer): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  for await (const entry of readTar(Readable.from([tar]))) {
    files.set(entry.name, await entry.read());
  }
  return files;
}

function newJob(): Pick<ImportJob, 'total' | 'imported' | 'skipped' | 'failed'> {
  return { total: null, imported: 0, skipped: [], failed: [] };
}

describe('backups', () => {
  let db: TestDb;
  let storage: FakeStorage;
  let events: PipelineEvents;
  let emitted: string[];
  let alice: string;
  let bob: string;

  // One database for the file, and new users for every test, which keeps them apart as well:
  // a Postgres per test is more memory than this suite needs.
  beforeAll(async () => {
    db = await createTestDb();
  }, DB_SETUP_TIMEOUT_MS);

  beforeEach(async () => {
    storage = createFakeStorage();
    events = createPipelineEvents();
    emitted = [];
    events.on('document.uploaded', ({ documentId }) => emitted.push(documentId));
    alice = await createUser(db, `alice-${randomUUID()}@example.com`);
    bob = await createUser(db, `bob-${randomUUID()}@example.com`);
  });

  /** Alice's archive: a receipt she corrected in Taxes/2026, a note at the top, an empty folder. */
  async function seedAlice() {
    const taxes = await folder(db, alice, 'Taxes');
    const year = await folder(db, alice, '2026', taxes);
    await folder(db, alice, 'Empty');
    const receipt = await seed(db, storage, alice, {
      title: 'Hardware store',
      folderId: year,
      body: bornDigitalPdf('Total 12 50'),
      archive: Buffer.from('%PDF-1.4 archive'),
      text: 'Total 12.50 EUR',
      fields: {
        documentDate: '2026-03-12',
        documentDateSource: FieldSource.User,
        vendor: 'Hammer & Sons',
        total: '12.50',
        currency: 'EUR',
        receiptSource: FieldSource.User,
      },
    });
    const note = await seed(db, storage, alice, {
      title: 'Note: ideas?',
      body: Buffer.from('plain words'),
      filename: 'ideas.txt',
      mimeType: 'text/plain',
      fields: { documentDate: '2025-01-01', documentDateSource: FieldSource.Extracted },
    });
    return { receipt, note };
  }

  describe('the export', () => {
    it('holds metadata.json first, then every original, archive PDF and text', async () => {
      const { receipt, note } = await seedAlice();
      const files = await untar(await exportTar(db, storage, alice));
      const names = [...files.keys()];

      expect(names[0]).toBe('engrafo-export-2026-10-23/metadata.json');
      const manifest: Manifest = JSON.parse(files.get(names[0])?.toString() ?? '');
      expect(manifest.format).toBe('engrafo-export');
      expect(manifest.folders.map((f) => f.path)).toEqual(['Empty', 'Taxes', 'Taxes/2026']);

      const listed = manifest.documents.find((doc) => doc.id === receipt.id);
      expect(listed).toMatchObject({
        title: 'Hardware store',
        folder: 'Taxes/2026',
        documentDate: '2026-03-12',
        documentDateSource: 'user',
        vendor: 'Hammer & Sons',
        total: '12.50',
        currency: 'EUR',
        receiptSource: 'user',
        checksumSha256: receipt.checksumSha256,
        files: {
          original: 'originals/Taxes/2026/Hardware store.pdf',
          archive: 'archive/Taxes/2026/Hardware store.pdf',
          text: 'text/Taxes/2026/Hardware store.txt',
        },
      });
      const root = 'engrafo-export-2026-10-23';
      expect(files.get(`${root}/originals/Taxes/2026/Hardware store.pdf`)).toEqual(bornDigitalPdf('Total 12 50'));
      expect(files.get(`${root}/archive/Taxes/2026/Hardware store.pdf`)?.toString()).toBe('%PDF-1.4 archive');
      expect(files.get(`${root}/text/Taxes/2026/Hardware store.txt`)?.toString()).toBe('Total 12.50 EUR');

      // A title's unsafe characters are swapped in the path only; metadata keeps it as it is.
      const noteListed = manifest.documents.find((doc) => doc.id === note.id);
      expect(noteListed?.title).toBe('Note: ideas?');
      expect(noteListed?.files).toEqual({ original: 'originals/Note_ ideas_.txt', archive: null, text: null });
      expect(files.get(`${root}/originals/Note_ ideas_.txt`)?.toString()).toBe('plain words');
    });

    it('names text stored as Markdown .md', async () => {
      await seed(db, storage, alice, {
        title: 'Manual',
        body: bornDigitalPdf('Setup'),
        text: '# Setup\n\nRed to red.',
        fields: { contentFormat: 'markdown' },
      });
      const files = await untar(await exportTar(db, storage, alice));

      expect(files.get('engrafo-export-2026-10-23/text/Manual.md')?.toString()).toBe('# Setup\n\nRed to red.');
    });

    it('holds nothing of anyone else, and no upload still pending', async () => {
      await seedAlice();
      await seed(db, storage, bob, { title: 'Bob only', body: Buffer.from('bob'), mimeType: 'text/plain' });
      await seed(db, storage, alice, {
        title: 'Half uploaded',
        body: Buffer.from('half'),
        fields: { status: DocumentStatus.PendingUpload },
      });

      const bobs = await untar(await exportTar(db, storage, bob));
      const manifest: Manifest = JSON.parse(bobs.get('engrafo-export-2026-10-23/metadata.json')?.toString() ?? '');
      expect(manifest.documents.map((doc) => doc.title)).toEqual(['Bob only']);
      expect(manifest.folders).toEqual([]);

      const alices = await untar(await exportTar(db, storage, alice));
      const aliceManifest: Manifest = JSON.parse(
        alices.get('engrafo-export-2026-10-23/metadata.json')?.toString() ?? '',
      );
      expect(aliceManifest.documents.map((doc) => doc.title)).not.toContain('Half uploaded');
    });
  });

  describe('export links', () => {
    it('work once, for the user they were minted for, until they expire', () => {
      let clock = 1_000_000;
      const links = createExportLinks(() => clock);

      const first = links.mint(alice);
      expect(links.redeem(first.token)).toBe(alice);
      expect(links.redeem(first.token)).toBeNull();

      const second = links.mint(bob);
      clock = second.expiresAt.getTime();
      expect(links.redeem(second.token)).toBeNull();
      expect(links.redeem('made-up')).toBeNull();
    });

    describe('over HTTP', () => {
      let server: Server;
      let origin: string;
      let backups: Backups;

      beforeEach(async () => {
        backups = createBackups();
        const app = createApp({
          db,
          auth: createTestAuth(db).auth,
          limiter: createRateLimiter(),
          storage,
          events,
          ocrAvailable: false,
          mergeAvailable: false,
          embedder: createFakeEmbedder(),
          mergeSuggester: inertMergeSuggester,
          backups,
        });
        server = await new Promise<Server>((resolve) => {
          const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });
        const address = server.address();
        if (address === null || typeof address === 'string') {
          throw new Error('expected a TCP port');
        }
        origin = `http://127.0.0.1:${address.port}`;
      });

      afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
      });

      it('streams the export as an attachment, once', async () => {
        await seedAlice();
        const client = createClient(db, alice, { storage, backups });
        const { createExportLink } = await client.expectOk('mutation { createExportLink { path expiresAt } }');
        expect(createExportLink.path).toMatch(/^\/export\/[\w-]{40,}$/);

        const response = await fetch(`${origin}${createExportLink.path}`);
        expect(response.status).toBe(HttpStatus.Ok);
        expect(response.headers.get('content-type')).toBe('application/x-tar');
        expect(response.headers.get('content-disposition')).toBe(
          `attachment; filename="engrafo-export-${new Date().toISOString().slice(0, 10)}.tar"`,
        );
        const files = await untar(Buffer.from(await response.arrayBuffer()));
        expect([...files.keys()].some((name) => name.endsWith('/originals/Taxes/2026/Hardware store.pdf'))).toBe(true);

        const again = await fetch(`${origin}${createExportLink.path}`);
        expect(again.status).toBe(HttpStatus.NotFound);
      });

      it('answers an unknown link as not found, and a signed-out caller cannot mint one', async () => {
        expect((await fetch(`${origin}/export/nothing-here`)).status).toBe(HttpStatus.NotFound);
        const anonymous = createClient(db, null, { storage, backups });
        const error = await anonymous.expectError('mutation { createExportLink { path } }');
        expect(error.code).toBe(ErrorCode.Unauthenticated);
      });
    });
  });

  describe('the import', () => {
    it('rebuilds folders, keeps what the user set, and runs the pipeline over each document', async () => {
      await seedAlice();
      const tar = await exportTar(db, storage, alice);
      const job = newJob();

      await importArchive({ db, storage, events }, bob, Readable.from([tar]), job);

      expect(job).toMatchObject({ total: 2, imported: 2, skipped: [], failed: [] });
      const bobFolders = await db.select().from(folders).where(eq(folders.userId, bob));
      expect(bobFolders.map((f) => f.name).sort()).toEqual(['2026', 'Empty', 'Taxes']);
      const year = bobFolders.find((f) => f.name === '2026');
      expect(bobFolders.find((f) => f.id === year?.parentId)?.name).toBe('Taxes');
      // Sharing with MCP is chosen again, never carried over.
      expect(bobFolders.every((f) => f.mcpEnabled === false)).toBe(true);

      const rows = await db.select().from(documents).where(eq(documents.userId, bob));
      const receipt = rows.find((row) => row.title === 'Hardware store');
      expect(receipt).toMatchObject({
        folderId: year?.id,
        status: DocumentStatus.Uploaded,
        documentDate: '2026-03-12',
        documentDateSource: FieldSource.User,
        vendor: 'Hammer & Sons',
        total: '12.50',
        currency: 'EUR',
        receiptSource: FieldSource.User,
        checksumSha256: sha256(bornDigitalPdf('Total 12 50')),
        archiveKey: null,
        contentKey: null,
      });
      expect(storage.files.objects.get(receipt?.originalKey ?? '')?.body).toEqual(bornDigitalPdf('Total 12 50'));

      // An extracted date is the pipeline's to read again, so it is not carried over.
      const note = rows.find((row) => row.title === 'Note: ideas?');
      expect(note).toMatchObject({
        folderId: null,
        documentDate: null,
        documentDateSource: null,
        mimeType: 'text/plain',
      });

      expect(emitted.sort()).toEqual(rows.map((row) => row.id).sort());
      const steps = await db.select().from(processingSteps).where(eq(processingSteps.userId, bob));
      expect(steps.length).toBeGreaterThan(0);
    });

    it('skips what is already in the archive, so a second run adds nothing', async () => {
      await seedAlice();
      const tar = await exportTar(db, storage, alice);

      const intoItself = newJob();
      await importArchive({ db, storage, events }, alice, Readable.from([tar]), intoItself);
      expect(intoItself.imported).toBe(0);
      expect(intoItself.skipped.map((item) => item.title).sort()).toEqual(['Hardware store', 'Note: ideas?']);
      expect(intoItself.skipped[0].reason).toMatch(/Already in the archive as/);

      await importArchive({ db, storage, events }, bob, Readable.from([tar]), newJob());
      const again = newJob();
      await importArchive({ db, storage, events }, bob, Readable.from([tar]), again);
      expect(again).toMatchObject({ imported: 0, failed: [] });
      expect(await db.select().from(documents).where(eq(documents.userId, bob))).toHaveLength(2);
    });

    it('numbers a title that is taken in its folder', async () => {
      await seedAlice();
      const tar = await exportTar(db, storage, alice);
      const taxes = await folder(db, bob, 'taxes');
      const year = await folder(db, bob, '2026', taxes);
      await seed(db, storage, bob, {
        title: 'hardware STORE',
        folderId: year,
        body: Buffer.from('a different file'),
        mimeType: 'text/plain',
      });

      const job = newJob();
      await importArchive({ db, storage, events }, bob, Readable.from([tar]), job);

      expect(job.imported).toBe(2);
      // The existing folders are found ignoring case rather than made twice.
      expect(await db.select().from(folders).where(eq(folders.userId, bob))).toHaveLength(3);
      const inYear = await db
        .select()
        .from(documents)
        .where(and(eq(documents.userId, bob), eq(documents.folderId, year)));
      expect(inYear.map((row) => row.title).sort()).toEqual(['Hardware store (2)', 'hardware STORE']);
    });

    it('refuses a tar that is not an export, and reports a damaged or missing original', async () => {
      await expect(
        importArchive({ db, storage, events }, bob, Readable.from([Buffer.alloc(2048)]), newJob()),
      ).rejects.toThrow(/not an Engrafo export/);

      const { receipt } = await seedAlice();
      // The bytes change after the checksum was taken, and one document's object goes missing.
      await storage.files.put(receipt.originalKey, Buffer.from('tampered'), 'application/pdf');
      const [note] = await db
        .select()
        .from(documents)
        .where(and(eq(documents.userId, alice), eq(documents.title, 'Note: ideas?')));
      storage.files.objects.delete(note.originalKey);

      const job = newJob();
      await importArchive({ db, storage, events }, bob, Readable.from([await exportTar(db, storage, alice)]), job);
      expect(job.imported).toBe(0);
      expect(job.failed).toEqual([
        { title: 'Hardware store', reason: expect.stringMatching(/do not match the checksum/) },
        { title: 'Note: ideas?', reason: 'Its original is missing from the archive.' },
      ]);
    });

    it('reads a gzipped export too', async () => {
      await seedAlice();
      const { gzipSync } = await import('node:zlib');
      const job = newJob();
      await importArchive(
        { db, storage, events },
        bob,
        Readable.from([gzipSync(await exportTar(db, storage, alice))]),
        job,
      );
      expect(job.imported).toBe(2);
    });
  });

  describe('the import through GraphQL', () => {
    const CREATE = `mutation ($size: Float!) {
      createImportUpload(sizeBytes: $size) { key uploadId partSizeBytes partCount }
    }`;
    const SIGN = `mutation ($key: String!, $uploadId: String!, $size: Float!, $part: Int!) {
      signImportPart(key: $key, uploadId: $uploadId, sizeBytes: $size, partNumber: $part)
    }`;
    const COMPLETE = `mutation ($key: String!, $uploadId: String!, $parts: [ImportPartInput!]!) {
      completeImportUpload(key: $key, uploadId: $uploadId, parts: $parts)
    }`;
    const ABORT = `mutation ($key: String!, $uploadId: String!) {
      abortImportUpload(key: $key, uploadId: $uploadId)
    }`;

    /** The length a fake part URL was signed for. */
    const signedLength = (url: string) => Number(new URL(url).searchParams.get('length'));

    it('takes the upload in parts, runs in the background, and reports on itself', async () => {
      await seedAlice();
      // Two parts: a tar ends in as many zeros as it likes.
      const tar = Buffer.concat([await exportTar(db, storage, alice), Buffer.alloc(BACKUP_DEFAULTS.importPartBytes)]);
      const backups = createBackups();
      const client = createClient(db, bob, { storage, events, backups });

      const { createImportUpload } = await client.expectOk(CREATE, { size: tar.length });
      const { key, uploadId, partSizeBytes, partCount } = createImportUpload;
      expect(key).toMatch(new RegExp(`^imports/${bob}/`));
      expect(partCount).toBe(2);

      const parts = [];
      for (let partNumber = 1; partNumber <= partCount; partNumber += 1) {
        const body = tar.subarray((partNumber - 1) * partSizeBytes, partNumber * partSizeBytes);
        const { signImportPart } = await client.expectOk(SIGN, { key, uploadId, size: tar.length, part: partNumber });
        expect(signedLength(signImportPart)).toBe(body.length);
        parts.push({ partNumber, etag: storage.files.putPart(uploadId, partNumber, body) });
      }
      expect(storage.files.objects.has(key)).toBe(false);
      await client.expectOk(COMPLETE, { key, uploadId, parts });
      expect(storage.files.objects.get(key)?.body.equals(tar)).toBe(true);

      const { importArchive: started } = await client.expectOk(
        'mutation ($key: String!) { importArchive(key: $key) { id state } }',
        { key },
      );
      expect(started.state).toBe('RUNNING');
      await backups.imports.latest(bob)?.finished;

      const { latestImport } = await client.expectOk(
        '{ latestImport { id state total imported skipped { title } failed { title reason } error } }',
      );
      expect(latestImport).toMatchObject({ id: started.id, state: 'DONE', total: 2, imported: 2, failed: [] });
      // The uploaded archive is not kept once it has been read.
      expect(storage.files.objects.has(key)).toBe(false);
    });

    it("answers someone else's upload, or none, as not found, and refuses one too large", async () => {
      const backups = createBackups();
      const client = createClient(db, bob, { storage, events, backups });
      const aliceKey = `imports/${alice}/x.tar`;
      await storage.files.put(aliceKey, Buffer.from('tar'), 'application/x-tar');

      const theirs = await client.expectError('mutation ($key: String!) { importArchive(key: $key) { id } }', {
        key: aliceKey,
      });
      expect(theirs.code).toBe(ErrorCode.NotFound);
      const none = await client.expectError('mutation ($key: String!) { importArchive(key: $key) { id } }', {
        key: `imports/${bob}/missing.tar`,
      });
      expect(none.code).toBe(ErrorCode.NotFound);

      const huge = await client.expectError(CREATE, { size: 1e15 });
      expect(huge.code).toBe(ErrorCode.BadUserInput);
      expect(huge.message).toContain('50 GiB import limit');
      const empty = await client.expectError(CREATE, { size: 0 });
      expect(empty.code).toBe(ErrorCode.BadUserInput);
    });

    it('drops the parts of an aborted upload, and aborting again changes nothing', async () => {
      const client = createClient(db, bob, { storage });
      const { createImportUpload } = await client.expectOk(CREATE, { size: 10 });
      const { key, uploadId } = createImportUpload;
      const etag = storage.files.putPart(uploadId, 1, Buffer.alloc(10));

      await client.expectOk(ABORT, { key, uploadId });
      expect(storage.files.uploads.size).toBe(0);
      await client.expectOk(ABORT, { key, uploadId });

      const late = await client.expectError(COMPLETE, { key, uploadId, parts: [{ partNumber: 1, etag }] });
      expect(late.code).toBe(ErrorCode.NotFound);
      expect(storage.files.objects.has(key)).toBe(false);
    });

    it("answers someone else's upload as not found on every call, and leaves it alone", async () => {
      const { createImportUpload } = await createClient(db, alice, { storage }).expectOk(CREATE, { size: 10 });
      const { key, uploadId } = createImportUpload;
      const parts = [{ partNumber: 1, etag: storage.files.putPart(uploadId, 1, Buffer.alloc(10)) }];

      const client = createClient(db, bob, { storage });
      const sign = await client.expectError(SIGN, { key, uploadId, size: 10, part: 1 });
      const complete = await client.expectError(COMPLETE, { key, uploadId, parts });
      const abort = await client.expectError(ABORT, { key, uploadId });
      expect([sign.code, complete.code, abort.code]).toEqual(Array(3).fill(ErrorCode.NotFound));
      expect(storage.files.uploads.has(uploadId)).toBe(true);
      expect(storage.files.objects.has(key)).toBe(false);
    });

    it.each([
      { name: 'before the first', part: 0 },
      { name: 'after the last', part: 2 },
    ])('refuses to sign a part $name', async ({ part }) => {
      const client = createClient(db, bob, { storage });
      const { createImportUpload } = await client.expectOk(CREATE, { size: 10 });
      const { key, uploadId } = createImportUpload;

      const refused = await client.expectError(SIGN, { key, uploadId, size: 10, part });

      expect(refused.code).toBe(ErrorCode.BadUserInput);
    });

    /** The ETag of the ten zeros the upload below is sent. */
    const ZEROS_ETAG = `"${createHash('md5').update(Buffer.alloc(10)).digest('hex')}"`;

    it.each([
      { name: 'no parts', parts: [] },
      { name: 'the first part missing', parts: [{ partNumber: 2, etag: ZEROS_ETAG }] },
      {
        name: 'a gap',
        parts: [
          { partNumber: 1, etag: ZEROS_ETAG },
          { partNumber: 3, etag: ZEROS_ETAG },
        ],
      },
      { name: 'an empty ETag', parts: [{ partNumber: 1, etag: '' }] },
      { name: 'an ETag the bucket did not answer', parts: [{ partNumber: 1, etag: '"someone else"' }] },
    ])('refuses to complete an upload with $name', async ({ parts }) => {
      const client = createClient(db, bob, { storage });
      const { createImportUpload } = await client.expectOk(CREATE, { size: 10 });
      const { key, uploadId } = createImportUpload;
      storage.files.putPart(uploadId, 1, Buffer.alloc(10));

      const refused = await client.expectError(COMPLETE, { key, uploadId, parts });

      expect(refused.code).toBe(ErrorCode.BadUserInput);
      expect(storage.files.objects.has(key)).toBe(false);
    });

    it('answers completing an upload again as a success', async () => {
      const client = createClient(db, bob, { storage });
      const { createImportUpload } = await client.expectOk(CREATE, { size: 10 });
      const { key, uploadId } = createImportUpload;
      const parts = [{ partNumber: 1, etag: storage.files.putPart(uploadId, 1, Buffer.alloc(10)) }];
      await client.expectOk(COMPLETE, { key, uploadId, parts });

      const again = await client.expectOk(COMPLETE, { key, uploadId, parts });

      expect(again.completeImportUpload).toBe(true);
      expect(storage.files.objects.has(key)).toBe(true);
    });

    describe('starting an import again', () => {
      const START = 'mutation ($key: String!) { importArchive(key: $key) { id state } }';

      /** Bob's client, with one of alice's exports uploaded, and the reading of it held until `finish`. */
      async function heldImport() {
        await seedAlice();
        const key = `imports/${bob}/archive.tar`;
        await storage.files.put(key, await exportTar(db, storage, alice), 'application/x-tar');
        let release = () => {};
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const files = {
          ...storage.files,
          getStream: async (streamKey: string) => {
            await held;
            return storage.files.getStream(streamKey);
          },
        };
        const backups = createBackups();
        const client = createClient(db, bob, { storage: { ...storage, files }, events, backups });
        const finish = async () => {
          release();
          await backups.imports.latest(bob)?.finished;
        };
        return { client, key, finish };
      }

      it('answers the run that is going, and leaves it the archive', async () => {
        const { client, key, finish } = await heldImport();
        const { importArchive: first } = await client.expectOk(START, { key });

        const { importArchive: again } = await client.expectOk(START, { key });

        expect(again).toEqual(first);
        await finish();
        const { latestImport } = await client.expectOk('{ latestImport { id state imported error } }');
        expect(latestImport).toEqual({ id: first.id, state: 'DONE', imported: 2, error: null });
      });

      it('answers one run to two calls at once', async () => {
        const { client, key, finish } = await heldImport();

        const [one, other] = await Promise.all([client.expectOk(START, { key }), client.expectOk(START, { key })]);

        expect(other.importArchive.id).toBe(one.importArchive.id);
        expect(storage.files.objects.has(key)).toBe(true);
        await finish();
      });

      it('answers the finished run once the archive is gone', async () => {
        const { client, key, finish } = await heldImport();
        const { importArchive: first } = await client.expectOk(START, { key });
        await finish();
        expect(storage.files.objects.has(key)).toBe(false);

        const { importArchive: again } = await client.expectOk(START, { key });

        expect(again).toEqual({ id: first.id, state: 'DONE' });
      });

      it('refuses another archive while one is read, and drops only that one', async () => {
        const { client, key, finish } = await heldImport();
        const otherKey = `imports/${bob}/other.tar`;
        await storage.files.put(otherKey, Buffer.from('tar'), 'application/x-tar');
        await client.expectOk(START, { key });

        const refused = await client.expectError(START, { key: otherKey });

        expect(refused.code).toBe(ErrorCode.Conflict);
        expect(storage.files.objects.has(otherKey)).toBe(false);
        expect(storage.files.objects.has(key)).toBe(true);
        await finish();
      });
    });

    it('takes nothing from a signed-out caller', async () => {
      const refused = await createClient(db, null, { storage }).expectError(CREATE, { size: 10 });
      expect(refused.code).toBe(ErrorCode.Unauthenticated);
    });
  });
});
