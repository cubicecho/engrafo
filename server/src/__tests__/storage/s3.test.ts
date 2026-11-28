import { createHash } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { S3Config } from '../../core/config.ts';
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
      if (request.method === 'POST') {
        response.writeHead(200, { 'content-type': 'application/xml' });
        response.end('<?xml version="1.0" encoding="UTF-8"?><DeleteResult></DeleteResult>');
        return;
      }
      response.writeHead(204).end();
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
