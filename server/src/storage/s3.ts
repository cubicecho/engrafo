import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  NotFound,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { S3Config } from '../core/config.ts';
import { STORAGE_DEFAULTS } from '../core/defaults.ts';
import { HttpStatus, SECONDS_PER_MINUTE } from '../core/wire.ts';

/** Part of an object, by byte offsets from its start, both inclusive, as an HTTP `Range` counts them. */
export interface ByteRange {
  first: number;
  last: number;
}

/** One part of a multipart upload, as the bucket acknowledged it. */
export interface UploadedPart {
  /** Its place in the object, from 1. */
  partNumber: number;
  /** The `ETag` header the part's PUT was answered with, quotes included. */
  etag: string;
}

/**
 * Everything the app asks of object storage. An interface rather than the S3
 * client itself so tests hand in a map, and so nothing outside this file knows
 * which SDK is behind it.
 */
export interface Storage {
  /** Resolves when the bucket exists and the key may reach it; throws what the service said otherwise. */
  headBucket(): Promise<void>;
  /** A URL the browser can PUT exactly this object to — the type and length are part of the signature. */
  presignPut(key: string, options: { contentType: string; contentLength: number }): Promise<string>;
  /** Starts an upload in parts and answers its id. Nothing is at the key until it is completed. */
  createMultipartUpload(key: string, contentType: string): Promise<string>;
  /** A URL the browser can PUT one part to, of exactly `contentLength` bytes: the length is part of the signature. */
  presignPart(key: string, uploadId: string, options: { partNumber: number; contentLength: number }): Promise<string>;
  /** Makes the object out of its parts, given in order. Throws what the service said when it refuses them. */
  completeMultipartUpload(key: string, uploadId: string, parts: UploadedPart[]): Promise<void>;
  /** Drops an unfinished upload and its parts. One that is already gone is a success. */
  abortMultipartUpload(key: string, uploadId: string): Promise<void>;
  /** A URL the browser can GET the object from, for `STORAGE_DEFAULTS.downloadUrlTtlMinutes` unless `ttlMinutes` says. */
  presignGet(
    key: string,
    options: { filename: string; contentType: string; download: boolean; ttlMinutes?: number },
  ): Promise<string>;
  /** The stored object's size and type, or null when nothing is at the key. */
  head(key: string): Promise<{ size: number; contentType: string | null } | null>;
  /** The object's bytes, or only those in `range`. */
  getStream(key: string, range?: ByteRange): Promise<Readable>;
  download(key: string, path: string): Promise<void>;
  put(key: string, body: string | Uint8Array, contentType: string): Promise<void>;
  /** Streams a file into the bucket, in parts when it is larger than `STORAGE_DEFAULTS.filePartBytes`. */
  putFile(key: string, path: string, contentType: string): Promise<void>;
  delete(keys: string[]): Promise<void>;
}

/**
 * Two buckets, because they hold two different things. `files` is what the user
 * uploaded and what OCR produced; `text` is the plain text extracted from it.
 * Postgres keeps only the metadata — a key and a byte count — so a document's
 * row stays small enough to list a thousand of them without dragging megabytes
 * of text along.
 */
export interface StorageSet {
  files: Storage;
  text: Storage;
}

const PUT_EXPIRY_SECONDS = STORAGE_DEFAULTS.uploadUrlTtlMinutes * SECONDS_PER_MINUTE;
const GET_EXPIRY_SECONDS = STORAGE_DEFAULTS.downloadUrlTtlMinutes * SECONDS_PER_MINUTE;

/** The headers the SDK's flexible checksums add: the checksum itself, and the algorithm it names. */
const FLEXIBLE_CHECKSUM_HEADER = /^x-amz-(checksum-|sdk-checksum-algorithm$)/i;

/**
 * Builds a client for one endpoint.
 *
 * @param endpoint - The address to send to, or null for AWS's regional default.
 * @param config - Region, path style and credentials.
 * @returns The client.
 */
