import { randomUUID } from 'node:crypto';
import { assertObjectType, extendSchema, type GraphQLSchema, parse } from 'graphql';
import { z } from 'zod';
import { maxImportBytes } from '../core/config.ts';
import type { Context } from '../core/context.ts';
import { badInput, errorMessage, notFound, requireAuth } from '../core/errors.ts';
import { parseOrThrow } from '../core/validation.ts';
import { BYTES_PER_GIBIBYTE, BYTES_PER_MEBIBYTE, HttpStatus, S3_MAX_PARTS } from '../core/wire.ts';
import { httpStatus, importKey, importKeyPrefix, type Storage } from '../storage/s3.ts';
import { EXPORT_PATH } from './endpoint.ts';
import { importArchive } from './import.ts';
import { partLength, planParts } from './parts.ts';
import type { ImportJob } from './state.ts';

// The GraphQL half of backups: minting the export link, signing the import's upload, starting
// the import and reporting on it. The export's bytes never pass through GraphQL (a link streams
// them), and neither do the import's (the browser PUTs them straight to the bucket).

const BACKUP_SDL = parse(`
  type ExportLink {
    "Where the browser downloads the export: a path on this server, single use."
    path: String!
    "When the link stops working, ISO 8601."
    expiresAt: String!
  }

  "An archive's upload to the bucket, in parts. Nothing is there to import until completeImportUpload."
  type ImportUpload {
    "Names the archive in every later call, importArchive's included."
    key: String!
    "Names this upload of it in signImportPart, completeImportUpload and abortImportUpload."
    uploadId: String!
    "The size of every part but the last, which is what remains."
    partSizeBytes: Float!
    partCount: Int!
  }

  "One part of an import's archive, as the bucket acknowledged it."
  input ImportPartInput {
    "From 1."
    partNumber: Int!
    "The ETag header the part's PUT was answered with, unchanged."
    etag: String!
  }

  enum ImportState {
    RUNNING
    DONE
    FAILED
  }

  type ImportItem {
    title: String!
    reason: String!
  }

  type ImportJob {
    id: UUID!
    state: ImportState!
    "How many documents the archive lists; null until its metadata.json has been read."
    total: Int
    imported: Int!
    "Documents already in the archive, by checksum."
    skipped: [ImportItem!]!
    failed: [ImportItem!]!
    "Why the whole import stopped, when it did."
    error: String
    startedAt: String!
    finishedAt: String
  }

  extend type ServerConfig {
    "The largest archive an import accepts, in bytes."
    maxImportBytes: Float!
  }

  extend type Query {
    "The caller's most recent import, running or finished, or null."
    latestImport: ImportJob
  }

  extend type Mutation {
    "A single-use link, good for a few minutes, that downloads the caller's whole archive as a tar."
    createExportLink: ExportLink!
    "Starts the upload of an archive to import, of exactly \`sizeBytes\`."
    createImportUpload(sizeBytes: Float!): ImportUpload!
    """
    A URL to PUT one part of the archive to, good for a few minutes. Ask for it when the part is
    about to be sent, and again to retry it. \`sizeBytes\` is the whole archive's, as given to
    createImportUpload. The PUT carries the part's bytes and no Content-Type.
    """
    signImportPart(key: String!, uploadId: String!, sizeBytes: Float!, partNumber: Int!): String!
    """
    Makes the archive out of its parts, all of them and in order. importArchive can read it after.
    Completing it again is a success, so a call whose answer was lost can be repeated.
    """
    completeImportUpload(key: String!, uploadId: String!, parts: [ImportPartInput!]!): Boolean!
    "Gives up on an upload and drops the parts already sent. One that is already gone is a success."
    abortImportUpload(key: String!, uploadId: String!): Boolean!
    """
    Reads an uploaded export into the caller's archive, in the background: poll latestImport.
    Documents already there, by checksum, are skipped. The uploaded archive is deleted after.
    Repeating it for the archive of latestImport answers that same run, so a call whose answer
    was lost can be made again.
    """
    importArchive(key: String!): ImportJob!
  }
`);

