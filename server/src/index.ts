import './core/preflight.ts';

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDatabase, db } from '@cubicecho/engrafo-db';
import { waitForDatabase } from '@cubicecho/engrafo-db/wait';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { hasUsers } from './auth/admin.ts';
import { createAuth } from './auth/better-auth.ts';
import { createRateLimiter } from './auth/rate-limit.ts';
import {
  appUrl,
  databaseUrl,
  dateOrder,
  dbConnectTimeoutMs,
  magicLinkExposed,
  magicLinkRequired,
  modelsDir,
  ocrEnabled,
  ocrLanguages,
  oidcConfig,
  oidcRedirectUri,
  pipelineConcurrency,
  port,
  s3Config,
  secureLocalNet,
  trashConfig,
  watchConfig,
} from './core/config.ts';
import { SEARCH_DEFAULTS } from './core/defaults.ts';
import { errorChainMessage, errorMessage } from './core/errors.ts';
import { createApp } from './http/app.ts';
import { stopOnSignals } from './http/shutdown.ts';
import { createMcpEndpoint } from './mcp/endpoint.ts';
import { detectMerge } from './merge/pdf.ts';
import { createMergeSuggester } from './merge-suggestions/suggester.ts';
import { createPipelineEvents } from './pipeline/events.ts';
import { detectPdfText } from './pipeline/pdf-text.ts';
import { createPipeline } from './pipeline/runner.ts';
import { STEPS } from './pipeline/step-list.ts';
import { detectOcr } from './pipeline/steps/ocr.ts';
import { detectThumbnailTools } from './pipeline/thumbnail.ts';
import { createLocalEmbedder } from './search/embedder.ts';
import { movePairing, PairingMove } from './sso/migrate.ts';
import { checkBuckets } from './storage/check.ts';
import { S3_PROVIDER_PRESETS } from './storage/providers.ts';
import { createS3Storage } from './storage/s3.ts';
import { createTrashPurger } from './trash/purger.ts';
import { createWatcher, type Watcher } from './watch/watcher.ts';

export type { Context } from './core/context.ts';

/** Postgres's port, shown when DATABASE_URL names none. */
const DEFAULT_POSTGRES_PORT = '5432';
/** Every interface. The container's port mapping decides who can reach it. */
const LISTEN_HOST = '0.0.0.0';

// Captured first, before the database is waited for: the setup window (auth/admin.ts) runs from here.
const startedAt = new Date();
const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = port();
const staticDir = join(__dirname, '../../app/dist');

try {
  await waitForDatabase(db, { connectTimeoutMs: dbConnectTimeoutMs() });
} catch (error) {
  const { hostname, port: urlPort } = new URL(databaseUrl());
  const dbPort = urlPort === '' ? DEFAULT_POSTGRES_PORT : urlPort;
  console.error(`[db] cannot reach Postgres at ${hostname}:${dbPort}: ${errorMessage(error)}`);
  console.error('[db] check DATABASE_URL in .env, and that the database is up and reachable from here.');
  console.error('[db] if your Docker daemon is remote (`docker context ls`), a container published on');
  console.error("[db] 127.0.0.1 is bound to the daemon host's loopback. Set DEV_BIND=0.0.0.0 and");
  console.error('[db] re-run `npm run db:up`.');
  process.exit(1);
}

// Migrations run at boot so `docker compose up` on a fresh volume is the whole
// install. They are idempotent; a container restart is a no-op.
try {
  await migrate(db, { migrationsFolder: join(__dirname, '../../db/drizzle') });
} catch (error) {
  // The one migration an existing install can fail through no fault of its
  // own: the search index needs pgvector, which plain postgres images lack.
  // What Postgres said is the cause of drizzle's "Failed query" error.
  if (/extension "vector"|vector\.control/.test(errorChainMessage(error))) {
    console.error('[db] Postgres has no pgvector, which document search needs.');
    console.error('[db] In docker compose, change the postgres image to pgvector/pgvector:pg17 (same data, same');
    console.error('[db] volume). On a Postgres you run yourself, install pgvector and run');
    console.error('[db] `CREATE EXTENSION vector;` as a superuser.');
    process.exit(1);
  }
  throw error;
}