function createClient(endpoint: string | null, config: S3Config): S3Client {
  return new S3Client({
    endpoint: endpoint ?? undefined,
    region: config.region ?? undefined,
    // Unset, the SDK's own chain finds the key: an IAM role, AWS_PROFILE, the AWS_* variables.
    credentials: config.credentials ?? undefined,
    forcePathStyle: config.forcePathStyle,
    // The SDK now adds CRC32 checksums to every PUT and validates them on every GET by
    // default. A presigned URL would carry that checksum of an empty body, and the browser's
    // real upload would then fail it; Backblaze B2 and older MinIO releases also refuse the
    // headers outright. Only send one when an operation requires it.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

/**
 * Replaces the SDK's flexible-checksum headers on a request with Content-MD5 of its body.
 *
 * @param request - The request as the build step hands it on: headers, and a string or byte body.
 */
export function useContentMd5(request: { headers?: Record<string, string>; body?: unknown }): void {
  const { headers, body } = request;
  const isHashable = typeof body === 'string' || body instanceof Uint8Array;
  if (headers === undefined || isHashable === false) {
    return;
  }
  for (const name of Object.keys(headers)) {
    if (FLEXIBLE_CHECKSUM_HEADER.test(name)) {
      delete headers[name];
    }
  }
  headers['content-md5'] = createHash('md5').update(body).digest('base64');
}

/**
 * A DeleteObjects command whose checksum every S3-compatible service takes.
 *
 * @param input - The bucket and the keys.
 * @returns The command, sending Content-MD5 instead of the SDK's CRC32.
 *
 * @remarks
 * DeleteObjects is the one call here that requires a body checksum, and SDK v3 now sends
 * `x-amz-checksum-crc32`, which Backblaze B2, Cloudflare R2 and older MinIO and Ceph refuse.
 * Content-MD5 is what every S3-compatible service takes, AWS included. The middleware is at
 * the build step with low priority, so it runs after the SDK's checksum and before signing.
 */
function deleteObjectsCommand(input: ConstructorParameters<typeof DeleteObjectsCommand>[0]): DeleteObjectsCommand {
  const command = new DeleteObjectsCommand(input);
  command.middlewareStack.add(
    (next) => async (args) => {
      useContentMd5(args.request as { headers?: Record<string, string>; body?: unknown });
      return next(args);
    },
    { step: 'build', priority: 'low', name: 'engrafoContentMd5' },
  );
  return command;
}

/**
 * The HTTP status an SDK error carries, whatever the service named the error.
 *
 * @param error - What a call threw.
 * @returns The status, or null when the error came from no response (a refused connection, a DNS failure).
 */
export function httpStatus(error: unknown): number | null {
  const isObject = typeof error === 'object' && error !== null;
  const metadata: unknown = isObject && '$metadata' in error ? error.$metadata : null;
  const hasStatus = typeof metadata === 'object' && metadata !== null && 'httpStatusCode' in metadata;
  if (hasStatus === false) {
    return null;
  }
  const status = metadata.httpStatusCode;
  return typeof status === 'number' ? status : null;
}

/**
 * Whether a HEAD failed only because nothing is at the key.
 *
 * @param error - What the HEAD threw.
 * @returns True for a 404. A HEAD has no body, so some services' 404 reaches the SDK as `Unknown`, not `NotFound`.
 */
function isMissingObject(error: unknown): boolean {
  return error instanceof NotFound || httpStatus(error) === HttpStatus.NotFound;
}

/** Content-Disposition's filename, quoted safely and with a UTF-8 form for non-ASCII names. */
function contentDisposition(filename: string, download: boolean): string {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `${download ? 'attachment' : 'inline'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Builds the two buckets' storage over one pair of S3 clients.
 *
 * @param config - Endpoints, credentials and bucket names.
 * @returns The `files` and `text` storage.
 *
 * @remarks
 * Presigned URLs are signed by a second client against `publicEndpoint`, because a signature
 * covers the host and a URL cannot be rewritten after signing.
 */
export function createS3Storage(config: S3Config): StorageSet {
  const client = createClient(config.endpoint, config);
  // Signing makes no request, so this client never has to reach its endpoint —
  // it only has to be the host the browser will.
  const signer = config.publicEndpoint === config.endpoint ? client : createClient(config.publicEndpoint, config);

  return {
    files: bucketStorage(client, signer, config.bucket),
    text: bucketStorage(client, signer, config.textBucket),
  };
}

/**
 * Narrows a GetObject body to the stream it is under Node.
 *
 * @param body - `GetObjectCommandOutput.Body`, which the SDK types for every runtime at once.
 * @returns The body as a Node stream.
 * @throws When the object came back with no body, or one that is not a Node stream.
 */
function bodyStream(body: unknown): Readable {
  if (body instanceof Readable) {
    return body;
  }
  throw new Error('The bucket returned an object with no readable body.');
}

/** One bucket's worth of `Storage`. The clients are shared; only the bucket differs. */
function bucketStorage(client: S3Client, signer: S3Client, Bucket: string): Storage {
  return {
    async headBucket() {
      await client.send(new HeadBucketCommand({ Bucket }));
    },

    presignPut(key, { contentType, contentLength }) {
      return getSignedUrl(
        signer,
        new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: contentLength }),
        { expiresIn: PUT_EXPIRY_SECONDS, signableHeaders: new Set(['content-type', 'content-length']) },
      );
    },

    async createMultipartUpload(key, contentType) {
      const { UploadId } = await client.send(
        new CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: contentType }),
      );
      if (!UploadId) {
        throw new Error(`The bucket started an upload to ${key} without giving it an id.`);
      }
      return UploadId;
    },

    presignPart(key, uploadId, { partNumber, contentLength }) {
      return getSignedUrl(
        signer,
        new UploadPartCommand({
          Bucket,
          Key: key,
          UploadId: uploadId,
          PartNumber: partNumber,
          ContentLength: contentLength,
        }),
        { expiresIn: PUT_EXPIRY_SECONDS, signableHeaders: new Set(['content-length']) },
      );
    },

    async completeMultipartUpload(key, uploadId, parts) {
      const Parts = parts.map(({ partNumber, etag }) => ({ PartNumber: partNumber, ETag: etag }));
      await client.send(
        new CompleteMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts } }),
      );
    },

    async abortMultipartUpload(key, uploadId) {
      try {
        await client.send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId }));
      } catch (error) {
        const isAlreadyGone = httpStatus(error) === HttpStatus.NotFound;
        if (!isAlreadyGone) {
          throw error;
        }
      }
    },

    presignGet(key, { filename, contentType, download, ttlMinutes }) {
      return getSignedUrl(
        signer,
        new GetObjectCommand({
          Bucket,
          Key: key,
          ResponseContentType: contentType,
          ResponseContentDisposition: contentDisposition(filename, download),
        }),
        { expiresIn: ttlMinutes === undefined ? GET_EXPIRY_SECONDS : ttlMinutes * SECONDS_PER_MINUTE },
      );
    },

    async head(key) {
      try {
        const result = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return { size: result.ContentLength ?? 0, contentType: result.ContentType ?? null };
      } catch (error) {
        if (isMissingObject(error)) {
          return null;
        }
        throw error;
      }
    },

    async getStream(key, range) {
      const Range = range === undefined ? undefined : `bytes=${range.first}-${range.last}`;
      const result = await client.send(new GetObjectCommand({ Bucket, Key: key, Range }));
      return bodyStream(result.Body);
    },

    async download(key, path) {
      const result = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      await pipeline(bodyStream(result.Body), createWriteStream(path));
    },

    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }));
    },

    async putFile(key, path, contentType) {
      const body = createReadStream(path);
      try {
        await new Upload({
          client,
          params: { Bucket, Key: key, Body: body, ContentType: contentType },
          partSize: STORAGE_DEFAULTS.filePartBytes,
          queueSize: STORAGE_DEFAULTS.filePartConcurrency,
        }).done();
      } finally {
        // An upload that fails part-way stops reading and leaves the file open.
        body.destroy();
      }
    },

    async delete(keys) {
      // One key is a plain DeleteObject, which needs no body and so no checksum at all.
      if (keys.length === 1) {
        await client.send(new DeleteObjectCommand({ Bucket, Key: keys[0] }));
        return;
      }
      // S3 takes at most a thousand keys a call, and a folder's delete can pass more.
      for (let start = 0; start < keys.length; start += STORAGE_DEFAULTS.deleteBatchSize) {
        const batch = keys.slice(start, start + STORAGE_DEFAULTS.deleteBatchSize);
        const result = await client.send(
          deleteObjectsCommand({ Bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }),
        );
        // DeleteObjects answers 200 even when a key failed, and says which in its body.
        const failed = result.Errors ?? [];
        if (failed.length > 0) {
          const first = failed[0];
          throw new Error(`The bucket refused to delete ${failed.length} object(s): ${first?.Key} (${first?.Code}).`);
        }
      }
    },
  };
}

/**
 * Names the object an upload is stored at.
 *
 * @param userId - The document's owner.
 * @param documentId - The document.
 * @returns The key in the files bucket.
 */
export function originalKey(userId: string, documentId: string): string {
  return `originals/${userId}/${documentId}`;
}

/**
 * Names the object a document's OCR'd PDF/A is stored at.
 *
 * @param userId - The document's owner.
 * @param documentId - The document.
 * @returns The key in the files bucket.
 */
export function archiveKey(userId: string, documentId: string): string {
  return `archive/${userId}/${documentId}.pdf`;
}

/**
 * Names the object a document's extracted text is stored at.
 *
 * @param userId - The document's owner.
 * @param documentId - The document.
 * @returns The key in the text bucket, not beside the file it came from.
 */
export function textKey(userId: string, documentId: string): string {
  return `text/${userId}/${documentId}.txt`;
}

/**
 * Names the object a document's thumbnail is stored at.
 *
 * @param userId - The document's owner.
 * @param documentId - The document.
 * @returns The key in the files bucket, beside the archive.
 */
export function thumbnailKey(userId: string, documentId: string): string {
  return `thumbnails/${userId}/${documentId}.jpg`;
}

/**
 * Names the object an archive being imported is uploaded to, before it is read back in.
 *
 * @param userId - Whose import.
 * @param uploadId - A fresh id per upload.
 * @returns The key in the files bucket. Deleted once the import has read it.
 */
export function importKey(userId: string, uploadId: string): string {
  return `imports/${userId}/${uploadId}.tar`;
}

/** Every key {@link importKey} gives for one user starts with this. */
export function importKeyPrefix(userId: string): string {
  return `imports/${userId}/`;
}