/** What an archive is declared as. The import reads its bytes, so the type is only the PUT's. */
const IMPORT_CONTENT_TYPE = 'application/x-tar';

/** A size for the limit message, in the largest unit that keeps it whole enough to read. */
function sizeLimitText(bytes: number): string {
  const isWholeGibibytes = bytes % BYTES_PER_GIBIBYTE === 0;
  if (isWholeGibibytes) {
    return `${bytes / BYTES_PER_GIBIBYTE} GiB`;
  }
  return `${Math.floor(bytes / BYTES_PER_MEBIBYTE)} MiB`;
}

const archiveSizeSchema = z
  .number()
  .int()
  .positive('The archive is empty.')
  .refine((size) => size <= maxImportBytes(), {
    error: () => `The archive is larger than the ${sizeLimitText(maxImportBytes())} import limit.`,
  });

const createImportUploadSchema = z.object({ sizeBytes: archiveSizeSchema });

const uploadSchema = z.object({ key: z.string(), uploadId: z.string().min(1, 'An upload id is required.') });

const signPartSchema = uploadSchema
  .extend({ sizeBytes: archiveSizeSchema, partNumber: z.number().int().positive('Parts are numbered from 1.') })
  .refine(({ sizeBytes, partNumber }) => partNumber <= planParts(sizeBytes).partCount, {
    error: 'The archive has no such part.',
  });

const completeUploadSchema = uploadSchema.extend({
  parts: z
    .array(z.object({ partNumber: z.number(), etag: z.string().min(1, 'Every part needs its ETag.') }))
    .min(1, 'An upload has at least one part.')
    .max(S3_MAX_PARTS, `An upload has at most ${S3_MAX_PARTS} parts.`)
    .refine((parts) => parts.every(({ partNumber }, index) => partNumber === index + 1), {
      error: 'The parts must be all there and in order.',
    }),
});

const UPLOAD_NOT_FOUND = 'That upload is not there. Upload the archive again.';

/**
 * Refuses a key that is not one of the caller's own imports.
 *
 * @param userId - The caller.
 * @param key - The key they sent.
 * @throws A NOT_FOUND error, the same as for an upload that does not exist.
 */
function requireOwnKey(userId: string, key: string): void {
  if (!key.startsWith(importKeyPrefix(userId))) {
    throw notFound(UPLOAD_NOT_FOUND);
  }
}

/**
 * Whether an upload the bucket no longer knows is gone because it was completed before.
 *
 * @param files - The files bucket.
 * @param key - The upload's key.
 * @param error - What completing it threw.
 * @returns True when the archive is at its key: an earlier try worked and its answer was lost.
 */
async function isAlreadyCompleted(files: Storage, key: string, error: unknown): Promise<boolean> {
  const isGone = httpStatus(error) === HttpStatus.NotFound;
  return isGone && (await files.head(key)) !== null;
}

/**
 * What the caller is told when the bucket would not complete an upload.
 *
 * @param error - What the bucket's client threw.
 * @returns NOT_FOUND for an upload that is gone, BAD_USER_INPUT for parts it refused, or the error unchanged.
 */
function completionError(error: unknown): unknown {
  const status = httpStatus(error);
  if (status === HttpStatus.NotFound) {
    return notFound(UPLOAD_NOT_FOUND);
  }
  if (status === HttpStatus.BadRequest) {
    return badInput('The bucket did not accept the parts. Upload the archive again.');
  }
  return error;
}