let ocrAvailable = false;
if (ocrEnabled()) {
  const version = await detectOcr();
  ocrAvailable = version !== null;
  if (!ocrAvailable) {
    console.warn('[ocr] OCR_ENABLED is on but ocrmypdf was not found on PATH. OCR is off until it is installed.');
  }
}

const pdfTextAvailable = await detectPdfText();
if (!pdfTextAvailable) {
  console.warn('[pipeline] pdftotext was not found on PATH. A PDF keeps no text unless OCR reads it.');
}

const thumbnailTools = await detectThumbnailTools();
if (!thumbnailTools.pdf) {
  console.warn('[thumbnail] pdftoppm was not found on PATH. PDFs get no thumbnail.');
}
if (!thumbnailTools.image) {
  console.warn('[thumbnail] Python with Pillow was not found. Images and ebooks get no thumbnail.');
}

const mergeAvailable = await detectMerge();
if (mergeAvailable === false) {
  console.warn('[server] Python with pikepdf and img2pdf was not found. Documents cannot be merged.');
}

const storageConfig = s3Config();
const storage = createS3Storage(storageConfig);
const events = createPipelineEvents();
// One model for the process: the pipeline indexes with it and search embeds queries with it.
const embedder = createLocalEmbedder({ modelsDir: modelsDir(), batchSize: SEARCH_DEFAULTS.embedBatchSize });
const pipeline = createPipeline({
  db,
  storage,
  events,
  steps: STEPS,
  config: {
    ocrAvailable,
    pdfTextAvailable,
    thumbnailTools,
    ocrLanguages: ocrLanguages(),
    concurrency: pipelineConcurrency(),
    dateOrder: dateOrder(),
  },
  embedder,
});

// Off unless WATCH_DIR is set. Started once the server listens, after the pipeline's own backlog.
const watch = watchConfig();
const watcher: Watcher | null = watch === null ? null : createWatcher({ db, storage, events, config: watch });

// Always on: what has sat in the trash past its retention period is deleted for good, at boot and hourly.
const trashPurger = createTrashPurger({ db, storage, config: trashConfig() });

// Always on: rescores a user's suggested merges once their documents stop finishing for a while.
const mergeSuggester = createMergeSuggester({ db, storage, events });

// After migrate, and before the auth instance: a pairing kept the old way moves to the
// providers table, so the pairing plugin trusts it from the first request.
const pairing = await movePairing(db);
if (pairing.move === PairingMove.Moved) {
  console.log(`[sso] moved the paired OIDC provider to the providers table as "${pairing.providerId}"`);
} else if (pairing.move === PairingMove.Dropped) {
  console.warn(
    `[sso] the paired OIDC provider could not be moved, so it is unpaired: ${pairing.reason} Pair it again.`,
  );
} else if (pairing.move === PairingMove.Deferred) {
  console.warn(
    `[sso] the paired OIDC provider could not be moved yet (${pairing.reason}); trying again at the next start.`,
  );
}
// The environment's provider is passed here and nowhere else: the plugin keeps its row in step with it.
const pinned = oidcConfig();
const auth = createAuth(db, { pinned, startedAt });
// Building the instance reads nothing. The pairing plugin writes the environment's provider and reads the
// providers table at its first request, so this one does it now: a bad table, or a clashing `oidc` row,
// stops the boot here rather than surfacing on the first sign-in.
await auth.api.listOidcProviders({ headers: new Headers() });
const isUnclaimed = (await hasUsers(db)) === false;
const mcp = createMcpEndpoint({ db, auth, storage, embedder });
const app = createApp({
  db,
  auth,
  limiter: createRateLimiter(),
  storage,
  events,
  ocrAvailable,
  mergeAvailable,
  embedder,
  mergeSuggester,
  mcp,
  staticDir,
});

