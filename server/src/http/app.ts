import type { DB } from '@cubicecho/engrafo-db';
import { createStaticHandler } from '@cubicecho/server-kit/http';
import express, { type Express } from 'express';
import type { Auth } from '../auth/better-auth.ts';
import type { RateLimiter } from '../auth/rate-limit.ts';
import { mountExport } from '../backup/endpoint.ts';
import { type Backups, createBackups } from '../backup/state.ts';
import { trustProxy } from '../core/config.ts';
import { HttpStatus } from '../core/wire.ts';
import { createGraphQLHandler } from '../graphql/handler.ts';
import { createMcpEndpoint, type McpEndpoint, mountMcp } from '../mcp/endpoint.ts';
import type { MergeSuggester } from '../merge-suggestions/suggester.ts';
import type { PipelineEvents } from '../pipeline/events.ts';
import type { Embedder } from '../search/embedder.ts';
import type { StorageSet } from '../storage/s3.ts';
import { checkHealth } from './health.ts';
import { mountSso } from './sso.ts';

/** Where the liveness probe answers. */
export const HEALTH_PATH = '/healthz';

/** Everything the app is built from. Nothing is reached for globally, so a test hands in its own. */
export interface AppDeps {
  db: DB;
  /** The better-auth instance. Pairing a provider changes its rows, never the instance. */
  auth: Auth;
  limiter: RateLimiter;
  storage: StorageSet;
  events: PipelineEvents;
  /** Whether the ocr step can run here, as `detectOcr` found at boot. */
  ocrAvailable: boolean;
  /** Whether documents can be merged here, as `detectMerge` found at boot. */
  mergeAvailable: boolean;
  /** Embeds search queries, with the model the pipeline indexes with. */
  embedder: Embedder;
  /** The suggested merges' job, which `rescoreMergeSuggestions` runs now rather than after its wait. */
  mergeSuggester: Pick<MergeSuggester, 'rescoreNow'>;
  /** Export links and import runs. Left out, the app keeps its own; a test passes one to reach in. */
  backups?: Backups;
  /** The `/mcp` door. Left out, the app builds its own; the server passes one so it can close it on shutdown. */
  mcp?: McpEndpoint;
  /** The built web client. Left out, the app serves the API alone. */
  staticDir?: string;
}

/**
 * Builds the Express app without starting it.
 *
 * @param deps - The database, auth, storage and the rest of what requests are answered from.
 * @returns The app, which the caller listens on. Nothing is opened or scheduled here.
 */
export function createApp({ staticDir, backups = createBackups(), mcp, ...deps }: AppDeps): Express {
  const graphqlDeps = { ...deps, backups };
  const app = express();
  // Which proxy hops may set X-Forwarded-For. `req.ip` feeds the sign-in throttle.
  app.set('trust proxy', trustProxy());
  const graphql = createGraphQLHandler(graphqlDeps);

  // `all` rather than `use`: a mounted `use` strips the path from req.url, and
  // Yoga matches the request against `graphqlEndpoint` itself.
  app.all(graphql.graphqlEndpoint, (req, res) => graphql(req, res));
  // Before the static handler, whose fallback would answer 200 while the database is down.
  app.get(HEALTH_PATH, async (_req, res) => {
    const health = await checkHealth(graphqlDeps.db);
    const status = health.ok ? HttpStatus.Ok : HttpStatus.ServiceUnavailable;
    res.status(status).json(health);
  });
  // Before the static handler too: its SPA fallback would answer both paths with the app.
  mountSso(app, graphqlDeps.auth);
  // Before the static handler as well, for the same reason.
  mountMcp(app, mcp ?? createMcpEndpoint(graphqlDeps));
  // And again: the export link is followed by the browser, not fetched by the app.
  mountExport(app, { db: graphqlDeps.db, storage: graphqlDeps.storage, links: backups.links });
  if (staticDir !== undefined) {
    const serveStatic = createStaticHandler(staticDir);
    app.use((req, res) => {
      // The kit's handler sets its own cache-control on a file it serves, and none on a 404 or a 500.
      res.setHeader('cache-control', 'no-store');
      serveStatic(req, res);
    });
  }
  return app;
}
