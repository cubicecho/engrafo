import type { DB } from '@cubicecho/engrafo-db';
import { createMcpHttpHandler, createMcpServer, type NodeRequest } from '@cubicecho/mcp-host';
import express, { type Express, type Request, type Response } from 'express';
import { API_KEY_PREFIX, type Auth } from '../auth/better-auth.ts';
import { version } from '../core/config.ts';
import { MCP_DEFAULTS } from '../core/defaults.ts';
import { errorMessage } from '../core/errors.ts';
import { HttpStatus } from '../core/wire.ts';
import type { Embedder } from '../search/embedder.ts';
import type { StorageSet } from '../storage/s3.ts';
import { MCP_INSTRUCTIONS, MCP_SERVER_NAME, registerMcpTools } from './tools.ts';

// `/mcp`: Streamable HTTP through mcp-host, a server per request from one factory, serving modern
// clients and, statelessly, 2025-era ones on the same URL. An MCP client authenticates with one of
// the user's API keys, never a session: a session expires and lives in memory by default, and a
// key can be revoked on its own. SECURE_LOCAL_NET does not
// waive the key, because the key is what says whose archive this is.

/** Where agents connect. */
export const MCP_PATH = '/mcp';

/** What the MCP endpoint reads requests against. */
export interface McpEndpointDeps {
  db: DB;
  auth: Auth;
  storage: StorageSet;
  embedder: Embedder;
}

/** JSON-RPC's code for a request the server will not serve; the SDK uses it for its own refusals. */
const JSON_RPC_SERVER_ERROR = -32_000;

const UNAUTHORIZED_MESSAGE = `Send one of your Engrafo API keys (Settings → MCP) as "Authorization: Bearer ${API_KEY_PREFIX}…" or "x-api-key".`;

/**
 * The key a request carries, from `x-api-key` or `Authorization: Bearer`.
 *
 * @param req - The request.
 * @returns The key, or undefined when it carries none that looks like one.
 */
function keyOf(req: Request): string | undefined {
  const header = req.get('x-api-key') ?? req.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  const key = header?.trim();
  // A session token here is a mistake, not a credential: say so without asking better-auth.
  return key?.startsWith(API_KEY_PREFIX) ? key : undefined;
}

/**
 * Who a key belongs to.
 *
 * @param auth - The auth instance, which checks the key and records its use.
 * @param key - The key as sent.
 * @returns The owner's id, or null for a key that is unknown, revoked or expired.
 */
async function ownerOf(auth: Auth, key: string): Promise<string | null> {
  const { valid, key: verified } = await auth.api.verifyApiKey({ body: { key } });
  return valid && verified ? verified.referenceId : null;
}

function refuse(res: Response, status: number, message: string): void {
  res.status(status).json({ jsonrpc: '2.0', error: { code: JSON_RPC_SERVER_ERROR, message }, id: null });
}

/** The `/mcp` door: the key check in front of mcp-host's handler. Built once per app. */
export interface McpEndpoint {
  /**
   * Answers one request on `/mcp`: 401 without a valid key, otherwise the MCP exchange, on either protocol era.
   *
   * @param req - The request, its JSON body already parsed.
   * @param res - The response.
   * @returns When the response has been written.
   */
  serve(req: Request, res: Response): Promise<void>;
  /**
   * Ends in-flight exchanges. Call it on shutdown, after the drain and before closing the database.
   *
   * @returns When they have ended.
   */
  close(): Promise<void>;
}

/**
 * Builds the `/mcp` door once. mcp-host builds a server per request from one factory; which archive
 * it reads is the key's owner, handed from the route to `register` through the request itself.
 *
 * @param deps - The database, the auth instance, the buckets and the embedder.
 * @returns The endpoint, to mount with `mountMcp` and close on shutdown.
 */
export function createMcpEndpoint({ db, auth, storage, embedder }: McpEndpointDeps): McpEndpoint {
  const owners = new WeakMap<NodeRequest, string>();
  const factory = createMcpServer({
    name: MCP_SERVER_NAME,
    version: version(),
    instructions: MCP_INSTRUCTIONS,
    register: (server, { nodeRequest }) => {
      const userId = nodeRequest === undefined ? undefined : owners.get(nodeRequest);
      if (userId === undefined) {
        throw new Error('MCP request without a verified API key');
      }
      registerMcpTools(server, { db, storage, embedder, userId });
    },
  });
  const door = createMcpHttpHandler(factory, {}, (error) => {
    console.error(`[mcp] ${MCP_PATH}: ${errorMessage(error)}`);
  });
  return {
    async serve(req, res) {
      const key = keyOf(req);
      const userId = key === undefined ? null : await ownerOf(auth, key);
      if (userId === null) {
        refuse(res, HttpStatus.Unauthorized, UNAUTHORIZED_MESSAGE);
        return;
      }
      owners.set(req, userId);
      await door(req, res);
    },
    close: () => door.close(),
  };
}

/**
 * Mounts `/mcp` on the app. Before the static handler, whose SPA fallback would answer it.
 *
 * @param app - The Express app.
 * @param endpoint - The door, from `createMcpEndpoint`.
 */
export function mountMcp(app: Express, endpoint: McpEndpoint): void {
  // `all`, not `post`: a 2025-era client also sends GET and DELETE, and the door answers both
  // itself rather than Express's HTML 404.
  app.all(MCP_PATH, express.json({ limit: MCP_DEFAULTS.bodyLimit }), (req, res) => endpoint.serve(req, res));
}