const server = app.listen(PORT, LISTEN_HOST, async () => {
  // APP_URL, not localhost: on a NAS the banner is the only place the operator
  // sees what the instance thinks its own address is, and a wrong one there is
  // the same wrong one that breaks their magic links.
  console.log(`[server] ready at ${appUrl()}`);
  console.log(`[server] GraphQL at ${appUrl()}/graphql`);
  console.log(`[ocr] ${ocrAvailable ? `on (${ocrLanguages()})` : 'off'}`);
  // Not awaited: an endpoint that does not answer would otherwise hold up the backlog below.
  void reportBuckets();
  if (pinned !== null) {
    // The redirect URI is the one thing the operator has to copy into the provider, exactly. It moved with
    // the switch to @better-auth/sso, from /api/auth/callback/oidc, so a provider set up before refuses it.
    console.log(
      `[sso] sign-in with ${pinned.name} (${pinned.issuer}); register this redirect URI at the provider: ${oidcRedirectUri()}`,
    );
  }
  if (isUnclaimed) {
    const endsAt = auth.setupWindow.endsAt.toISOString();
    console.log(`[sso] the instance has no accounts: a provider can be paired from the login page until ${endsAt}`);
  }
  if (!magicLinkRequired()) {
    // Name the variable that did it: on an instance with both set, "turn it
    // back on" is useless advice if it points at the wrong switch.
    const why = secureLocalNet() ? 'SECURE_LOCAL_NET is on' : 'AUTH_MAGIC_LINK is off';
    console.warn(`[auth] ${why}: any email address signs in without a link. Private networks only.`);
  } else if (magicLinkExposed()) {
    console.warn('[auth] EXPOSE_MAGIC_LINK is on: sign-in links are returned in API responses. Private networks only.');
  }

  // After listening, so a large backlog does not hold up the health check.
  const resumed = await pipeline.resume();
  if (resumed > 0) {
    console.log(`[pipeline] resuming ${resumed} unfinished document(s)`);
  }
  // Steps added since a document finished, such as the search index, reach it here.
  const caughtUp = await pipeline.catchUp();
  if (caughtUp > 0) {
    console.log(`[pipeline] running new steps on ${caughtUp} finished document(s)`);
  }
  watcher?.start();
  trashPurger.start();
  // After the pipeline's backlog is handed out: what it finishes is scored again as it settles.
  const rescored = await mergeSuggester.catchUp();
  if (rescored > 0) {
    console.log(`[merge-suggestions] rescoring ${rescored} user(s)`);
  }
});
/** Logs whether both buckets answer. Never throws: a bucket that is down fails each request on its own. */
async function reportBuckets(): Promise<void> {
  const { provider, endpoint, region, bucket, textBucket } = storageConfig;
  const where = `${S3_PROVIDER_PRESETS[provider].label} at ${endpoint ?? `AWS (${region})`}`;
  try {
    const problems = await checkBuckets(storage, storageConfig);
    for (const problem of problems) {
      console.error(`[storage] ${problem}`);
    }
    if (problems.length === 0) {
      console.log(`[storage] ${where}: files in "${bucket}", text in "${textBucket}"`);
    }
  } catch (error) {
    console.error(`[storage] could not check the buckets at ${where}: ${errorMessage(error)}`);
  }
}

// The watcher first, and waited for, so the file it is filing is either filed and removed or
// untouched. The purger too, so a purge is not cut off between its objects and its rows, and the
// suggester, whose rescore is one transaction. Then the pipeline: a run the exit cuts off is not a
// failure, and the next boot resumes it.
stopOnSignals(server, {
  before: async () => {
    await Promise.all([watcher?.stop(), trashPurger.stop(), mergeSuggester.stop()]);
    pipeline.stop();
  },
  // The MCP door's open exchanges end before the pool their tools read goes.
  after: async () => {
    await mcp.close();
    await closeDatabase();
  },
});
