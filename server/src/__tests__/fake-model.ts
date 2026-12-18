import { createServer, type Server, type ServerResponse } from 'node:http';

// A real OpenAI-compatible endpoint on an ephemeral port, for the jobs that ask the admin's model,
// so what is proven is the request that reaches the wire, not a stub's arguments. agent-core asks
// with `stream: true`, so a reply goes out as server-sent events, as a real server sends it.

/** One part of a message's content: text, or a page shown to the model. */
export interface ContentPart {
  type: string;
  text?: string;
  image_url?: { url: string; detail?: string };
}

/** What reaches the endpoint, as far as a test reads it. */
export interface ChatRequest {
  model: string;
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  messages: Array<{ role: string; content: string | ContentPart[] }>;
}

/** What the fake endpoint answers. */
export interface Answer {
  /** The reply's text. */
  content: string;
  /**
   * Why the reply stopped. Null closes the stream after the text without saying, as a server or a
   * proxy that gives up partway does.
   *
   * @defaultValue `'stop'`
   */
  finishReason?: string | null;
}

/**
 * Writes one server-sent event carrying a `chat.completion.chunk`.
 *
 * @param res - The response being streamed.
 * @param model - The model the request named.
 * @param delta - What this chunk adds to the reply.
 * @param finishReason - Why the reply stopped, on the last chunk only.
 */
function writeChunk(res: ServerResponse, model: string, delta: object, finishReason: string | null): void {
  const chunk = {
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: 0,
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
  res.write(`data: ${JSON.stringify(chunk)}\n\n`);
}

/**
 * Starts the endpoint.
 *
 * @param answer - What to reply to each request: an answer, or a status to fail with. A promise
 *   holds the reply until it settles, so a test can change the database while the model "thinks".
 * @returns Its base URL, every request body it received, and a way to close it.
 */
export async function fakeEndpoint(
  answer: (body: ChatRequest) => Answer | { status: number } | Promise<Answer | { status: number }>,
) {
  const bodies: ChatRequest[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', async () => {
      const body = JSON.parse(raw) as ChatRequest;
      bodies.push(body);
      const reply = await answer(body);
      if ('status' in reply) {
        res.writeHead(reply.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'the model is not loaded' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      writeChunk(res, body.model, { role: 'assistant', content: reply.content }, null);
      const { finishReason = 'stop' } = reply;
      if (finishReason === null) {
        res.end();
        return;
      }
      writeChunk(res, body.model, {}, finishReason);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    bodies,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
