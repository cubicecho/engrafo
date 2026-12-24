import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { S3Config } from '../../core/config.ts';
import { STORAGE_DEFAULTS } from '../../core/defaults.ts';
import { checkBuckets } from '../../storage/check.ts';
import { createS3Storage, httpStatus, useContentMd5 } from '../../storage/s3.ts';
import { createFakeStorage } from '../helpers.ts';

// A plain HTTP server stands in for the bucket, so what the SDK actually sends — the headers a
// service like B2 refuses — is what the test reads, without a real service to run.

interface Seen {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

let server: Server;
let endpoint: string;
const seen: Seen[] = [];
/** What the fake bucket answers a HEAD with. */
let headStatus = 200;
/** What the fake bucket answers a part with. */
let partStatus = 200;
/** What the fake bucket answers an abort with. */
let abortStatus = 204;

/** The XML S3 answers a multipart upload's start and end with. */
const CREATED_XML = '<InitiateMultipartUploadResult><UploadId>upload-1</UploadId></InitiateMultipartUploadResult>';
const COMPLETED_XML = '<CompleteMultipartUploadResult><ETag>"whole"</ETag></CompleteMultipartUploadResult>';
const DELETED_XML = '<DeleteResult></DeleteResult>';

/** The body a POST is answered with, by what its query asks for. */
function postAnswer(query: URLSearchParams): string {
  if (query.has('uploads')) {
    return CREATED_XML;
  }
  return query.has('uploadId') ? COMPLETED_XML : DELETED_XML;
}

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => {
      seen.push({ method: request.method ?? '', url: request.url ?? '', headers: request.headers, body });
      if (request.method === 'HEAD') {
        response.writeHead(headStatus).end();
        return;
      }
      const { searchParams } = new URL(request.url ?? '', endpoint);
      if (request.method === 'POST') {
        response.writeHead(200, { 'content-type': 'application/xml' });
        response.end(`<?xml version="1.0" encoding="UTF-8"?>${postAnswer(searchParams)}`);
        return;
      }
      if (searchParams.has('partNumber')) {
        response.writeHead(partStatus, { etag: `"part-${searchParams.get('partNumber')}"` }).end();
        return;
      }
      const isAbort = request.method === 'DELETE' && searchParams.has('uploadId');
      response.writeHead(isAbort ? abortStatus : 204).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  seen.length = 0;
  headStatus = 200;
  partStatus = 200;
  abortStatus = 204;
});

function config(): S3Config {
  return {
    provider: 'generic',
    endpoint,
    publicEndpoint: endpoint,
    region: 'us-east-1',
    bucket: 'files',
    textBucket: 'files-text',
    forcePathStyle: true,
    credentials: { accessKeyId: 'id', secretAccessKey: 'secret' },
  };
}

describe('delete', () => {
  it('deletes one key with DeleteObject, which has no body to checksum', async () => {
    await createS3Storage(config()).files.delete(['a/b']);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe('DELETE');
    expect(seen[0]?.url.split('?')[0]).toBe('/files/a/b');
  });

  it('sends DeleteObjects with Content-MD5 and none of the CRC32 headers B2 refuses', async () => {
    await createS3Storage(config()).files.delete(['a', 'b']);
    expect(seen).toHaveLength(1);
    const [request] = seen;
    expect(request?.method).toBe('POST');
    expect(request?.headers['content-md5']).toBe(
      createHash('md5')
        .update(request?.body ?? '')
        .digest('base64'),
    );
    const checksumHeaders = Object.keys(request?.headers ?? {}).filter((name) => name.startsWith('x-amz-checksum-'));
    expect(checksumHeaders).toEqual([]);
    expect(request?.headers['x-amz-sdk-checksum-algorithm']).toBeUndefined();
  });

  it('sends nothing for no keys', async () => {
    await createS3Storage(config()).files.delete([]);
    expect(seen).toEqual([]);
  });
});

describe('putFile', () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'engrafo-s3-'));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true });
  });

  /** A file of `bytes` letters, uploaded. */
  async function upload(bytes: number) {
    const path = join(dir, `${bytes}.pdf`);
    await writeFile(path, 'a'.repeat(bytes));
    await createS3Storage(config()).files.putFile('a/b', path, 'application/pdf');
  }

  /** What was asked for, in order of method and query, since parts are sent side by side. */
  const requests = () =>
    seen.map(({ method, url, body }) => ({ method, query: url.split('?')[1], bytes: body.length }));

  const checksumHeaders = () =>
    seen
      .flatMap(({ headers }) => Object.keys(headers))
      .filter((name) => /^x-amz-(checksum|sdk-checksum|trailer)/.test(name));

  it('sends a small file as one PUT', async () => {
    await upload(1024);
    expect(requests()).toEqual([{ method: 'PUT', query: 'x-id=PutObject', bytes: 1024 }]);
    expect(seen[0]?.headers['content-type']).toBe('application/pdf');
    expect(checksumHeaders()).toEqual([]);
  });

  it('sends a large one in parts, never the whole file in one request', async () => {
    const { filePartBytes } = STORAGE_DEFAULTS;
    await upload(filePartBytes * 2 + 5);

    const [create, ...rest] = seen;
    const complete = rest.pop();
    expect(create?.url).toContain('uploads');
    expect(create?.headers['content-type']).toBe('application/pdf');
    expect(rest.map(({ method, body }) => [method, body.length]).sort()).toEqual([
      ['PUT', 5],
      ['PUT', filePartBytes],
      ['PUT', filePartBytes],
    ]);
    expect(complete?.method).toBe('POST');
    expect(complete?.body).toContain('<PartNumber>3</PartNumber>');
    expect(checksumHeaders()).toEqual([]);
  });

  it('drops the parts of an upload that fails', async () => {
    partStatus = 403;
    await expect(upload(STORAGE_DEFAULTS.filePartBytes + 1)).rejects.toThrow();
    expect(seen.some(({ method, url }) => method === 'DELETE' && url.includes('uploadId=upload-1'))).toBe(true);
  });
});

