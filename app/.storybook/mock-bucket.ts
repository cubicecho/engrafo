import type { Plugin } from 'vite';

/**
 * A bucket that answers, so the upload panel's whole path is a story.
 *
 * `putFile` does a real `XMLHttpRequest` PUT to whatever presigned URL the server handed back,
 * and that is not a detail a mock can paper over: it is the only place progress is reported and
 * the only place a storage failure becomes a message. Mocking the GraphQL either side of it
 * leaves exactly the interesting bit untested.
 *
 * So the harness serves the bucket instead. A story picks its outcome by which path it puts to:
 *
 * - `MOCK_BUCKET_OK` — 204 with an ETag, the upload lands
 * - `MOCK_BUCKET_NO_ETAG` — 204 without one, what a CORS rule that does not expose it looks like
 * - `MOCK_BUCKET_HANGS` — never answers, to look at or cancel an upload on its way
 * - `MOCK_BUCKET_DENIED` — 403, what an expired signature looks like from the browser, to a PUT
 *   and to the GET that reads a document's text back
 *
 * Storybook only. The real client never sees these; they exist because the alternative is a
 * component whose failure branch nobody has ever watched render.
 */
export const MOCK_BUCKET_OK = '/__mock-bucket/ok';
export const MOCK_BUCKET_NO_ETAG = '/__mock-bucket/no-etag';
export const MOCK_BUCKET_HANGS = '/__mock-bucket/hangs';
export const MOCK_BUCKET_DENIED = '/__mock-bucket/denied';

/** What every part's PUT is answered with. A bucket's own is a hash of the part. */
export const MOCK_BUCKET_ETAG = '"mock-etag"';

const HTTP_NO_CONTENT = 204;
const HTTP_FORBIDDEN = 403;

/**
 * The Vite plugin that serves the mock bucket's paths.
 *
 * @returns A plugin answering every request under `/__mock-bucket/` and passing everything else on.
 */
export function mockBucket(): Plugin {
  return {
    name: 'engrafo:mock-bucket',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const isBucketPath = request.url?.startsWith('/__mock-bucket/') ?? false;
        if (isBucketPath === false) {
          return next();
        }

        // Drained rather than ignored: leaving the body unread stalls the request, and the
        // panel sits at a progress bar that never finishes.
        request.resume();
        request.on('end', () => {
          if (request.url?.startsWith(MOCK_BUCKET_HANGS)) {
            return;
          }
          if (request.url?.startsWith(MOCK_BUCKET_OK)) {
            response.setHeader('ETag', MOCK_BUCKET_ETAG);
          }
          response.statusCode = request.url?.startsWith(MOCK_BUCKET_DENIED) ? HTTP_FORBIDDEN : HTTP_NO_CONTENT;
          response.end();
        });
      });
    },
  };
}