/** A run as GraphQL draws it. */
function jobView(job: ImportJob) {
  return {
    id: job.id,
    state: job.state.toUpperCase(),
    total: job.total,
    imported: job.imported,
    skipped: job.skipped,
    failed: job.failed,
    error: job.error,
    startedAt: job.startedAt.toISOString(),
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}

/**
 * Adds the export link, the import's upload and run, and the import limit to the schema.
 *
 * @param schema - The schema, which must already have Query, Mutation and ServerConfig.
 * @returns The extended schema.
 *
 * @remarks
 * Nothing here reads a row through `scope`: the export and the import both filter by the
 * caller's id themselves, and an import key is the caller's only if it is under their prefix.
 */
export function applyBackupExtension(schema: GraphQLSchema): GraphQLSchema {
  const extended = extendSchema(schema, BACKUP_SDL);
  const queries = assertObjectType(extended.getType('Query')).getFields();
  const mutations = assertObjectType(extended.getType('Mutation')).getFields();
  const serverConfig = assertObjectType(extended.getType('ServerConfig')).getFields();

  serverConfig.maxImportBytes.resolve = () => maxImportBytes();

  queries.latestImport.resolve = (_parent: unknown, _args: unknown, context: Context) => {
    const job = context.backups.imports.latest(requireAuth(context));
    return job ? jobView(job) : null;
  };

  mutations.createExportLink.resolve = (_parent: unknown, _args: unknown, context: Context) => {
    const { token, expiresAt } = context.backups.links.mint(requireAuth(context));
    return { path: `${EXPORT_PATH}/${token}`, expiresAt: expiresAt.toISOString() };
  };

  mutations.createImportUpload.resolve = async (_parent: unknown, args: unknown, context: Context) => {
    const userId = requireAuth(context);
    const { sizeBytes } = parseOrThrow(createImportUploadSchema, args);
    const key = importKey(userId, randomUUID());
    const uploadId = await context.storage.files.createMultipartUpload(key, IMPORT_CONTENT_TYPE);
    return { key, uploadId, ...planParts(sizeBytes) };
  };

  mutations.signImportPart.resolve = (_parent: unknown, args: unknown, context: Context) => {
    const userId = requireAuth(context);
    const { key, uploadId, sizeBytes, partNumber } = parseOrThrow(signPartSchema, args);
    requireOwnKey(userId, key);
    const contentLength = partLength(sizeBytes, partNumber);
    return context.storage.files.presignPart(key, uploadId, { partNumber, contentLength });
  };

  mutations.completeImportUpload.resolve = async (_parent: unknown, args: unknown, context: Context) => {
    const userId = requireAuth(context);
    const { key, uploadId, parts } = parseOrThrow(completeUploadSchema, args);
    requireOwnKey(userId, key);
    try {
      await context.storage.files.completeMultipartUpload(key, uploadId, parts);
    } catch (error) {
      if (await isAlreadyCompleted(context.storage.files, key, error)) {
        return true;
      }
      throw completionError(error);
    }
    return true;
  };

  mutations.abortImportUpload.resolve = async (_parent: unknown, args: unknown, context: Context) => {
    const userId = requireAuth(context);
    const { key, uploadId } = parseOrThrow(uploadSchema, args);
    requireOwnKey(userId, key);
    await context.storage.files.abortMultipartUpload(key, uploadId);
    return true;
  };

  mutations.importArchive.resolve = async (_parent: unknown, args: { key: string }, context: Context) => {
    const userId = requireAuth(context);
    const { db, storage, events } = context;
    requireOwnKey(userId, args.key);
    const stored = await storage.files.head(args.key);
    // Read after the await: a call that overlapped this one may have started the run meanwhile.
    const latest = context.backups.imports.latest(userId);
    if (latest?.uploadKey === args.key) {
      return jobView(latest);
    }
    if (stored === null) {
      throw notFound(UPLOAD_NOT_FOUND);
    }
    if (stored.size > maxImportBytes()) {
      await storage.files.delete([args.key]);
      throw badInput(`The archive is larger than the ${sizeLimitText(maxImportBytes())} import limit.`);
    }
    const forget = () =>
      storage.files.delete([args.key]).catch((error: unknown) => {
        console.error(`[backup] could not delete ${args.key} after its import: ${errorMessage(error)}`);
      });
    try {
      const job = context.backups.imports.start(userId, args.key, async (running) => {
        try {
          await importArchive({ db, storage, events }, userId, await storage.files.getStream(args.key), running);
        } finally {
          await forget();
        }
      });
      return jobView(job);
    } catch (error) {
      // Refused because another is running: this upload would only sit in the bucket.
      await forget();
      throw error;
    }
  };

  return extended;
}