describe('an upload in parts from the browser', () => {
  it('signs a part for exactly its length, with no checksum the browser would have to send', async () => {
    const url = await createS3Storage(config()).files.presignPart('a/b', 'upload-1', {
      partNumber: 2,
      contentLength: 1024,
    });
    const { pathname, searchParams } = new URL(url);
    expect(pathname).toBe('/files/a/b');
    expect(searchParams.get('partNumber')).toBe('2');
    expect(searchParams.get('uploadId')).toBe('upload-1');
    expect(searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;host');
    expect([...searchParams.keys()].filter((name) => /checksum/i.test(name))).toEqual([]);
  });

  it('starts one and completes it with the parts it is given', async () => {
    const { files } = createS3Storage(config());
    expect(await files.createMultipartUpload('a/b', 'application/x-tar')).toBe('upload-1');
    expect(seen[0]?.headers['content-type']).toBe('application/x-tar');
    await files.completeMultipartUpload('a/b', 'upload-1', [{ partNumber: 1, etag: '"part-1"' }]);
    expect(seen[1]?.url).toContain('uploadId=upload-1');
    expect(seen[1]?.body).toContain('<PartNumber>1</PartNumber>');
  });

  it('aborts one', async () => {
    await createS3Storage(config()).files.abortMultipartUpload('a/b', 'upload-1');

    expect(seen.map(({ method }) => method)).toEqual(['DELETE']);
    expect(seen[0]?.url).toContain('uploadId=upload-1');
  });

  it('treats an upload already gone as aborted', async () => {
    abortStatus = 404;

    const aborted = createS3Storage(config()).files.abortMultipartUpload('a/b', 'upload-1');

    await expect(aborted).resolves.toBeUndefined();
  });

  it('reports a refused abort', async () => {
    abortStatus = 403;

    const aborted = createS3Storage(config()).files.abortMultipartUpload('a/b', 'upload-1');

    await expect(aborted).rejects.toThrow();
  });
});

describe('head', () => {
  it('answers null for a key with nothing at it', async () => {
    headStatus = 404;
    expect(await createS3Storage(config()).files.head('missing')).toBeNull();
  });
});

describe('useContentMd5', () => {
  it('replaces the flexible-checksum headers with Content-MD5 of the body', () => {
    const headers: Record<string, string> = {
      'x-amz-checksum-crc32': 'AAAAAA==',
      'x-amz-sdk-checksum-algorithm': 'CRC32',
      'content-type': 'application/xml',
    };
    useContentMd5({ headers, body: '<Delete/>' });
    expect(headers).toEqual({
      'content-type': 'application/xml',
      'content-md5': createHash('md5').update('<Delete/>').digest('base64'),
    });
  });
});

describe('httpStatus', () => {
  it('reads the status off an SDK error, whatever it was named', () => {
    const error = Object.assign(new Error('UnknownError'), { name: 'Unknown', $metadata: { httpStatusCode: 404 } });
    expect(httpStatus(error)).toBe(404);
  });

  it('is null for an error that came from no response', () => {
    expect(httpStatus(new Error('connect ECONNREFUSED'))).toBeNull();
  });
});

describe('checkBuckets', () => {
  it('is quiet when both buckets answer', async () => {
    expect(await checkBuckets(createS3Storage(config()), config())).toEqual([]);
  });

  it('names the bucket, the variable and what the status means', async () => {
    const storage = createFakeStorage();
    storage.text.headBucket = async () => {
      throw Object.assign(new Error('Forbidden'), { $metadata: { httpStatusCode: 403 } });
    };
    const [problem, ...rest] = await checkBuckets(storage, config());
    expect(rest).toEqual([]);
    expect(problem).toContain('"files-text" (S3_TEXT_BUCKET)');
    expect(problem).toContain('access denied');
  });

  it('says a missing bucket is not made for you', async () => {
    headStatus = 404;
    const problems = await checkBuckets(createS3Storage(config()), config());
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('does not create it');
  });
});
